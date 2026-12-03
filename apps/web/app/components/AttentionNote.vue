<script setup lang="ts">
// The one look for "needs attention" (amber): a Conflict, units not assigned yet, a change that
// would be lost, a pending Line item. A soft amber fill (opaque, so it reads the same on a
// card and on the canvas) with a hairline amber edge, the icon on
// the first line, the message in the text colour, and an optional `#action` (Choose a change,
// on an Expense in Conflict) under both, across the note's full inner width.
const { icon = 'i-lucide-circle-alert' } = defineProps<{ icon?: string }>();
</script>

<template>
  <div
    role="note"
    class="rounded-lg bg-attention px-3.5 py-3 text-sm text-highlighted ring-1 ring-warning/25 ring-inset"
  >
    <div class="flex gap-2.5">
      <UIcon :name="icon" class="mt-0.5 size-4 shrink-0 text-warning" />
      <div class="min-w-0 flex-1">
        <slot />
      </div>
    </div>
    <div v-if="$slots.action" class="mt-2.5">
      <slot name="action" />
    </div>
  </div>
</template>
