import type {
  Expense,
  ExpenseChange,
  Participant,
  ParticipantChange,
  SplitExpense,
  StoredExpense,
  SyncChange,
  TripChange,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';
import { expect } from 'vitest';

// Trips, Expenses and sync changes as the test suites build them: the db, api and ui suites
// push them to the server, the device tests save them on a device. Pure, apart from fresh ids.

/** A Participant called `name`, with a fresh id. */
export function participant(name: string): Participant {
  return { id: uuidv7(), name };
}

/** A Trip in EUR, not yet on the server. */
export function newTrip(
  name = 'Croatia 2026',
  participants: Array<Participant> = [],
): TripWithParticipants {
  return { id: uuidv7(), name, currency: 'EUR', participants };
}

/** A change setting the Trip's name and currency; one creating the Trip names its `creator`. */
export function tripChange(
  { name, currency }: Pick<TripWithParticipants, 'name' | 'currency'>,
  creator?: Participant,
): TripChange {
  return { id: uuidv7(), kind: 'trip', trip: { name, currency }, ...(creator && { creator }) };
}

/** A change adding or renaming `changed`, or removing them when `removed`. */
export function participantChange(changed: Participant, removed = false): ParticipantChange {
  return { id: uuidv7(), kind: 'participant', participant: changed, removed };
}

/** A change saving `expense` over its Revision `baseVersion`, or adding it without one. */
export function change(expense: Expense, baseVersion: number | null = null): ExpenseChange {
  return { id: uuidv7(), kind: 'expense', baseVersion, expense, deleted: false };
}

/** A change deleting `expense`, its state kept as it was. */
export function deletion(expense: Expense, baseVersion: number): ExpenseChange {
  return { ...change(expense, baseVersion), deleted: true };
}

/** `expense` as the pull returns it at `version`, made by the Participant `by` at whatever time. */
export function stored(expense: Expense, version: number, by: string): StoredExpense {
  // The matcher is untyped; it stands in for the time string.
  const at = expect.any(String) as string;
  return { ...expense, version, deleted: false, edited: { by, at } };
}

/**
 * The Trip's creation, as a device's outbox holds it: the Trip change naming its first
 * Participant as its creator, and the others added after it.
 */
export function creation({ participants, ...trip }: TripWithParticipants): Array<SyncChange> {
  const [creator, ...others] = participants;
  if (!creator) {
    throw new Error('A Trip is created by its first Participant');
  }
  return [tripChange(trip, creator), ...others.map((added) => participantChange(added))];
}

/**
 * A plain Expense "Lidl Rovinj" of 24.50 EUR paid by `payer`, split evenly between `ticked`;
 * `title` and `unitPrice` (in minor units) replace those.
 */
export function plainExpense(
  payer: Participant,
  ticked: Array<Participant> = [payer],
  { title = 'Lidl Rovinj', unitPrice = 2450 }: { title?: string; unitPrice?: number } = {},
): SplitExpense {
  return {
    id: uuidv7(),
    title,
    currency: 'EUR',
    time: { instant: '2026-07-14T21:30:00Z', zone: 'Europe/Zagreb' },
    mainPayerId: payer.id,
    lineItems: [
      {
        name: '',
        unitPrice,
        quantity: 1,
        split: { mode: 'even', participantIds: ticked.map(({ id }) => id) },
      },
    ],
  };
}
