import { PARTICIPANT_LIMIT, tripSchema } from '@osi/owe-yeah-domain';
import type {
  InvitationEmailRequest,
  InvitationRequest,
  InvitationResponse,
  JoinResponse,
  NewInvitation,
  PendingInvitation,
  TripInvitation,
} from '@osi/owe-yeah-domain';
import { and, asc, eq, inArray, isNull, notExists } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Database, Transaction } from '../db/client';
import { accounts, invitations, participants, trips } from '../db/schema';
import { isAdmin, isAdminIn, raiseVersion } from './people-changes';
import type { NotAdmin, Refused } from './people-changes';
import { lockTrip } from './store';
import { hashToken, newToken } from '../utils/token';

/**
 * Why an Admin's new Invitation is refused: the acting Participant isn't the Trip's Owner or an
 * Admin; the Participant it names isn't one of the Trip's, or was removed; it has an Account
 * already; a new one's id is another Trip's Participant; or a new one would make the Trip's
 * Participants more than `PARTICIPANT_LIMIT`.
 */
export type InvitationRefusal =
  | 'notAdmin'
  | 'noSuchParticipant'
  | 'participantHasAccount'
  | 'participantIdTaken'
  | 'tooManyParticipants';

/** Why an Account can't join through a live Invitation: it doesn't name the Account's email. */
export type JoinRefusal = 'otherEmail';

/** The Trip an Invitation shows read-only, and its Participant there (`Invitations.readOnly`). */
export type SeenReadOnly = { tripId: string; you: string };

/**
 * Invitations (ADR 0007): the one server module that makes them, lists, replaces, changes and
 * revokes them for a Trip's Admins, shows them to whoever holds their link, and joins an Account
 * to a Trip through one; and that lists the Invitations to an Account's email on My Trips, where
 * it joins or declines them. A Trip's Invitations, and their emails, never reach its pull.
 * Everything here that changes one raises the Trip version, as the Trip's people change with it.
 */
