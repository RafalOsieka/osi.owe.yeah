import {
  EXPENSE_LIMIT,
  PARTICIPANT_LIMIT,
  expenseChangeProblems,
  expensesReferencing,
  restoredBy,
  syncChangeSchema,
  tripCurrencyLocked,
} from '@osi/owe-yeah-domain';
import type {
  ChangeResult,
  ExpenseChange,
  ParticipantChange,
  PullResponse,
  PushEnvelope,
  PushResponse,
  ServerTrip,
  SyncChange,
  TripChange,
  TripPeople,
} from '@osi/owe-yeah-domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client';
import { changes, expenses, invitations, participants, revisions, trips } from '../db/schema';
import type { Rates } from './rates';
import { isAdminIn } from './people-changes';
import { createTripStore, lockTrip, tripAccounts, tripPeople } from './store';
import type { WholeTrip } from './store';

/**
 * An Expense change the sync push has just applied (not a retry), with the version it made and
 * `by`, the Participant who made it.
 */
export type AppliedExpenseChange = { change: ExpenseChange; version: number; by: string };

/** Who hears about the Expense changes a push has just applied: the Web Push adapter in production. */
export type Notifier = {
  /** Called once a push has answered, fire-and-forget; never with no changes. */
  notifyAffected(tripId: string, applied: ReadonlyArray<AppliedExpenseChange>): Promise<void>;
};

/**
 * The server side of the sync (ADR 0002), mirroring the device's `Transport`: the push and the
 * whole-Trip pull, each for a Trip the session's Account was found to be in, with its
 * Participant there acting for the request (the guard, `server/utils/trip-access.ts`); a push
 * has created the Trip if it needed to. Writes go to `db`;
 * Trips are read through a Trip store on `db`, or on a transaction of it where a read must be
 * consistent, and converted at `rates`; `notifier` hears of the Expense changes each push
 * applies.
 */
