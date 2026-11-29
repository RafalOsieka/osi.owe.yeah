<script setup lang="ts">
// The strip under the header of My Trips and of every Trip while the session is expired
// (#317 B-13, B-14): sync waits, and how many changes do, with Sign in again.
const { expired, waiting, sheetOpen } = useExpiredSession();
</script>

<template>
  <div
    v-if="expired"
    class="flex items-center gap-2.5 border-t border-warning/25 bg-[color-mix(in_oklab,var(--ui-warning)_10%,var(--ui-bg))] py-1.5 ps-4 pe-2"
  >
    <UIcon name="i-lucide-cloud-alert" class="size-4 shrink-0 text-warning" />
    <p class="min-w-0 flex-1 truncate text-sm text-highlighted">
      {{ $t('expired.strip', waiting) }}
    </p>
    <UButton
      size="sm"
      variant="soft"
      :label="$t('expired.signInAgain')"
      @click="sheetOpen = true"
    />
  </div>
</template>
