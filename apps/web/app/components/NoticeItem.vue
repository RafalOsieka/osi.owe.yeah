<script setup lang="ts">
// One Notice, inside a Trip or on My Trips (`TripNotices`, `MyTripsNotices`): a raised card with
// a quiet info icon centred on its first line, as nothing is wrong, something only changed. The
// message is the default slot, its first sentence (what happened) in the title style; ✕, level with that line, dismisses
// it.
defineEmits<{ dismiss: [] }>();
</script>

<template>
  <li class="card flex items-start gap-3 py-3 ps-4 pe-2">
    <UIcon name="i-lucide-info" class="size-5 shrink-0 text-muted" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <slot />
    </div>
    <UButton
      icon="i-lucide-x"
      color="neutral"
      variant="ghost"
      class="-mt-3 shrink-0 text-dimmed"
      :aria-label="$t('form.close')"
      @click="$emit('dismiss')"
    />
  </li>
</template>
