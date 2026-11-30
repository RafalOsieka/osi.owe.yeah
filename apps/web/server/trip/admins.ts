import type { TripAccount } from '@osi/owe-yeah-domain';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { participants } from '../db/schema';
import { lockTrip, raiseVersion } from './people-changes';

/**
 * Why an Admin's change of someone's Admin is refused: the acting Participant isn't the Trip's
 * Owner or an Admin (`notAdmin`), or it is about the Owner, who is always an Admin (`owner`).
 */
export type AdminRefusal = 'notAdmin' | 'owner';

/**
 * A Trip's Admins (ADR 0007): the one server module that makes an Account in the Trip an Admin
 * and takes Admin away, online only and never queued. Each runs in one transaction that locks
 * the Trip, and raises the Trip version when it changed a role, so every device's next pull
 * shows it.
 */
export function createTripAdmins(db: Database) {
  /**
   * Gives the Account that is the Trip's Participant `participantId` the role `role`, for the
   * Admin `acting`. Refused for anyone else, and for the Owner's role. `null` for a Participant
   * the Trip has with no Account, or doesn't have.
   */
  async function setRole(
    tripId: string,
    acting: string,
    participantId: string,
    role: 'admin' | null,
  ): Promise<TripAccount | { refused: AdminRefusal } | null> {
    return db.transaction(async (tx) => {
      await lockTrip(tx, tripId);
      const people = await tx
        .select({ id: participants.id, accountId: participants.accountId, role: participants.role })
        .from(participants)
        .where(eq(participants.tripId, tripId));
      if (!people.find(({ id }) => id === acting)?.role) return { refused: 'notAdmin' } as const;
      const account = people.find(({ id, accountId }) => id === participantId && accountId);
      if (!account) return null;
      if (account.role === 'owner') return { refused: 'owner' } as const;
      if (account.role !== role) {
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
  };
}

export type TripAdmins = ReturnType<typeof createTripAdmins>;