export function createInvitations(db: Database) {
  /** What `find` and `findPending` read of an Invitation and its Trip. */
  const invitationColumns = {
    id: invitations.id,
    participantId: invitations.participantId,
    email: invitations.email,
    tripId: trips.id,
    tripName: trips.name,
    currency: trips.currency,
  };

  /** The live Invitation `id` and `token` name, of a Trip the operator hasn't blocked. */
  async function find(tx: Database | Transaction, id: string, token: string) {
    if (!z.uuid().safeParse(id).success) {
      return undefined;
    }
    const [invitation] = await tx
      .select(invitationColumns)
      .from(invitations)
      .innerJoin(trips, eq(trips.id, invitations.tripId))
      .where(
        and(
          eq(invitations.id, id),
          eq(invitations.tokenHash, hashToken(token)),
          isNull(trips.blockedAt),
        ),
      );
    return invitation;
  }

  /**
   * The live Invitation `id`, if it names the email of the Account `accountId`, of a Trip the
   * operator hasn't blocked: the Account's verified email stands in for the token.
   */
  async function findPending(tx: Database | Transaction, id: string, accountId: string) {
    if (!z.uuid().safeParse(id).success) {
      return undefined;
    }
    const [invitation] = await tx
      .select({ ...invitationColumns, email: accounts.email })
      .from(invitations)
      .innerJoin(trips, eq(trips.id, invitations.tripId))
      .innerJoin(accounts, eq(accounts.email, invitations.email))
      .where(and(eq(invitations.id, id), eq(accounts.id, accountId), isNull(trips.blockedAt)));
    return invitation;
  }

  /** A live Invitation and its Trip, as `find` reads it. */
  type Found = NonNullable<Awaited<ReturnType<typeof find>>>;

  /**
   * The live Participants of the Trips `tripIds`, as the Trip store orders them, for showing an
   * Invitation (`shown`).
   */
  async function peopleOf(tripIds: Array<string>) {
    if (tripIds.length === 0) {
      return [];
    }
    return db
      .select({ id: participants.id, name: participants.name, tripId: participants.tripId })
      .from(participants)
      .where(and(inArray(participants.tripId, tripIds), eq(participants.removed, false)))
      .orderBy(asc(participants.createdAt), asc(participants.id));
  }

  /**
   * The Invitation as it shows to whoever may see it: its Trip, the Participant it is for and the
   * Trip's Participants, from `people` (`peopleOf`). `null` once its Participant is gone.
   */
  function shown(invitation: Found, people: Awaited<ReturnType<typeof peopleOf>>) {
    const { tripId, tripName, currency, participantId } = invitation;
    const everyone = people
      .filter((person) => person.tripId === tripId)
      .map(({ id, name }) => ({ id, name }));
    const you = everyone.find(({ id }) => id === participantId);
    if (!you) {
      return null;
    }
    const trip = tripSchema.parse({ id: tripId, name: tripName, currency });
    return { trip, you, participants: everyone };
  }

  /**
   * Joins the Account `accountId` to the Trip of the live `invitation` as its Participant, in
   * the transaction `tx`, as `join` does. `live` says the Invitation is still the one found,
   * checked once the Trip is locked: it may have died meanwhile, e.g. replaced, or joined by a
   * sign-in on another device.
   */
  async function joinThrough(
    tx: Transaction,
    invitation: Found,
    accountId: string,
    live: SQL,
  ): Promise<JoinResponse | Refused<JoinRefusal> | null> {
    const { tripId, participantId } = invitation;
    await lockTrip(tx, tripId);
    const [member] = await tx
      .select({ id: participants.id })
      .from(participants)
      .where(and(eq(participants.tripId, tripId), eq(participants.accountId, accountId)));
    if (member) {
      return { tripId };
    }
    const [account] = await tx
      .select({ email: accounts.email })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    if (!account || account.email !== invitation.email) {
      return { refused: 'otherEmail' };
    }

    const [taken] = await tx
      .delete(invitations)
      .where(and(eq(invitations.id, invitation.id), live))
      .returning({ id: invitations.id });
    if (!taken) {
      return null;
    }
    await tx
      .update(participants)
      .set({ accountId, joinedAt: new Date() })
      .where(eq(participants.id, participantId));
    await raiseVersion(tx, tripId);
    return { tripId };
  }

  /**
   * Runs `change` to the Trip's Invitation `id` for its Admin `acting`, in one transaction that
   * locks the Trip, and raises the Trip version when it changed it: refused for anyone else.
   * `null` without running it for an `id` that isn't one.
   */
  async function manage<T>(
    tripId: string,
    acting: string,
    id: string,
    change: (tx: Transaction) => Promise<T | null>,
  ): Promise<T | NotAdmin | null> {
    if (!z.uuid().safeParse(id).success) {
      return null;
    }
    return db.transaction(async (tx) => {
      await lockTrip(tx, tripId);
      if (!(await isAdmin(tx, tripId, acting))) {
        return { refused: 'notAdmin' } as const;
      }
      const changed = await change(tx);
      if (changed !== null) {
        await raiseVersion(tx, tripId);
      }
      return changed;
    });
  }

  return {
    /**
     * Makes an Invitation to the Trip `tripId` for the Admin `acting` (its Owner, or an Admin),
     * in one transaction that locks the Trip: for an existing Participant without an Account,
     * by id, or for a new one, which it adds to the Trip. A Participant's live Invitation, if
     * it has one, dies with it: a Participant has at most one. The new token is given only
     * here, as only its hash is kept.
     */
    async create(
      tripId: string,
      acting: string,
      { participant, email }: InvitationRequest,
    ): Promise<NewInvitation | Refused<InvitationRefusal>> {
      return db.transaction(async (tx): Promise<NewInvitation | Refused<InvitationRefusal>> => {
        await lockTrip(tx, tripId);
        const people = await tx
          .select({
            id: participants.id,
            removed: participants.removed,
            accountId: participants.accountId,
            role: participants.role,
          })
          .from(participants)
          .where(eq(participants.tripId, tripId));
        const refuse = (refused: InvitationRefusal) => ({ refused });
        if (!isAdminIn(people, acting)) {
          return refuse('notAdmin');
        }

        const participantId = participant.id;
        const existing = people.find(({ id }) => id === participantId);
        if (existing?.removed) {
          return refuse('noSuchParticipant');
        }
        if (existing?.accountId) {
          return refuse('participantHasAccount');
        }
        if (!existing) {
          if (participant.kind === 'existing') {
            return refuse('noSuchParticipant');
          }
          const live = people.filter(({ removed }) => !removed).length;
          if (live >= PARTICIPANT_LIMIT) {
            return refuse('tooManyParticipants');
          }
          const [added] = await tx
            .insert(participants)
            .values({ id: participantId, name: participant.name, tripId })
            .onConflictDoNothing()
            .returning({ id: participants.id });
          if (!added) {
            return refuse('participantIdTaken');
          }
        }

        await tx.delete(invitations).where(eq(invitations.participantId, participantId));
        const token = newToken();
        const [created] = await tx
          .insert(invitations)
          .values({ tripId, participantId, email, tokenHash: hashToken(token) })
          .returning({ id: invitations.id });
        await raiseVersion(tx, tripId);
        return { id: created!.id, token };
      });
    },

    /**
     * The Trip's live Invitations, with their emails, for its Admin `acting`: only Admins see
     * them, never in the pull.
     */
    async list(tripId: string, acting: string): Promise<Array<TripInvitation> | NotAdmin> {
      if (!(await isAdmin(db, tripId, acting))) {
        return { refused: 'notAdmin' };
      }
      return db
        .select({
          id: invitations.id,
          participantId: invitations.participantId,
          email: invitations.email,
        })
        .from(invitations)
        .where(eq(invitations.tripId, tripId))
        .orderBy(asc(invitations.createdAt), asc(invitations.id));
    },

    /**
     * Replaces the link of the Trip's live Invitation `id` for its Admin `acting`: a new
     * Invitation for the same Participant and email, whose new token is given only here, and
     * the old link dead. `null` for an Invitation the Trip has no more, or never had.
     */
    async replace(
      tripId: string,
      acting: string,
      id: string,
    ): Promise<NewInvitation | NotAdmin | null> {
      return manage(tripId, acting, id, async (tx) => {
        const [old] = await tx
          .delete(invitations)
          .where(and(eq(invitations.id, id), eq(invitations.tripId, tripId)))
          .returning({ participantId: invitations.participantId, email: invitations.email });
        if (!old) {
          return null;
        }
        const token = newToken();
        const [created] = await tx
          .insert(invitations)
          .values({ tripId, ...old, tokenHash: hashToken(token) })
          .returning({ id: invitations.id });
        return { id: created!.id, token };
      });
    },

    /**
     * Sets the email of the Trip's live Invitation `id` for its Admin `acting`, keeping its
     * link: the Account with the new email joins through it, and `null` leaves a link that only
     * shows the Trip. `null` for an Invitation the Trip has no more, or never had.
     */
    async changeEmail(
      tripId: string,
      acting: string,
      id: string,
      { email }: InvitationEmailRequest,
    ): Promise<TripInvitation | NotAdmin | null> {
      return manage(tripId, acting, id, async (tx) => {
        const [changed] = await tx
          .update(invitations)
          .set({ email })
          .where(and(eq(invitations.id, id), eq(invitations.tripId, tripId)))
          .returning({
            id: invitations.id,
            participantId: invitations.participantId,
            email: invitations.email,
          });
        return changed ?? null;
      });
    },

    /**
     * Revokes the Trip's live Invitation `id` for its Admin `acting`: its link stops working.
     * Its id once revoked; `null` for an Invitation the Trip has no more, or never had.
     */
    async revoke(
      tripId: string,
      acting: string,
      id: string,
    ): Promise<{ id: string } | NotAdmin | null> {
      return manage(tripId, acting, id, async (tx) => {
        const [revoked] = await tx
          .delete(invitations)
          .where(and(eq(invitations.id, id), eq(invitations.tripId, tripId)))
          .returning({ id: invitations.id });
        return revoked ?? null;
      });
    },

    /**
     * The Invitation `id` and `token` name, as its link shows it to whoever holds them: its
     * Trip, the Participant it is for, the Trip's Participants, and its email. `null` for one
     * that doesn't work, whatever the reason: dead (revoked, replaced, joined, its Participant
     * removed), never made, a wrong token or a blocked Trip.
     */
    async open(id: string, token: string): Promise<InvitationResponse | null> {
      const invitation = await find(db, id, token);
      if (!invitation) {
        return null;
      }
      const seen = shown(invitation, await peopleOf([invitation.tripId]));
      return seen && { ...seen, email: invitation.email };
    },

    /**
     * What the read-only view of the Invitation `id` and `token` name shows, to whoever holds
     * them, signed in or not: its Trip, which it shows whole as the pull does, and its
     * Participant, who is "you" there. `null` for one that doesn't work, as `open` finds it.
     */
    async readOnly(id: string, token: string): Promise<SeenReadOnly | null> {
      const invitation = await find(db, id, token);
      return invitation ? { tripId: invitation.tripId, you: invitation.participantId } : null;
    },

    /**
     * Joins the Account `accountId` to the Trip of the Invitation `id` and `token` name, as its
     * Participant, if the Invitation names the Account's email: the Invitation dies, and the
     * Trip version goes up. An Account in the Trip already stays the Participant it is, and
     * the Invitation stays for whom it is for. `null` for an Invitation that doesn't work, as
     * `open` finds it.
     */
    async join(
      id: string,
      token: string,
      accountId: string,
    ): Promise<JoinResponse | Refused<JoinRefusal> | null> {
      return db.transaction(async (tx) => {
        const invitation = await find(tx, id, token);
        if (!invitation) {
          return null;
        }
        return joinThrough(tx, invitation, accountId, eq(invitations.tokenHash, hashToken(token)));
      });
    },

    /**
     * The live Invitations to the email of the Account `accountId`, oldest first, as My Trips
     * shows them: each with its Trip, the Participant it is for and the Trip's Participants.
     * Not those of a Trip the Account is in already, nor of a blocked one.
     */
    async pending(accountId: string): Promise<Array<PendingInvitation>> {
      const inTrip = db
        .select({ id: participants.id })
        .from(participants)
        .where(
          and(eq(participants.tripId, invitations.tripId), eq(participants.accountId, accountId)),
        );
      const pending = await db
        .select(invitationColumns)
        .from(invitations)
        .innerJoin(trips, eq(trips.id, invitations.tripId))
        .innerJoin(accounts, eq(accounts.email, invitations.email))
        .where(and(eq(accounts.id, accountId), isNull(trips.blockedAt), notExists(inTrip)))
        .orderBy(asc(invitations.createdAt), asc(invitations.id));
      const people = await peopleOf(pending.map(({ tripId }) => tripId));
      return pending.flatMap((invitation) => {
        const seen = shown(invitation, people);
        return seen ? [{ id: invitation.id, ...seen }] : [];
      });
    },

    /**
     * Joins the Account `accountId` to the Trip of its pending Invitation `id`, from My Trips,
     * as `join` does through the link: the Account's email, which the Invitation names, stands
     * in for the token. `null` for an Invitation that doesn't work, or no longer names the
     * Account's email.
     */
    async joinPending(id: string, accountId: string): Promise<JoinResponse | null> {
      return db.transaction(async (tx) => {
        const invitation = await findPending(tx, id, accountId);
        if (!invitation) {
          return null;
        }
        const joined = await joinThrough(
          tx,
          invitation,
          accountId,
          eq(invitations.email, invitation.email),
        );
        return joined && 'refused' in joined ? null : joined;
      });
    },

    /**
     * Declines the pending Invitation `id` of the Account `accountId`, from My Trips: its email
     * goes, so it leaves the Account's My Trips, and its link stays, showing the Trip read-only.
     * The Trip version goes up, as for an Admin's change of the email. `null` for an Invitation
     * that doesn't work, or no longer names the Account's email.
     */
    async decline(id: string, accountId: string): Promise<{ id: string } | null> {
      return db.transaction(async (tx) => {
        const invitation = await findPending(tx, id, accountId);
        if (!invitation) {
          return null;
        }
        await lockTrip(tx, invitation.tripId);
        const [declined] = await tx
          .update(invitations)
          .set({ email: null })
          .where(and(eq(invitations.id, id), eq(invitations.email, invitation.email)))
          .returning({ id: invitations.id });
        if (!declined) {
          return null;
        }
        await raiseVersion(tx, invitation.tripId);
        return declined;
      });
    },
  };
}

export type Invitations = ReturnType<typeof createInvitations>;
