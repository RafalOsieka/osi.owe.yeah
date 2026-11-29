<script setup lang="ts">
// PROTOTYPE, throw away. Variant A: an expired session as an amber note on top of My Trips and
// each Trip tab. Nothing is lost: editing still queues, and the outbox sends once back.
const { state } = useAccountPrototype();
</script>

<template>
  <AttentionNote icon="i-lucide-cloud-alert">
    <p class="font-medium">Sign in again to sync</p>
    <p class="mt-0.5 text-toned">
      <template v-if="state.unsent > 0">Your {{ state.unsent }} changes stay on this phone and send once you're back. </template>
      <template v-else>You can keep adding Expenses; they send once you're back. </template>
    </p>
    <template #action>
      <UButton icon="i-lucide-log-in" label="Sign in again" @click="state.signInSheet = true" />
    </template>
  </AttentionNote>
</template>
