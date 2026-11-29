<script setup lang="ts">
// PROTOTYPE, throw away. Variant B: an expired session as a strip under the header, on My
// Trips and in every Trip, out of the content's way.
const { state } = useAccountPrototype();
</script>

<template>
  <div
    class="flex items-center gap-2.5 border-t border-warning/25 bg-[color-mix(in_oklab,var(--ui-warning)_10%,var(--ui-bg))] py-1.5 ps-4 pe-2"
  >
    <UIcon name="i-lucide-cloud-alert" class="size-4 shrink-0 text-warning" />
    <p class="min-w-0 flex-1 truncate text-sm text-highlighted">
      Not syncing<template v-if="state.unsent > 0"> · {{ state.unsent }} changes wait</template>
    </p>
    <UButton size="sm" variant="soft" label="Sign in again" @click="state.signInSheet = true" />
  </div>
</template>
