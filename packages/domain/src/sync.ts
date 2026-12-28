import { z } from 'zod';
import {
  expenseProblemSchema,
  expenseProblems,
  expenseSchema,
  referencedParticipantIds,
} from './expense.ts';
import type { ExpenseProblem } from './expense.ts';
import { pendingInvitationSchema } from './invitation.ts';
import { participantIdSchema, participantSchema } from './participant.ts';
import type { Participant } from './participant.ts';
import { rateEntrySchema } from './rates.ts';
import {
  expenseVersionSchema,
  revisionSchema,
  serverTripSchema,
  storedExpenseSchema,
  tripVersionSchema,
} from './server-trip.ts';
import type { TripPeople } from './server-trip.ts';
import { tripIdSchema, tripSchema } from './trip.ts';

/**
 * The sync schema: the shape of pushes, pulls and Revisions. The server speaks only the
 * newest one and answers an older app's requests to `/api` with 426 "update needed" (ADR
 * 0002). Bump it whenever an older app could no longer talk to the server: the wire contract
 * test (`test/wire-contract.spec.ts`) fails on any wire schema change until that is decided.
 * It counts apart from the device store's version: not every store change touches the wire. A
 * bump that changes what the outbox has to send also appends a link to the store's migration
 * chain (`migrations` in the web app), so queued changes go out in the new schema.
 */
export const SYNC_SCHEMA_VERSION = 6;

/** The request header that carries the sync schema version the app speaks. */
export const SYNC_SCHEMA_HEADER = 'x-sync-schema';

/**
 * The status text of the server's 404 for a Trip the Account isn't in, or no such Trip, or a
 * blocked one. The app deletes a Trip it holds only on this answer, never on a 404 from
 * something in front of the server, such as a proxy's route.
 */
export const NO_SUCH_TRIP = 'No such Trip';

/**
 * What every change carries besides its content: its id, a UUIDv7 from the device, which makes
 * a retry idempotent (ADR 0002). Who made it is no part of it: the server takes the acting
 * Participant from the session (ADR 0007).
 */
const changeMeta = {
  id: z.uuid({ version: 'v7' }),
};

/**
 * A Trip's details, last-write-wins (ADR 0002), changed only by an Admin. The change that
 * creates a Trip, made on a device, maybe offline, also names its `creator`: the Participant of
 * the Account that sends it, from "Your name". Pushed to a Trip the server doesn't have yet,
 * the server creates the Trip with that Participant and makes the Account its Owner; a
 * `creator` for a Trip that exists is ignored. A new Trip currency rewrites no Expense: each is
 * converted at the rate for the new pair (ADR 0003).
 */
export const tripChangeSchema = z.object({
  ...changeMeta,
  kind: z.literal('trip'),
  trip: tripSchema.omit({ id: true }),
  creator: participantSchema.optional(),
});

/**
 * A Participant added, renamed, removed or brought back, last-write-wins (ADR 0002); never a
 * Conflict. Removing is soft, only an Admin's, and refused while an Expense references the
 * Participant. Only an Admin brings one back this way.
 */
export const participantChangeSchema = z.object({
  ...changeMeta,
  kind: z.literal('participant'),
  participant: participantSchema,
  removed: z.boolean(),
});

/**
 * One change to an Expense (ADR 0002): its full new state, whether it is deleted, and the
 * version it was based on (`null` when creating it). Accepted only if that version is still
 * current. Deleting and restoring are changes like any edit: the state stays, `deleted` flips.
 */
export const expenseChangeSchema = z.object({
  ...changeMeta,
  kind: z.literal('expense'),
  baseVersion: expenseVersionSchema.nullable(),
  expense: expenseSchema,
  deleted: z.boolean(),
});

/** One change from a device's outbox. */
export const syncChangeSchema = z.discriminatedUnion('kind', [
  tripChangeSchema,
  participantChangeSchema,
  expenseChangeSchema,
]);

export type TripChange = z.infer<typeof tripChangeSchema>;
export type ParticipantChange = z.infer<typeof participantChangeSchema>;
export type ExpenseChange = z.infer<typeof expenseChangeSchema>;
export type SyncChange = z.infer<typeof syncChangeSchema>;

/**
 * The removed Participants an Expense change brings back: those its Expense references, unless
 * it deletes the Expense. The server applies them under the Trip lock, the device on top of
 * its pulled Trip.
 */
export function restoredBy(
  people: TripPeople,
  { expense, deleted }: Pick<ExpenseChange, 'expense' | 'deleted'>,
): Array<Participant> {
  if (deleted) {
    return [];
  }
  const referenced = referencedParticipantIds(expense);
  return people.removedParticipants.filter(({ id }) => referenced.has(id));
}

/**
 * Why an Expense change can't be applied (`expenseProblems`); empty when it can. A removed
 * Participant still counts as the Trip's, since the change brings them back (`restoredBy`).
 * The device checks it before queuing the change and the server again before accepting it.
 */
