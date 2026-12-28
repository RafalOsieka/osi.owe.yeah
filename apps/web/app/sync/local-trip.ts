import { restoredBy } from '@osi/owe-yeah-domain';
import type {
  Edited,
  Expense,
  Participant,
  RateEntry,
  ServerTrip,
  StoredExpense,
  TripAccount,
  TripPeople,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import type { ExpenseBase, Held, OutboxEntry, QueuedChange } from './db';

/** Why an Expense shown on this device has not reached the others yet. */
export type Unsynced = { status: 'pending' } | Held;

/**
 * Who made what this device shows and when, by the server's clock; `at` is `null` for a
 * change made on this device the server has not answered yet.
 */
export type LocalEdited = Omit<Edited, 'at'> & { at: string | null };

/** An Expense as this device shows it, which may include changes not synced yet. */
export type LocalExpense = Expense & {
  /** Deleted softly: listed under Recently deleted, where it can be restored. */
  deleted: boolean;
  /** Who made the version shown and when; `null` where not known. */
  edited: LocalEdited | null;
  /**
   * The number of the Revision the Expense is at; `null` while a change of this device sits on
   * top of it.
   */
  revision: number | null;
  /** What a new edit of the Expense is based on, for the device's save; screens read `revision`. */
  base: ExpenseBase;
  /** `null` once the server has the Expense as shown. */
  unsynced: Unsynced | null;
};

/**
 * A Trip as this device shows it: the pulled Trip with the outbox on top. Deleted Expenses
 * and removed Participants are kept apart, so balances, the Expense list and the pickers
 * never see them; older versions and deleted Expenses can still name removed Participants.
 */
export type LocalTrip = TripWithParticipants &
  TripPeople & {
    /** Who last changed the Trip's details and when; `null` where not known. */
    edited: LocalEdited | null;
    /**
     * The Participants that have an Account, with their roles, as the server last said; a Trip
     * created here has its creator as its Owner.
     */
    accounts: Array<TripAccount>;
    expenses: Array<LocalExpense>;
    /** Deleted Expenses, for Recently deleted. */
    deletedExpenses: Array<LocalExpense>;
    /** The rate entries this device has, converting Expenses into the Trip currency. */
    rates: ReadonlyArray<RateEntry>;
  };

/** A Trip as this device shows it, before deleted Expenses are set apart. */
type AllExpenses = Omit<LocalTrip, 'deletedExpenses' | 'rates'>;

/** An Expense of the Trip by its id, deleted or not. */
export function findExpense(trip: LocalTrip, expenseId: string): LocalExpense | undefined {
  return [...trip.expenses, ...trip.deletedExpenses].find(({ id }) => id === expenseId);
}

/** The Expense itself, without what this device knows about it, e.g. to save it again. */
export function toExpense(local: LocalExpense): Expense {
  const {
    deleted: _deleted,
    edited: _edited,
    revision: _revision,
    base: _base,
    unsynced: _unsynced,
    ...expense
  } = local;
  return expense;
}

/**
 * The Trip as this device shows it: `serverTrip` with every change still in the outbox applied
 * on top, in order, so a pull never hides the device's own changes (ADR 0002); each of them
 * made by `you`. A Trip created here shows its creator, before its first sync too. An Expense
 * with a held change stays held, whatever was queued after it. Deleted Expenses are set apart.
 * A pending Expense brings back the removed Participants it references, as the server will.
 * Expenses are converted with `rates`, the rate entries the device has. `null` when there is
 * nothing to show yet.
 */
export function localTrip(
  serverTrip: ServerTrip | null,
  outbox: ReadonlyArray<OutboxEntry>,
  rates: ReadonlyArray<RateEntry>,
  you: string,
): LocalTrip | null {
  let trip: AllExpenses | null = serverTrip && {
    id: serverTrip.id,
    name: serverTrip.name,
    currency: serverTrip.currency,
    edited: serverTrip.edited,
    accounts: serverTrip.accounts,
    participants: serverTrip.participants,
    removedParticipants: serverTrip.removedParticipants,
    expenses: serverTrip.expenses.map(({ version, ...expense }) => ({
      ...expense,
      revision: version,
      base: { version },
      unsynced: null,
    })),
  };

  for (const { tripId, change, held } of outbox) {
    const edited = { by: you, at: null };
    if (change.kind === 'trip') {
      trip = trip
        ? { ...trip, ...change.trip, edited }
        : {
            id: tripId,
            ...change.trip,
            edited,
            accounts: creatorAsOwner(change),
            participants: change.creator ? [change.creator] : [],
            removedParticipants: [],
            expenses: [],
          };
    } else if (trip && change.kind === 'participant') {
      trip = { ...trip, ...withParticipant(trip, change.participant, change.removed) };
    } else if (trip && change.kind === 'expense') {
      trip = { ...trip, ...withRestored(trip, change) };
      const before = trip.expenses.find(({ id }) => id === change.expense.id)?.unsynced;
      const heldBefore = before && before.status !== 'pending' ? before : null;
      trip = {
        ...trip,
        expenses: upsert(trip.expenses, {
          ...change.expense,
          deleted: change.deleted,
          edited,
          revision: null,
          base: { after: change.id },
          unsynced: heldBefore ?? held ?? { status: 'pending' },
        }),
      };
    }
  }
  return (
    trip && {
      ...trip,
      expenses: trip.expenses.filter(({ deleted }) => !deleted),
      deletedExpenses: trip.expenses.filter(({ deleted }) => deleted),
      rates,
    }
  );
}

/**
 * The `ServerTrip` with a change the server accepted applied, an Expense at the version it
 * got, so the device shows it without waiting for the next pull. Its own Trip version stays,
 * so that pull still brings whatever others changed meanwhile, with who made the Expense's
 * version and when. A Trip created on this device gets its first `ServerTrip` here, at
 * version 0, with its creator as its Owner.
 */
export function withAccepted(
  serverTrip: ServerTrip | null,
  tripId: string,
  change: QueuedChange,
  version: number | null,
): ServerTrip | null {
  switch (change.kind) {
    case 'trip':
      return serverTrip
        ? { ...serverTrip, ...change.trip }
        : {
            id: tripId,
            ...change.trip,
            edited: null,
            participants: change.creator ? [change.creator] : [],
            removedParticipants: [],
            accounts: creatorAsOwner(change),
            expenses: [],
            version: 0,
          };
    case 'participant':
      return (
        serverTrip && {
          ...serverTrip,
          ...withParticipant(serverTrip, change.participant, change.removed),
        }
      );
    case 'expense':
      return (
        serverTrip &&
        withExpense(
          { ...serverTrip, ...withRestored(serverTrip, change) },
          { ...change.expense, version: version ?? 1, deleted: change.deleted, edited: null },
        )
      );
  }
}

/** A Trip created on this device as the server makes it: its creator, if named, is its Owner. */
function creatorAsOwner({ creator }: Extract<QueuedChange, { kind: 'trip' }>): Array<TripAccount> {
  return creator ? [{ participantId: creator.id, role: 'owner' }] : [];
}

/** The `ServerTrip` with `expense` as the server has it, e.g. the current one from a Conflict. */
export function withExpense(serverTrip: ServerTrip, expense: StoredExpense): ServerTrip {
  return { ...serverTrip, expenses: upsert(serverTrip.expenses, expense) };
}

/** The Trip's people with `participant` added, renamed, removed or brought back. */
function withParticipant(
  people: TripPeople,
  participant: Participant,
  removed: boolean,
): TripPeople {
  const others = (list: ReadonlyArray<Participant>) =>
    list.filter(({ id }) => id !== participant.id);
  return removed
    ? {
        participants: others(people.participants),
        removedParticipants: upsert(people.removedParticipants, participant),
      }
    : {
        participants: upsert(people.participants, participant),
        removedParticipants: others(people.removedParticipants),
      };
}

/** The Trip's people with the removed Participants an Expense change brings back (`restoredBy`). */
function withRestored(people: TripPeople, change: Parameters<typeof restoredBy>[1]): TripPeople {
  return restoredBy(people, change).reduce<TripPeople>(
    (restored, participant) => withParticipant(restored, participant, false),
    {
      participants: people.participants,
      removedParticipants: people.removedParticipants,
    },
  );
}

/** `items` with `item` in place of the one with its id, or added at the end. */
function upsert<T extends { id: string }>(items: ReadonlyArray<T>, item: T): Array<T> {
  return items.some(({ id }) => id === item.id)
    ? items.map((other) => (other.id === item.id ? item : other))
    : [...items, item];
}