export function createTripSync(db: Database, rates: Rates, notifier: Notifier) {
  const store = createTripStore(db);

  /** The first result of a change this Trip has applied before, if it has. */
  async function appliedBefore(change: SyncChange, tripId: string): Promise<ChangeResult | null> {
    const [applied] = await db
      .select({ version: changes.version, restored: changes.restored })
      .from(changes)
      .where(and(eq(changes.id, change.id), eq(changes.tripId, tripId)));
    if (!applied) {
      return null;
    }
    return accepted(change.id, applied.version, applied.restored ?? []);
  }

  /**
   * Applies one change made by the `acting` Participant unless it was applied before, in a
   * transaction of its own that locks the Trip first (`lockAndReadTrip` in each `apply*`).
   * `fresh` says whether this push applied it, not an earlier one.
   */
  async function applyOnce(
    change: SyncChange,
    tripId: string,
    acting: string,
  ): Promise<{ result: ChangeResult; fresh: boolean }> {
    const before = await appliedBefore(change, tripId);
    if (before) {
      return { result: before, fresh: false };
    }

    switch (change.kind) {
      case 'trip':
        return { result: await applyTripChange(change, tripId, acting), fresh: true };
      case 'participant':
        return { result: await applyParticipantChange(change, tripId, acting), fresh: true };
      case 'expense': {
        const applied = await applyExpenseChange(change, tripId, acting);
        if (applied) {
          return { result: applied, fresh: true };
        }
        // Not applied, unless a retry of the same change racing this one applied it.
        const result = (await appliedBefore(change, tripId)) ?? (await refusal(change, tripId));
        return { result, fresh: false };
      }
    }
  }

  /**
   * A Trip's details, last write wins; who made the change is who last changed them. Only an
   * Admin changes them: anyone else's change, e.g. one queued before they lost Admin, is
   * refused as `notAdmin`. A new Trip currency causes no Conflict, as no Expense changes with
   * it, but is refused once the Trip has a Repayment (deleted ones aside), whichever of the two
   * came first on the device.
   */
  async function applyTripChange(
    change: TripChange,
    tripId: string,
    acting: string,
  ): Promise<ChangeResult> {
    const changeId = change.id;
    return db.transaction(async (tx): Promise<ChangeResult> => {
      const trip = await lockAndReadTrip(tx, tripId);
      if (!isAdminIn(trip.participants, acting)) {
        return { changeId, status: 'rejected', problems: ['notAdmin'] };
      }
      const { name, currency } = change.trip;
      const live = trip.expenses.filter(({ deleted }) => !deleted);
      if (currency !== trip.currency && tripCurrencyLocked(live)) {
        return { changeId, status: 'rejected', problems: ['tripHasRepayments'] };
      }
      await tx.update(trips).set({ name, currency }).where(eq(trips.id, tripId));
      await recordChange(tx, { change, tripId, subjectId: tripId, version: null, acting });
      return { changeId, status: 'accepted', version: null };
    });
  }

  /**
   * Adds, renames, removes or brings back a Participant, last write wins. Removing one that has
   * an Account, or that an Expense references (deleted ones aside), is refused, and so is
   * removing or bringing one back by anyone but an Admin (`notAdmin`), an id another Trip uses,
   * and adding or bringing back one past `PARTICIPANT_LIMIT`. A removed Participant's live
   * Invitation dies with the removal.
   */
  async function applyParticipantChange(
    change: ParticipantChange,
    tripId: string,
    acting: string,
  ): Promise<ChangeResult> {
    const { id: changeId, participant, removed } = change;
    return db.transaction(async (tx): Promise<ChangeResult> => {
      const trip = await lockAndReadTrip(tx, tripId);
      const withAccount = trip.participants.some(
        ({ id, hasAccount }) => id === participant.id && hasAccount,
      );
      if (removed && withAccount) {
        return { changeId, status: 'rejected', problems: ['participantHasAccount'] };
      }
      // A rename queued offline must not undo an Admin's removal.
      const bringsBack = trip.participants.some(
        ({ id, removed }) => id === participant.id && removed,
      );
      if ((removed || bringsBack) && !isAdminIn(trip.participants, acting)) {
        return { changeId, status: 'rejected', problems: ['notAdmin'] };
      }
      const live = trip.expenses.filter(({ deleted }) => !deleted);
      const referenced = removed && expensesReferencing(live, participant.id) > 0;
      if (referenced) {
        return { changeId, status: 'rejected', problems: ['participantReferenced'] };
      }
      const people = tripPeople(trip.participants);
      const alreadyIn = people.participants.some(({ id }) => id === participant.id);
      if (!removed && !alreadyIn && tooMany(people, 1)) {
        return { changeId, status: 'rejected', problems: ['tooManyParticipants'] };
      }

      // An id another Trip uses is left alone: the update is limited to this Trip's row.
      const [upserted] = await tx
        .insert(participants)
        .values({ ...participant, removed, tripId })
        .onConflictDoUpdate({
          target: participants.id,
          set: { name: participant.name, removed },
          setWhere: eq(participants.tripId, tripId),
        })
        .returning({ id: participants.id });
      if (!upserted) {
        return { changeId, status: 'rejected', problems: ['participantIdTaken'] };
      }
      if (removed) {
        await tx.delete(invitations).where(eq(invitations.participantId, participant.id));
      }

      await recordChange(tx, {
        change,
        tripId,
        subjectId: participant.id,
        version: null,
        acting,
      });
      return { changeId, status: 'accepted', version: null };
    });
  }

  /**
   * Creates the Expense (base version `null`) or updates it if it is still at the base
   * version, in one conditional statement so concurrent pushes cannot both win, and adds the
   * Revision it makes. Removed Participants still count as the Trip's, and an Expense that is
   * not deleted brings back those it references, unless that makes the Trip's Participants more
   * than `PARTICIPANT_LIMIT`. A new Expense past `EXPENSE_LIMIT` is refused. Returns nothing
   * when the change did not apply.
   */
  async function applyExpenseChange(
    change: ExpenseChange,
    tripId: string,
    acting: string,
  ): Promise<ChangeResult | null> {
    const { id, ...state } = change.expense;
    const { id: changeId, deleted } = change;
    return db.transaction(async (tx): Promise<ChangeResult | null> => {
      const trip = await lockAndReadTrip(tx, tripId);
      const people = tripPeople(trip.participants);
      const problems = expenseChangeProblems(change, people);
      if (problems.length > 0) {
        return { changeId, status: 'rejected', problems };
      }
      // A creation of an Expense the Trip has already is left to end as a Conflict.
      const creating = change.baseVersion === null && !trip.expenses.some((e) => e.id === id);
      if (creating && trip.expenses.length >= EXPENSE_LIMIT) {
        return { changeId, status: 'rejected', problems: ['tooManyExpenses'] };
      }
      const restored = restoredBy(people, change).map(({ id }) => id);
      if (restored.length > 0 && tooMany(people, restored.length)) {
        return { changeId, status: 'rejected', problems: ['tooManyParticipants'] };
      }

      const [stored] =
        change.baseVersion === null
          ? await tx
              .insert(expenses)
              .values({ id, tripId, version: 1, state, deleted })
              .onConflictDoNothing({ target: expenses.id })
              .returning({ version: expenses.version })
          : await tx
              .update(expenses)
              .set({ version: sql`${expenses.version} + 1`, state, deleted })
              .where(
                and(
                  eq(expenses.id, id),
                  eq(expenses.tripId, tripId),
                  eq(expenses.version, change.baseVersion),
                ),
              )
              .returning({ version: expenses.version });
      if (!stored) {
        return null;
      }
      await tx.insert(revisions).values({
        expenseId: id,
        version: stored.version,
        tripId,
        state,
        deleted,
        participantId: acting,
      });

      if (restored.length > 0) {
        await tx
          .update(participants)
          .set({ removed: false })
          .where(and(eq(participants.tripId, tripId), inArray(participants.id, restored)));
      }
      await recordChange(tx, {
        change,
        tripId,
        subjectId: id,
        version: stored.version,
        acting,
        restored,
      });
      return accepted(changeId, stored.version, restored);
    });
  }

  /**
   * Why an Expense change did not apply: the Expense is not where or at the version expected.
   * A Conflict's current Expense says who made it.
   */
  async function refusal(change: ExpenseChange, tripId: string): Promise<ChangeResult> {
    const changeId = change.id;
    const current = (await store.readTrip(tripId))?.expenses.find(
      ({ id }) => id === change.expense.id,
    );
    if (current) {
      return { changeId, status: 'conflict', current };
    }
    const [elsewhere] = await db
      .select({ id: expenses.id })
      .from(expenses)
      .where(eq(expenses.id, change.expense.id));
    return {
      changeId,
      status: 'rejected',
      problems: [elsewhere ? 'expenseIdTaken' : 'unknownExpense'],
    };
  }

  return {
    /**
     * The sync push: applies a device's outbox changes to the Trip in order, each made by the
     * `acting` Participant, and answers with a result per change. Trip details and Participants
     * are last-write-wins, except that a Participant with an Account or one an Expense references
     * is never removed, and only an Admin changes the Trip details or removes a Participant. A
     * new Trip currency rewrites no Expense (ADR 0003).
     * An Expense change carries the Expense's full new state and the version it was based on;
     * it is accepted only if it follows the Trip's rules and that version is still current,
     * and then kept as a Revision. It brings back any removed Participant it references.
     * Deletes and restores are Expense changes like edits. A change applied before is
     * answered as the first time and not applied again. Once it has answered, the notifier
     * hears of the Expense changes this push applied. A change that isn't `syncChangeSchema`
     * is refused as `malformed`.
     */
    async push(
      tripId: string,
      acting: string,
      { changes: pushed }: PushEnvelope,
    ): Promise<PushResponse> {
      const results: Array<ChangeResult> = [];
      const applied: Array<AppliedExpenseChange> = [];
      for (const unread of pushed) {
        const change = syncChangeSchema.safeParse(unread).data;
        if (!change) {
          results.push({ changeId: unread.id, status: 'rejected', problems: ['malformed'] });
          continue;
        }
        const { result, fresh } = await applyOnce(change, tripId, acting);
        results.push(result);
        if (fresh && change.kind === 'expense' && result.status === 'accepted' && result.version) {
          applied.push({ change, version: result.version, by: acting });
        }
      }
      // Fire-and-forget: the device doesn't wait for anyone to be notified.
      if (applied.length > 0) {
        void notifier.notifyAffected(tripId, applied);
      }
      return { results };
    },

    /**
     * The whole-Trip pull: the Trip with its Participants and its Expenses. Given `since`, the
     * Trip version the device has, it answers `trip: null` while the Trip is still at that
     * version. Either way it brings the rate entries the Trip's Expenses need that the rate
     * table has (ADR 0003), without waiting for the provider: the rest are filled in the
     * background for a later pull, and rates become fixed without the Trip changing. The Trip
     * is read in one repeatable-read transaction, so it is as it was at one moment, between two
     * applied changes and never inside one: e.g. never with an Expense whose new Participant it
     * doesn't show. It says `you`, the Participant of the session's Account. Throws for a Trip
     * the server doesn't have.
     */
    async pull(tripId: string, you: string, since?: number): Promise<PullResponse> {
      const trip = await db.transaction(async (tx) => createTripStore(tx).readTrip(tripId), {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      });
      // As in `lockAndReadTrip`: only a pull racing the operator's deletion of the Trip fails here.
      if (!trip) {
        throw new Error(`Trip ${tripId} is gone`);
      }
      return {
        trip: since === trip.version ? null : serverTripOf(trip),
        rates: await rates.forTrip(trip),
        you,
      };
    },
  };
}