export function expenseChangeProblems(
  { expense }: Pick<ExpenseChange, 'expense'>,
  { participants, removedParticipants }: TripPeople,
): Array<ExpenseProblem> {
  return expenseProblems(expense, { participants: [...participants, ...removedParticipants] });
}

/** How many changes one push holds at most. */
export const PUSH_LIMIT = 100;

/** A push: changes to apply in order. Each is accepted or refused on its own. */
export const pushRequestSchema = z.object({
  changes: z.array(syncChangeSchema).min(1).max(PUSH_LIMIT),
});

export type PushRequest = z.infer<typeof pushRequestSchema>;

/**
 * A push as the server reads its body: only the envelope, 1 to 100 changes, each with a
 * UUIDv7 id. Each change is then read on its own (`syncChangeSchema`), so one it can't read
 * is refused as `malformed` without holding back the rest.
 */
export const pushEnvelopeSchema = z.object({
  changes: z
    .array(z.looseObject({ id: changeMeta.id }))
    .min(1)
    .max(PUSH_LIMIT),
});

export type PushEnvelope = z.infer<typeof pushEnvelopeSchema>;

/**
 * Why the server refused a change outright: a Trip rule (`expenseProblems`), an id another
 * Trip uses, an edit of an Expense the server does not have, removing a Participant an
 * Expense references or one that has an Account by now (`participantHasAccount`), a change of
 * the Trip details, a removal or a Participant change bringing a removed one back by an
 * Account that isn't an Admin (`notAdmin`, e.g. no longer one when its queued change
 * arrives), a new Trip currency once the Trip has a Repayment (`tripCurrencyLocked`), a change
 * it can't read (`malformed`, not `syncChangeSchema`), or a Participant change or Expense
 * change that would make the Trip's live Participants more than `PARTICIPANT_LIMIT`, by adding
 * one or bringing removed ones back, or a new Expense past `EXPENSE_LIMIT`.
 */
export const pushProblemSchema = z.enum([
  ...expenseProblemSchema.options,
  'expenseIdTaken',
  'unknownExpense',
  'participantIdTaken',
  'participantReferenced',
  'participantHasAccount',
  'notAdmin',
  'tripHasRepayments',
  'malformed',
  'tooManyParticipants',
  'tooManyExpenses',
]);

export type PushProblem = z.infer<typeof pushProblemSchema>;

/**
 * The outcome of one change. `accepted` gives an Expense's new version (`null` for Trip
 * and Participant changes, which have none), and the removed Participants the Expense brought
 * back by referencing them, if it did. `conflict` means the Expense changed since the
 * base version and gives its current state, which says who made it. `rejected` says why.
 * Refused changes leave the Trip as it was.
 */
export const changeResultSchema = z.discriminatedUnion('status', [
  z.object({
    changeId: z.uuid(),
    status: z.literal('accepted'),
    version: expenseVersionSchema.nullable(),
    restored: z.array(participantIdSchema).min(1).optional(),
  }),
  z.object({
    changeId: z.uuid(),
    status: z.literal('conflict'),
    current: storedExpenseSchema,
  }),
  z.object({
    changeId: z.uuid(),
    status: z.literal('rejected'),
    problems: z.array(pushProblemSchema).min(1),
  }),
]);

export type ChangeResult = z.infer<typeof changeResultSchema>;

export const pushResponseSchema = z.object({ results: z.array(changeResultSchema) });

export type PushResponse = z.infer<typeof pushResponseSchema>;

/** The pull's query: `since`, the Trip version the device has, if it has the Trip. */
export const pullQuerySchema = z.object({
  since: z.coerce.number().pipe(tripVersionSchema).optional(),
});

/**
 * The whole-Trip pull (ADR 0002). Asked with the Trip version the device has, it answers
 * `trip: null` while the Trip is still at that version. It always brings the rate entries the
 * Trip's Expenses need (ADR 0003), as they change without the Trip changing: a Provisional
 * rate becomes fixed once its date is over. `you` is the Participant of the session's Account
 * in the Trip, the one the app calls "you" (ADR 0007).
 */
export const pullResponseSchema = z.object({
  trip: serverTripSchema.nullable(),
  rates: z.array(rateEntrySchema),
  you: participantIdSchema,
});

export type PullResponse = z.infer<typeof pullResponseSchema>;

/**
 * My Trips as the server has it for the signed-in Account (`GET /api/trips`): each Trip it is
 * in with its Trip version, so the device pulls only the Trips new to it or whose version moved,
 * and the live Invitations to its email of Trips it isn't in, oldest first.
 */
export const myTripsResponseSchema = z.object({
  trips: z.array(z.object({ id: tripIdSchema, version: tripVersionSchema })),
  invitations: z.array(pendingInvitationSchema),
});

export type MyTripsResponse = z.infer<typeof myTripsResponseSchema>;

/** An Expense's Revisions, newest first, as History shows them. */
export const revisionsResponseSchema = z.object({ revisions: z.array(revisionSchema) });

export type RevisionsResponse = z.infer<typeof revisionsResponseSchema>;
