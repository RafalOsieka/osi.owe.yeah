import type { Expense, Participant } from '@osi/owe-yeah-domain';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import { computed, ref } from 'vue';
import Conflict from '../../app/pages/trips/[id]/expenses/[expenseId]/conflict.vue';
import ExpenseDetailPage from '../../app/pages/trips/[id]/expenses/[expenseId]/index.vue';
import type { LocalExpense } from '../../app/sync/local-trip';
import { withOpenTrip } from './open-trip';

const kasia: Participant = { id: '019a2b3c-4d5e-7f00-8a1b-000000000001', name: 'Kasia' };
const marta: Participant = { id: '019a2b3c-4d5e-7f00-8a1b-000000000002', name: 'Marta' };
// Removed from the Trip after she paid for the Expense and changed it.
const ewa: Participant = { id: '019a2b3c-4d5e-7f00-8a1b-000000000003', name: 'Ewa' };

const tripId = '019a2b3c-4d5e-7f00-8a1b-2c3d4e5f6a7b';
const expenseId = '019a2b3c-4d5e-7f00-8a1b-200000000001';

// A dinner Ewa paid for, Even between the given Participants.
function dinner(participantIds: Array<string>): Expense {
  return {
    id: expenseId,
    title: 'Dinner',
    currency: 'EUR',
    time: { instant: '2026-07-14T19:30:00Z', zone: 'Europe/Zagreb' },
    mainPayerId: ewa.id,
    lineItems: [
      { name: '', unitPrice: 4500, quantity: 1, split: { mode: 'even', participantIds } },
    ],
  };
}

// This device's version is for Kasia and Marta, everyone in the Trip now; the one on the
// server, changed `by` someone (Ewa unless said), is for Marta and Ewa, as many people as the
// Trip has but not the same ones.
function conflicted(by = ewa.id): LocalExpense {
  return {
    ...dinner([kasia.id, marta.id]),
    deleted: false,
    edited: { by: kasia.id, at: null },
    revision: null,
    base: { version: 1 },
    unsynced: {
      status: 'conflict',
      changeId: '019a2b3c-4d5e-7f00-8a1b-300000000001',
      current: {
        ...dinner([marta.id, ewa.id]),
        version: 2,
        deleted: false,
        edited: { by, at: '2026-07-14T20:00:00Z' },
      },
    },
  };
}

/** Kasia's Open Trip, holding the Expense in Conflict. */
function openTripWith(expense: LocalExpense) {
  return withOpenTrip({
    trip: computed(() => ({
      id: tripId,
      currency: 'EUR',
      participants: [kasia, marta],
      removedParticipants: [ewa],
      expenses: [expense],
      deletedExpenses: [],
      rates: [],
    })),
    you: ref(kasia),
    everyone: ref([kasia, marta, ewa]),
  });
}

const openTrip = openTripWith(conflicted());

describe('a Conflict over an Expense with a removed Participant', () => {
  it('names the removed Participant on both versions and as the other side', async () => {
    const page = await mountSuspended(Conflict, {
      route: `/trips/${tripId}/expenses/${expenseId}/conflict`,
      ...openTrip,
    });
    const [yours, theirs] = page.findAll('section').map((card) => card.text());

    expect(page.text()).toContain('You and Ewa changed this Expense');
    expect(yours).toContain('Paid by Ewa');
    expect(yours).toContain('For all 2');
    expect(theirs).toContain("Ewa's change");
    expect(theirs).toContain('Paid by Ewa');
    expect(theirs).toContain('For Marta and Ewa');
  });
});

describe("an Expense's detail page with a Conflict from a removed Participant", () => {
  it('names her in the Conflict notice', async () => {
    const page = await mountSuspended(ExpenseDetailPage, {
      route: `/trips/${tripId}/expenses/${expenseId}`,
      ...openTrip,
    });

    expect(page.text()).toContain('Ewa changed this Expense too');
  });
});

describe('a Conflict with your own change from another device', () => {
  // Kasia changed it on her laptop too, and that change reached the server first.
  const yoursElsewhere = openTripWith(conflicted(kasia.id));

  it('names the devices, never you', async () => {
    const page = await mountSuspended(Conflict, {
      route: `/trips/${tripId}/expenses/${expenseId}/conflict`,
      ...yoursElsewhere,
    });
    const [here, there] = page.findAll('section').map((card) => card.text());

    expect(page.text()).toContain('You changed this Expense on two devices before it synced.');
    expect(here).toContain("This device's change");
    expect(here).toContain("The other device's change stays in History.");
    expect(here).toContain("Keep this device's change");
    expect(there).toContain("Other device's change");
    expect(there).toContain("This device's change is dropped for good. It won't be in History.");
    expect(there).toContain("Keep the other device's change");
    expect(page.text()).not.toContain('Kasia');
  });

  it('says so in the notice on its detail page', async () => {
    const page = await mountSuspended(ExpenseDetailPage, {
      route: `/trips/${tripId}/expenses/${expenseId}`,
      ...yoursElsewhere,
    });

    expect(page.text()).toContain('You changed this Expense on another device too.');
    expect(page.text()).toContain("Below is this device's change, not synced yet.");
  });
});
