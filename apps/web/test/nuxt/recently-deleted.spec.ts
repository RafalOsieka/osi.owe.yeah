import type { Participant } from '@osi/owe-yeah-domain';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import { computed, ref } from 'vue';
import RecentlyDeleted from '../../app/pages/trips/[id]/deleted.vue';
import type { LocalEdited, LocalExpense } from '../../app/sync/local-trip';
import { withOpenTrip } from './open-trip';

const kasia: Participant = { id: '019a2b3c-4d5e-7f00-8a1b-000000000001', name: 'Kasia' };

// The page reads the open Trip only; each test sets what it holds.
const open = { you: ref<Participant | null>(null), deleted: ref<Array<LocalExpense>>([]) };

const openTrip = withOpenTrip({
  trip: computed(() => ({
    id: '019a2b3c-4d5e-7f00-8a1b-2c3d4e5f6a7b',
    deletedExpenses: open.deleted.value,
  })),
  you: open.you,
  everyone: ref([kasia]),
  saveExpense: async () => [],
});

function deletedLidl(edited: LocalEdited | null): LocalExpense {
  return {
    id: '019a2b3c-4d5e-7f00-8a1b-200000000001',
    title: 'Lidl Rovinj',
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
    deleted: true,
    edited,
    revision: 2,
    base: { version: 2 },
    unsynced: null,
  };
}

async function deletedLine(you: Participant | null, edited: LocalEdited | null): Promise<string> {
  open.you.value = you;
  open.deleted.value = [deletedLidl(edited)];
  const wrapper = await mountSuspended(RecentlyDeleted, openTrip);
  return wrapper.find('li').text();
}

describe('Recently deleted', () => {
  it("reads neutrally when neither you nor the deletion's author is known", async () => {
    const line = await deletedLine(null, null);

    expect(line).toContain('Deleted not synced yet');
    expect(line).not.toContain('by you');
  });

  it('says "by you" when you deleted it', async () => {
    const line = await deletedLine(kasia, { by: kasia.id, at: null });

    expect(line).toContain('Deleted by you');
  });
});
