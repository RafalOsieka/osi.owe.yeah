import { PARTICIPANT_LIMIT } from '@osi/owe-yeah-domain';
import type { Participant } from '@osi/owe-yeah-domain';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import { computed, nextTick, ref } from 'vue';
import NewTrip from '../../app/pages/trips/new.vue';
import People from '../../app/pages/trips/[id]/people/index.vue';
import { withOpenTrip } from './open-trip';

// The Trip's live Participants, as each test sets them.
const participants = ref<Array<Participant>>([]);

function everyone(count: number): Array<Participant> {
  return Array.from({ length: count }, (_, index) => ({
    id: `019a2b3c-4d5e-7f00-8a1b-${String(index).padStart(12, '0')}`,
    name: `Participant ${index + 1}`,
  }));
}

// The People page and its layout read the open Trip only.
const openTrip = withOpenTrip({
  trip: computed(() => ({
    id: '019a2b3c-4d5e-7f00-8a1b-2c3d4e5f6a7b',
    name: 'Croatia 2026',
    currency: 'EUR',
    participants: participants.value,
    removedParticipants: [],
    accounts: [],
    expenses: [],
  })),
  you: ref(null),
  everyone: participants,
  unsynced: ref(0),
  lastFailure: ref(null),
  notices: ref([]),
  notifications: ref({ subscription: null, registered: null }),
  sync: async () => {},
  dismissNotice: async () => {},
  addParticipant: async () => {},
  removeParticipant: async () => 0,
});

describe('New Trip', () => {
  it('offers no more fields once "Your name" and the others make 100 Participants', async () => {
    const page = await mountSuspended(NewTrip);
    const addAnother = () =>
      page.findAll('button').find((button) => button.text() === 'Add another Participant')!;

    // "Your name" and one other field to start with; rendered once, after the last click.
    const button = addAnother();
    for (let count = 2; count < PARTICIPANT_LIMIT; count++) {
      button.element.click();
    }
    await nextTick();
    expect(page.findAll('input[placeholder]')).toHaveLength(PARTICIPANT_LIMIT + 1);

    expect(addAnother().attributes('disabled')).toBeDefined();
    expect(page.text()).toContain('A Trip can have at most 100 Participants.');
  });
});

const addParticipant = async (count: number) => {
  participants.value = everyone(count);
  const page = await mountSuspended(People, openTrip);
  return { page, button: page.findAll('button').find((b) => b.text() === 'Add Participant')! };
};

describe('People', () => {
  it('adds Participants until the Trip has 100', async () => {
    const { page, button } = await addParticipant(PARTICIPANT_LIMIT - 1);

    expect(button.attributes('disabled')).toBeUndefined();
    expect(page.text()).not.toContain('A Trip can have at most 100 Participants.');
  });

  it('offers no Add Participant once the Trip has 100, saying why', async () => {
    const { page, button } = await addParticipant(PARTICIPANT_LIMIT);

    expect(button.attributes('disabled')).toBeDefined();
    expect(page.text()).toContain('A Trip can have at most 100 Participants.');
  });
});
