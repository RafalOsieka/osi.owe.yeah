<script setup lang="ts">
// PROTOTYPE, throw away. Variant A: on top of each tab of the read-only view, who you are
// seen as, that nothing can be changed, and Join when the Invitation has an email.
const { state } = useAccountPrototype();
const invitation = computed(() => state.invitation);
</script>

<template>
  <div v-if="invitation" class="card flex items-center gap-3 py-3 ps-3.5 pe-3">
    <span class="grid size-9 shrink-0 place-items-center rounded-full bg-elevated text-muted">
      <UIcon name="i-lucide-eye" class="size-5" />
    </span>
    <p class="min-w-0 flex-1 text-sm leading-snug">
      <span class="block font-medium text-highlighted">Read-only, as {{ invitation.participant.name }}</span>
      <span class="block text-muted">
        {{ invitation.email ? `Sign in as ${invitation.email} to add and edit` : 'This link only shows the Trip' }}
      </span>
    </p>
    <UButton v-if="invitation.email" variant="soft" label="Join" @click="state.signInSheet = true" />
  </div>
</template>
