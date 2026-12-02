<script setup lang="ts">
// A Trip's initial on its tile, leading a My Trips row or an Invitation, so Trips tell apart
// at a glance. `tint` gives its background and initial: the Trip's identity tint on My Trips
// (`distinctAvatarColors`), the primary tint on an Invitation; without it the tile is neutral
// (a Settled Trip), a step lighter in dark mode so it shows on the card. Decorative: the Trip's
// name is beside it.
const { name, tint = null } = defineProps<{
  name: string;
  /** Classes of the tile's background and initial. */
  tint?: string | null;
}>();
</script>

<template>
  <span
    class="grid size-12 shrink-0 place-items-center rounded-tile text-xl font-semibold"
    :class="tint ?? 'bg-elevated text-muted dark:bg-accented'"
    aria-hidden="true"
  >
    {{ initialOf(name) }}
  </span>
</template>
