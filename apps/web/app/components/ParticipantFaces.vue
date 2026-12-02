<script setup lang="ts">
import type { Participant } from '@osi/owe-yeah-domain';
import type { AvatarColor } from '~/utils/avatar';

// The first faces of a Trip's Participants, overlapping, then "+N" for the rest: on a My Trips
// row and an Invitation (`xs`), and on the Trip tab's People card (`sm`). Decorative: the row
// says how many there are in words. `colors` gives the tints where no Trip is open.
const {
  participants,
  max,
  size = 'xs',
  colors = undefined,
} = defineProps<{
  participants: readonly Participant[];
  /** How many faces to show before "+N". */
  max: number;
  size?: 'xs' | 'sm';
  colors?: Map<string, AvatarColor>;
}>();

const faces = computed(() => participants.slice(0, max));
const more = computed(() => Math.max(0, participants.length - max));
</script>

<template>
  <span class="flex shrink-0" aria-hidden="true">
    <ParticipantAvatar
      v-for="(person, index) in faces"
      :key="person.id"
      :participant="person"
      :color="colors?.get(person.id)"
      :size="size"
      class="ring-2 ring-(--ui-bg)"
      :class="{ '-ms-1': index > 0 && size === 'xs', '-ms-1.5': index > 0 && size === 'sm' }"
    />
    <span
      v-if="more > 0"
      class="grid place-items-center rounded-full bg-elevated font-semibold text-toned ring-2 ring-(--ui-bg)"
      :class="size === 'xs' ? '-ms-1 h-6 min-w-6 px-1 text-micro' : '-ms-1.5 size-8 text-xs'"
    >
      +{{ more }}
    </span>
  </span>
</template>
