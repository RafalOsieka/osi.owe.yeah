import type { TripAccount } from '@osi/owe-yeah-domain';
import { and, eq, inArray } from 'drizzle-orm';
import type { Transaction, Database } from '../db/client';
import { notificationSubscriptions, participants, sessions } from '../db/schema';
import { isAdminIn, raiseVersion } from './people-changes';
import type { Refused } from './people-changes';
import { lockTrip } from './store';

/**
 * Why a change of an Account in the Trip is refused: the acting Participant isn't the Trip's
 * Owner or an Admin (`notAdmin`), or isn't its Owner, for handing it over (`notOwner`); or the
 * change is about the Owner, who is always an Admin and stays in the Trip (`owner`).
 */
export type AccountRefusal = 'notAdmin' | 'notOwner' | 'owner';

/** A Participant of the Trip, with its Account and role, as a change of one reads them. */
type Person = { id: string; accountId: string | null; role: TripAccount['role'] };

/**
 * The Accounts in a Trip (ADR 0007): the one server module that changes their roles and takes
 * them out of the Trip, online only and never queued. Each change runs in one transaction that
 * locks the Trip, and raises the Trip version when it changed something, so every device's next
 * pull shows it. An Account taken out of the Trip, removed or leaving, leaves its Participant
 * behind, with its Expenses and Balance, as one without an Account.
 */
export function createTripAccounts(db: Database) {
  /**
   * Runs `change` on the Trip's people, read in one transaction that locks the Trip, for the
   * Participant `acting`, whether it is an Admin, and the Account that is the Participant
   * `participantId`. `null` without running it when the Trip has no such Participant with an
   * Account.
   */
  async function changing<T>(
    tripId: string,
    acting: string,
    participantId: string,
    change: (
      tx: Transaction,
      people: {
        acting: Person | undefined;
        admin: boolean;
        account: Person & { accountId: string };
      },
    ) => Promise<T>,
  ): Promise<T | Refused<AccountRefusal> | null> {
    return db.transaction(async (tx) => {
      await lockTrip(tx, tripId);
      const people = await tx
        .select({ id: participants.id, accountId: participants.accountId, role: participants.role })
        .from(participants)
        .where(eq(participants.tripId, tripId));
      const admin = isAdminIn(people, acting);
      // An Account acting on itself needs no Admin: leaving, or stepping down.
      if (participantId !== acting && !admin) {
        return { refused: 'notAdmin' } as const;
      }
      const account = people.find(({ id }) => id === participantId);
      if (!account?.accountId) {
        return null;
      }
      return change(tx, {
        acting: people.find(({ id }) => id === acting),
        admin,
        account: { ...account, accountId: account.accountId },
      });
    });
  }

  /**
   * Gives the Account that is the Trip's Participant `participantId` the role `role`, for the
   * Admin `acting`. Refused for anyone else, and for the Owner's role.
   */
  async function setRole(
    tripId: string,
    acting: string,
    participantId: string,
    role: 'admin' | null,
  ): Promise<TripAccount | Refused<AccountRefusal> | null> {
    return changing(tripId, acting, participantId, async (tx, people) => {
      if (!people.admin) {
        return { refused: 'notAdmin' } as const;
      }
      if (people.account.role === 'owner') {
        return { refused: 'owner' } as const;
      }
      if (people.account.role !== role) {
        await tx.update(participants).set({ role }).where(eq(participants.id, participantId));
        await raiseVersion(tx, tripId);
      }
      return { participantId, role };
    });
  }

  return {
    /** Makes the Account that is the Participant `participantId` an Admin (`setRole`). */
    makeAdmin: (tripId: string, acting: string, participantId: string) =>
      setRole(tripId, acting, participantId, 'admin'),

    /**
     * Takes Admin away from the Account that is the Participant `participantId` (`setRole`):
     * from another Admin, or from `acting` itself, stepping down.
     */
    takeAdmin: (tripId: string, acting: string, participantId: string) =>
      setRole(tripId, acting, participantId, null),

    /**
     * Hands the Trip over from its Owner `acting` to the Account that is the Participant
     * `participantId`, at once, with no accept step: they become the Owner, and so an Admin,
     * and `acting` stays an Admin. Refused for anyone but the Owner; handing it to the Owner
     * changes nothing.
     */
    async handOver(
      tripId: string,
      acting: string,
      participantId: string,
    ): Promise<TripAccount | Refused<AccountRefusal> | null> {
      return changing(tripId, acting, participantId, async (tx, people) => {
        if (people.acting?.role !== 'owner') {
          return { refused: 'notOwner' } as const;
        }
        if (people.account.role !== 'owner') {
          // The old Owner first: a Trip has one Owner at any moment, as the database checks.
          await tx.update(participants).set({ role: 'admin' }).where(eq(participants.id, acting));
          await tx
            .update(participants)
            .set({ role: 'owner' })
            .where(eq(participants.id, participantId));
          await raiseVersion(tx, tripId);
        }
        return { participantId, role: 'owner' } as const;
      });
    },

    /**
     * Takes the Account that is the Participant `participantId` out of the Trip: removed by the
     * Admin `acting`, or leaving, when it is `acting` itself. Its Participant stays, without an
     * Account, and its sessions' Notification subscriptions in the Trip go with it, so coming
     * back through a new Invitation starts without them. Never the Owner's, who hands the Trip
     * over first; so the Trip's only Account never leaves. Refused for anyone else who isn't
     * an Admin.
     */
    async removeAccount(
      tripId: string,
      acting: string,
      participantId: string,
    ): Promise<{ participantId: string } | Refused<AccountRefusal> | null> {
      return changing(tripId, acting, participantId, async (tx, { account }) => {
        if (account.role === 'owner') {
          return { refused: 'owner' } as const;
        }
        await tx
          .update(participants)
          .set({ accountId: null, role: null, joinedAt: null })
          .where(eq(participants.id, participantId));
        const accountSessions = tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(eq(sessions.accountId, account.accountId));
        await tx
          .delete(notificationSubscriptions)
          .where(
            and(
              eq(notificationSubscriptions.tripId, tripId),
              inArray(notificationSubscriptions.sessionId, accountSessions),
            ),
          );
        await raiseVersion(tx, tripId);
        return { participantId };
      });
    },
  };
}

export type TripAccounts = ReturnType<typeof createTripAccounts>;
