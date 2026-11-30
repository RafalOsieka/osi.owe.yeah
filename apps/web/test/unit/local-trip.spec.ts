import type { Expense, ServerTrip } from '@osi/owe-yeah-domain';
import { describe, expect, it } from 'vitest';
import type { Held, OutboxEntry, QueuedChange } from '../../app/sync/db';
import { localTrip } from '../../app/sync/local-trip';

const tripId = '019a2b3c-4d5e-7f00-8a1b-2c3d4e5f6a7b';
const kasia = { id: '019a2b3c-4d5e-7f00-8a1b-000000000001', name: 'Kasia' };
const ania = { id: '019a2b3c-4d5e-7f00-8a1b-000000000002', name: 'Ania' };

function expense(id: string, title: string): Expense {
  return {
    id,
    title,
    currency: 'EUR',
    time: { instant: '2026-07-14T21:30:00Z', zone: 'Europe/Zagreb' },
    mainPayerId: kasia.id,
    lineItems: [
      {
        name: '',
        unitPrice: 2450,
        quantity: 1,
        split: { mode: 'even', participantIds: [kasia.id] },
      },
    ],
  };
}

const lidl = expense('019a2b3c-4d5e-7f00-8a1b-200000000001', 'Lidl Rovinj');
const ferry = expense('019a2b3c-4d5e-7f00-8a1b-200000000002', 'Ferry');

const edited = { by: kasia.id, at: '2026-07-15T08:00:00.000Z' };

const pulled: ServerTrip = {
  id: tripId,
  name: 'Croatia 2026',
  currency: 'EUR',
  participants: [kasia],
  removedParticipants: [],
  accounts: [{ participantId: kasia.id, role: 'owner' }],
  edited: null,
  version: 7,
  expenses: [
    { ...lidl, version: 3, deleted: false, edited },
    { ...ferry, version: 1, deleted: false, edited },
  ],
};

// Outbox entries in the order they are made, as IndexedDB numbers them.
let seq = 0;
function entry(change: QueuedChange, held: OutboxEntry['held'] = null): OutboxEntry {
  return { seq: ++seq, tripId, change, held };
}

describe('localTrip', () => {
  it('shows pending changes on top of the pulled Trip, and bases a new edit on them', () => {
    const edit = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000001',
      kind: 'expense',
      base: { version: 3 },
      expense: { ...lidl, title: 'Konzum' },
      deleted: false,
    } as const;
    const added = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000002',
      kind: 'participant',
      participant: ania,
      removed: false,
    } as const;

    const trip = localTrip(pulled, [entry(edit), entry(added)], [], kasia.id);

    expect(trip?.participants).toEqual([kasia, ania]);
    expect(trip?.expenses).toEqual([
      {
        ...lidl,
        title: 'Konzum',
        deleted: false,
        // Made on this device, by you: the server has no time for it yet.
        edited: { by: kasia.id, at: null },
        revision: null,
        base: { after: edit.id },
        unsynced: { status: 'pending' },
      },
      { ...ferry, deleted: false, edited, revision: 1, base: { version: 1 }, unsynced: null },
    ]);
  });

  it('says which Revision each Expense is at, none while a change of this device is on top', () => {
    const edit = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000007',
      kind: 'expense',
      base: { version: 3 },
      expense: { ...lidl, title: 'Konzum' },
      deleted: false,
    } as const;

    expect(localTrip(pulled, [], [], kasia.id)?.expenses).toMatchObject([
      { title: 'Lidl Rovinj', revision: 3 },
      { title: 'Ferry', revision: 1 },
    ]);
    expect(localTrip(pulled, [entry(edit)], [], kasia.id)?.expenses).toMatchObject([
      { title: 'Konzum', revision: null },
      { title: 'Ferry', revision: 1 },
    ]);
  });

  it('keeps deleted Expenses apart for Recently deleted, also while a deletion is not synced', () => {
    const serverTrip: ServerTrip = {
      ...pulled,
      expenses: [{ ...lidl, version: 4, deleted: true, edited }, pulled.expenses[1]!],
    };
    const deletion = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000006',
      kind: 'expense',
      base: { version: 1 },
      expense: ferry,
      deleted: true,
    } as const;

    const trip = localTrip(serverTrip, [entry(deletion)], [], kasia.id);

    expect(trip?.expenses).toEqual([]);
    expect(trip?.deletedExpenses).toMatchObject([
      { title: 'Lidl Rovinj', edited, unsynced: null },
      { title: 'Ferry', edited: { by: kasia.id, at: null }, unsynced: { status: 'pending' } },
    ]);
  });

  it('marks an Expense whose change the server holds back with why', () => {
    const refused = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000003',
      kind: 'expense',
      base: { version: null },
      expense: expense('019a2b3c-4d5e-7f00-8a1b-200000000003', 'Pizza'),
      deleted: false,
    } as const;
    const held: Held = {
      changeId: refused.id,
      status: 'rejected',
      problems: ['unknownMainPayer'],
    };

    const trip = localTrip(pulled, [entry(refused, held)], [], kasia.id);

    expect(trip?.expenses.at(-1)).toMatchObject({ title: 'Pizza', unsynced: held });
  });

  it('shows a Trip created on this device before the server has it, with its creator first and its Owner', () => {
    const created = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000004',
      kind: 'trip',
      trip: { name: 'Mazury 2026', currency: 'PLN' },
      creator: kasia,
    } as const;
    const added = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000005',
      kind: 'participant',
      participant: ania,
      removed: false,
    } as const;

    expect(localTrip(null, [entry(created), entry(added)], [], kasia.id)).toEqual({
      id: tripId,
      name: 'Mazury 2026',
      currency: 'PLN',
      edited: { by: kasia.id, at: null },
      accounts: [{ participantId: kasia.id, role: 'owner' }],
      participants: [kasia, ania],
      removedParticipants: [],
      expenses: [],
      deletedExpenses: [],
      rates: [],
    });
  });

  it('sets removed Participants apart, and brings back one that a pending Expense references', () => {
    const ola = { id: '019a2b3c-4d5e-7f00-8a1b-000000000003', name: 'Ola' };
    const serverTrip: ServerTrip = { ...pulled, participants: [kasia], removedParticipants: [ola] };
    const removeAnia = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000006',
      kind: 'participant',
      participant: ania,
      removed: true,
    } as const;
    // Made offline before someone else removed Ola.
    const withOla = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000007',
      kind: 'expense',
      base: { version: null },
      expense: { ...expense('019a2b3c-4d5e-7f00-8a1b-200000000003', 'Pizza'), mainPayerId: ola.id },
      deleted: false,
    } as const;

    expect(localTrip(serverTrip, [entry(removeAnia)], [], kasia.id)).toMatchObject({
      participants: [kasia],
      removedParticipants: [ola, ania],
    });
    expect(localTrip(serverTrip, [entry(withOla)], [], kasia.id)).toMatchObject({
      participants: [kasia, ola],
      removedParticipants: [],
    });
  });

  it('shows Trip details changed on this device as changed by you, not yet synced', () => {
    const renamed = {
      id: '019a2b3c-4d5e-7f00-8a1b-100000000008',
      kind: 'trip',
      trip: { name: 'Chorwacja', currency: 'PLN' },
    } as const;

    expect(localTrip(pulled, [entry(renamed)], [], kasia.id)).toMatchObject({
      name: 'Chorwacja',
      currency: 'PLN',
      edited: { by: kasia.id, at: null },
    });
  });

  it('has no Trip to show before there is one', () => {
    expect(localTrip(null, [], [], kasia.id)).toBeNull();
  });
});
