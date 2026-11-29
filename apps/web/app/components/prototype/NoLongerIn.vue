<script setup lang="ts">
// PROTOTYPE, throw away. My Trips' own Notice: the Account is no longer in a Trip (removed,
// left on another phone, erased or blocked), so the phone deleted it and its unsent changes.
// The same outlined note as a Trip's Notices; it says what happened, never why.
const { state } = useAccountPrototype();
</script>

<template>
  <div
    v-if="state.noLongerIn"
    class="mb-4 flex items-start gap-3 rounded-xl py-3 ps-4 pe-2 ring-1 ring-accented ring-inset"
  >
    <UIcon name="i-lucide-info" class="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
    <p class="min-w-0 flex-1 pt-px text-sm text-default">
      You're no longer in Lisbon 2026. 3 changes made on this phone weren't saved.
    </p>
    <UButton
      icon="i-lucide-x"
      color="neutral"
      variant="ghost"
      class="-my-1 text-dimmed"
      aria-label="Close"
      @click="state.noLongerIn = false"
    />
  </div>
</template>
