<script setup lang="ts">
// The first-use welcome of an empty list (My Trips, the Expenses tab): a large icon tile, what
// is missing, what the app does there, and the action that starts it (`#default`, the main one
// first, `size="xl"`). Centred in the space it is given; for "nothing to show" without a first
// step, use `UEmpty` instead.
const {
  icon,
  title,
  help,
  lead = null,
} = defineProps<{
  icon: string;
  title: string;
  help: string;
  /** A short line above the title, e.g. "No Trips yet" over a welcome. */
  lead?: string | null;
}>();
</script>

<template>
  <div class="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
    <span
      class="grid size-20 place-items-center rounded-3xl bg-primary/10 text-primary"
      aria-hidden="true"
    >
      <UIcon :name="icon" class="size-9" />
    </span>
    <p v-if="lead" class="mt-6 text-sm font-medium text-muted">{{ lead }}</p>
    <p
      class="text-2xl font-semibold tracking-tight text-balance text-highlighted"
      :class="lead ? 'mt-1' : 'mt-6'"
    >
      {{ title }}
    </p>
    <p class="mt-2 max-w-80 text-balance text-muted">{{ help }}</p>
    <div v-if="$slots.default" class="mt-8 flex flex-col items-center gap-2">
      <slot />
    </div>
  </div>
</template>
