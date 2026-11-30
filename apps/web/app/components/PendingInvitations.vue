<script setup lang="ts">
import type { PendingInvitation } from '@osi/owe-yeah-domain';

// The Invitations to the Account's email on My Trips, under its Notices and above its Trips
// (#315 B-11): each a dashed card with the Trip's name, its first faces, "Invitation" and a New
// badge. Tapping one opens a sheet (B-12), "Join Lisbon 2027?", with the Trip's Participants
// and "you" on the one it is for, Join as them, which opens the Trip, and Decline, which takes
// the Invitation off My Trips. Both need a connection; a failure says so and leaves the sheet
// open, and an Invitation that no longer works leaves the list as My Trips refreshes, closing
// its sheet.
const device = useDevice();
const online = useOnline();

const FACES = 4;
const cards = computed(() =>
  device.invitations.value.map((invitation) => ({
    invitation,
    initial: Array.from(invitation.trip.name)[0]?.toLocaleUpperCase() ?? '',
    faces: invitation.participants.slice(0, FACES),
    more: Math.max(0, invitation.participants.length - FACES),
    // Tinted as in the Trip, as far as its live Participants tell.
    colors: participantAvatarColors({ ...invitation, removedParticipants: [] }),
  })),
);

type Card = (typeof cards.value)[number];
const opened = shallowRef<Card | null>(null);
const open = computed({
  get: () => opened.value !== null,
  set: (value) => {
    if (!value) opened.value = null;
  },
});
useCloseOnBack(open);
// An Invitation that left My Trips meanwhile, e.g. dead once answering it failed, closes.
watch(cards, (now) => {
  if (opened.value && !now.some(({ invitation }) => invitation.id === opened.value?.invitation.id))
    opened.value = null;
});

const busy = ref<'join' | 'decline' | null>(null);
const failed = ref(false);

function show(card: Card): void {
  failed.value = false;
  opened.value = card;
}

/** Answers the open Invitation: `answer`, then closes the sheet; on a failure, says so. */
async function answer(kind: 'join' | 'decline', invitation: PendingInvitation): Promise<void> {
  busy.value = kind;
  failed.value = false;
  try {
    if (kind === 'join') {
      const tripId = await device.joinInvitation(invitation.id);
      opened.value = null;
      await navigateTo(`/trips/${tripId}`);
    } else {
      await device.declineInvitation(invitation.id);
      opened.value = null;
    }
  } catch {
    failed.value = true;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <ul v-if="cards.length > 0" class="mb-3 space-y-3">
    <li v-for="card in cards" :key="card.invitation.id">
      <button
        type="button"
        class="flex w-full cursor-pointer items-center gap-3.5 rounded-xl border-2 border-dashed border-primary/40 p-4 text-start transition-colors hover:bg-elevated/40 active:bg-elevated/70"
        @click="show(card)"
      >
        <span
          class="grid size-12 shrink-0 place-items-center rounded-[0.875rem] bg-primary/10 text-xl font-semibold text-primary"
          aria-hidden="true"
        >
          {{ card.initial }}
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-lg font-semibold tracking-tight text-highlighted">
            {{ card.invitation.trip.name }}
          </span>
          <span class="mt-1 flex min-w-0 items-center gap-2 text-sm text-muted">
            <span class="flex shrink-0" aria-hidden="true">
              <ParticipantAvatar
                v-for="(person, index) in card.faces"
                :key="person.id"
                :participant="person"
                :color="card.colors.get(person.id)"
                size="xs"
                class="ring-2 ring-(--ui-bg)"
                :class="{ '-ms-1': index > 0 }"
              />
              <span
                v-if="card.more > 0"
                class="-ms-1 grid h-6 min-w-6 place-items-center rounded-full bg-elevated px-1 text-[0.6875rem] font-semibold ring-2 ring-(--ui-bg)"
              >
                +{{ card.more }}
              </span>
            </span>
            <span class="truncate">{{ $t('myTrips.invitation.label') }}</span>
          </span>
        </span>
        <UBadge :label="$t('myTrips.invitation.new')" variant="subtle" class="shrink-0" />
      </button>
    </li>
  </ul>

  <UDrawer
    v-model:open="open"
    :title="opened ? $t('myTrips.invitation.title', { trip: opened.invitation.trip.name }) : ''"
    :description="opened ? $t('myTrips.invitation.help', { name: opened.invitation.you.name }) : ''"
    :ui="{ description: 'text-pretty', footer: 'pb-2' }"
  >
    <template v-if="opened" #body>
      <ul class="flex flex-wrap gap-2" :aria-label="$t('participants.title')">
        <li
          v-for="person in opened.invitation.participants"
          :key="person.id"
          class="flex h-11 min-w-0 items-center gap-2 rounded-full bg-default ps-1.5 pe-3 text-sm font-medium text-default ring ring-accented"
        >
          <ParticipantAvatar
            :participant="person"
            :color="opened.colors.get(person.id)"
            size="xs"
          />
          <span class="truncate">{{ person.name }}</span>
          <YouBadge v-if="person.id === opened.invitation.you.id" />
        </li>
      </ul>
      <AttentionNote v-if="failed" icon="i-lucide-cloud-off" class="mt-4">
        {{ $t('myTrips.invitation.failed') }}
      </AttentionNote>
    </template>
    <template v-if="opened" #footer>
      <UButton
        block
        size="xl"
        :label="$t('invitation.joinAs', { name: opened.invitation.you.name })"
        :loading="busy === 'join'"
        :disabled="!online || busy !== null"
        :aria-describedby="online ? undefined : 'invitation-offline'"
        @click="answer('join', opened.invitation)"
      />
      <UButton
        variant="ghost"
        color="neutral"
        block
        :label="$t('myTrips.invitation.decline')"
        :loading="busy === 'decline'"
        :disabled="!online || busy !== null"
        :aria-describedby="online ? undefined : 'invitation-offline'"
        @click="answer('decline', opened.invitation)"
      />
      <p v-if="!online" id="invitation-offline" class="text-center text-sm text-muted">
        {{ $t('invite.offline') }}
      </p>
    </template>
  </UDrawer>
</template>
