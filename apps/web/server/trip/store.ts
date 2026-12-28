import {
  editedSchema,
  expenseStateSchema,
  participantSchema,
  revisionSchema,
  roleSchema,
  storedExpenseSchema,
  tripSchema,
  tripVersionSchema,
} from '@osi/owe-yeah-domain';
import type { Revision, TripAccount, TripPeople } from '@osi/owe-yeah-domain';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database, Transaction } from '../db/client';
import { changes, expenses, participants, revisions, trips } from '../db/schema';

/** How a Trip's details and version are read back from the database. */
export const storedTripSchema = tripSchema.extend({ version: tripVersionSchema });

/** A Trip as the server keeps it: its details and its current version. */
export type StoredTrip = z.infer<typeof storedTripSchema>;

const storedParticipantSchema = participantSchema.extend({
  removed: z.boolean(),
  hasAccount: z.boolean(),
  role: roleSchema.nullable(),
});

/**
 * A Participant as the server keeps them: removed ones are kept, softly; whether an Account is
 * them, and its role in the Trip.
 */
export type StoredParticipant = z.infer<typeof storedParticipantSchema>;

const wholeTripSchema = storedTripSchema.extend({
  edited: editedSchema.nullable(),
  participants: z.array(storedParticipantSchema),
  expenses: z.array(storedExpenseSchema),
});

/**
 * A whole Trip as the server keeps it: its details, who last changed them and when (`null`
 * where not known), its Participants, removed ones included, in the order they were added,
 * and its Expenses, deleted ones included, in the order they were created.
 */
export type WholeTrip = z.infer<typeof wholeTripSchema>;

/**
 * A Trip's stored Participants split the way the domain takes them: those taking part, and
 * the removed ones kept apart, each in the order they were added.
 */
export function tripPeople(participants: ReadonlyArray<StoredParticipant>): TripPeople {
  const shown = ({ id, name }: StoredParticipant) => ({ id, name });
  return {
    participants: participants.filter(({ removed }) => !removed).map(shown),
    removedParticipants: participants.filter(({ removed }) => removed).map(shown),
  };
}

/** The Participants that have an Account, with their roles, as the pull says them. */
export function tripAccounts(participants: ReadonlyArray<StoredParticipant>): Array<TripAccount> {
  return participants
    .filter(({ hasAccount }) => hasAccount)
    .map(({ id, role }) => ({ participantId: id, role }));
}

/**
 * Locks the Trip `tripId` until the transaction ends. Every change of a Trip takes it first, so
 * changes to one Trip apply one at a time and no check races another change: e.g. an Expense
 * referencing a Participant that is being removed, or devices registering past a limit together.
 */
export async function lockTrip(tx: Transaction, tripId: string): Promise<void> {
  await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for('update');
}

/**
 * Every server read of a Trip, each parsed by the domain schemas on the way out, so their
 * defaults apply to rows stored before them. Expense state is untyped JSON until
 * `expenseStateSchema` parses it. Built on the database, or on a transaction to
 * read inside it. Reads are whole: consumers filter for themselves. Writes are the sync push's.
 */
export function createTripStore(db: Database | Transaction) {
  /** A Trip's Participants, removed ones included, in the order they were added. */
  function participantsOf(tripId: string) {
    return (
      db
        .select({
          id: participants.id,
          name: participants.name,
          removed: participants.removed,
          hasAccount: sql<boolean>`${participants.accountId} is not null`,
          role: participants.role,
        })
        .from(participants)
        .where(eq(participants.tripId, tripId))
        // Participants created in one transaction share `createdAt`; their UUIDv7 ids then
        // keep the order the device generated them in.
        .orderBy(asc(participants.createdAt), asc(participants.id))
    );
  }

  /**
   * A Trip's Expenses, deleted ones included, in the order they were created, each with who
   * made the version it is at and when: the Revision of that version.
   */
  async function expensesOf(tripId: string) {
    const rows = await db
      .select({
        id: expenses.id,
        version: expenses.version,
        state: expenses.state,
        deleted: expenses.deleted,
        editedBy: revisions.participantId,
        editedAt: revisions.createdAt,
      })
      .from(expenses)
      .leftJoin(
        revisions,
        and(eq(revisions.expenseId, expenses.id), eq(revisions.version, expenses.version)),
      )
      .where(eq(expenses.tripId, tripId))
      .orderBy(asc(expenses.createdAt), asc(expenses.id));
    return rows.map(({ id, version, state, deleted, editedBy, editedAt }) => ({
      ...expenseStateSchema.parse(state),
      id,
      version,
      deleted,
      edited: editedAt && { by: editedBy, at: editedAt.toISOString() },
    }));
  }

  /**
   * Who last changed the Trip's details and when: the acting Participant of the latest Trip
   * change, its creation included. `null` for a Trip without one.
   */
  async function editedOf(tripId: string) {
    const [latest] = await db
      .select({ by: changes.participantId, at: changes.createdAt })
      .from(changes)
      .where(and(eq(changes.tripId, tripId), eq(changes.subjectId, tripId)))
      .orderBy(desc(changes.createdAt), desc(changes.id))
      .limit(1);
    return latest ? { by: latest.by, at: latest.at.toISOString() } : null;
  }

  return {
    /** The whole Trip `tripId` names (`WholeTrip`), or `null` when there is none. */
    async readTrip(tripId: string): Promise<WholeTrip | null> {
      const [trip, tripParticipants, tripExpenses, edited] = await Promise.all([
        db
          .select({
            id: trips.id,
            name: trips.name,
            currency: trips.currency,
            version: trips.version,
          })
          .from(trips)
          .where(eq(trips.id, tripId))
          .then(([row]) => row),
        participantsOf(tripId),
        expensesOf(tripId),
        editedOf(tripId),
      ]);
      if (!trip) {
        return null;
      }
      return wholeTripSchema.parse({
        ...trip,
        edited,
        participants: tripParticipants,
        expenses: tripExpenses,
      });
    },

    /**
     * The Revisions of the Trip's Expense `expenseId`, newest first: none for an Expense the
     * Trip doesn't have.
     */
    async revisions(tripId: string, expenseId: string): Promise<Array<Revision>> {
      const rows = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.tripId, tripId), eq(revisions.expenseId, expenseId)))
        .orderBy(desc(revisions.version));
      return rows.map(({ version, state, deleted, participantId, createdAt }) =>
        revisionSchema.parse({
          version,
          expense: { ...expenseStateSchema.parse(state), id: expenseId },
          deleted,
          edited: { by: participantId, at: createdAt.toISOString() },
        }),
      );
    },
  };
}

export type TripStore = ReturnType<typeof createTripStore>;