export type TripSync = ReturnType<typeof createTripSync>;

/** Locks the Trip until the transaction ends (`lockTrip`) and reads it whole. */
async function lockAndReadTrip(tx: Transaction, tripId: string): Promise<WholeTrip> {
  await lockTrip(tx, tripId);
  const trip = await createTripStore(tx).readTrip(tripId);
  // The guard found the Trip before. Only the operator deletes a Trip (the erasure steps in
  // deploy/osieka-dev), so a push that races that fails here.
  if (!trip) {
    throw new Error(`Trip ${tripId} is gone`);
  }
  return trip;
}

/** Whether `adding` more live Participants would make the Trip's more than `PARTICIPANT_LIMIT`. */
function tooMany({ participants }: TripPeople, adding: number): boolean {
  return participants.length + adding > PARTICIPANT_LIMIT;
}

/** An accepted change's result, naming the Participants it brought back only if there are any. */
function accepted(changeId: string, version: number | null, restored: Array<string>): ChangeResult {
  const result = { changeId, status: 'accepted', version } as const;
  return restored.length > 0 ? { ...result, restored } : result;
}

/**
 * Records an applied change of `subjectId`, made by the `acting` Participant, with the Expense
 * version it made and the Participants it brought back, and bumps the Trip version, in the
 * transaction that applied it. A retry racing this one may have recorded it first; it was
 * applied either way.
 */
async function recordChange(
  tx: Transaction,
  {
    change,
    tripId,
    subjectId,
    version,
    acting,
    restored = [],
  }: {
    change: SyncChange;
    tripId: string;
    subjectId: string;
    version: number | null;
    acting: string;
    restored?: Array<string>;
  },
): Promise<void> {
  await tx
    .insert(changes)
    .values({
      id: change.id,
      tripId,
      subjectId,
      version,
      restored: restored.length > 0 ? restored : null,
      participantId: acting,
    })
    .onConflictDoNothing();
  await tx
    .update(trips)
    .set({ version: sql`${trips.version} + 1` })
    .where(eq(trips.id, tripId));
}

/**
 * The whole Trip as the pull returns it, with removed Participants kept apart and those with an
 * Account named.
 */
function serverTripOf({ participants, ...trip }: WholeTrip): ServerTrip {
  return { ...trip, ...tripPeople(participants), accounts: tripAccounts(participants) };
}
