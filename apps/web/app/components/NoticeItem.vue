<script setup lang="ts">
// One Notice, inside a Trip or on My Trips (`TripNotices`, `MyTripsNotices`): an outlined note on
// the canvas, so it doesn't read as one of the cards: nothing is wrong, something only changed.
// The message is the default slot; ✕ dismisses it.
defineEmits<{ dismiss: [] }>();
</script>

<template>
  <li class="flex items-start gap-3 rounded-xl py-3 ps-4 pe-2 ring-1 ring-accented ring-inset">
    <UIcon name="i-lucide-info" class="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
    <div class="min-w-0 flex-1 pt-px">
      <slot />
    </div>
    <UButton
      icon="i-lucide-x"
      color="neutral"
      variant="ghost"
      class="-my-1 text-dimmed"
      :aria-label="$t('form.close')"
      @click="$emit('dismiss')"
    />
  </li>
</template>
