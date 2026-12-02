<script setup lang="ts">
// The sync status as a cloud, with an amber dot while something isn't synced: in the Trip header,
// its sync popover, and small on an Expense row that isn't synced yet. The cloud takes the
// colour of the text around it, so the caller sets it (`text-muted`, `text-warning`, ...).
// Decorative: the caller names the status for screen readers.
const {
  icon = 'i-lucide-cloud',
  dot = true,
  small = false,
} = defineProps<{
  icon?: string;
  /** The amber dot: something isn't synced, or sync is held up. */
  dot?: boolean;
  /** The row size (16 px) instead of the header's (20 px). */
  small?: boolean;
}>();
</script>

<template>
  <span class="relative shrink-0" aria-hidden="true">
    <UIcon :name="icon" class="block" :class="small ? 'size-4' : 'size-5'" />
    <span
      v-if="dot"
      class="absolute -end-0.5 -top-0.5 rounded-full bg-warning"
      :class="small ? 'size-1.5' : 'size-2'"
    />
  </span>
</template>
