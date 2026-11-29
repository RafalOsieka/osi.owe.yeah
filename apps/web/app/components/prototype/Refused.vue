<script setup lang="ts">
// PROTOTYPE, throw away. The Allowlist's refusal: nothing was stored, the email it was is
// named, signing in with another account is offered, and the contact address. Opened from an
// Invitation, it also offers to continue without an account, read-only as its Participant,
// and that comes first. Same in every variant; only its place on the screen differs.
const { align = 'center' } = defineProps<{ align?: 'center' | 'start' }>();
defineEmits<{ another: []; without: [] }>();
const { state } = useAccountPrototype();
const invitation = computed(() => state.invitation);
</script>

<template>
  <div :class="align === 'center' ? 'text-center' : 'text-start'">
    <span
      class="grid size-14 place-items-center rounded-2xl bg-[color-mix(in_oklab,var(--ui-warning)_14%,var(--ui-bg))] text-warning"
      :class="{ 'mx-auto': align === 'center' }"
      aria-hidden="true"
    >
      <UIcon name="i-lucide-shield-alert" class="size-7" />
    </span>
    <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted">
      This email can't create an Account yet
    </h1>
    <p class="mt-2 text-balance text-muted">
      Owe Yeah is open to a few people while it's being tested. You signed in as
      <span class="font-medium text-highlighted">{{ state.refused?.email }}</span>, and nothing was saved.
    </p>

    <div v-if="invitation" class="card mt-6 p-4 text-start">
      <p class="text-highlighted">
        You can still see <span class="font-semibold">{{ invitation.tripName }}</span> as
        {{ invitation.participant.name }}, read-only.
      </p>
      <UButton
        size="xl"
        block
        icon="i-lucide-eye"
        label="Continue without an account"
        class="mt-3.5 justify-center"
        @click="$emit('without')"
      />
    </div>

    <UButton
      size="xl"
      block
      :color="invitation ? 'neutral' : 'primary'"
      :variant="invitation ? 'outline' : 'solid'"
      label="Sign in with another account"
      class="mt-4 justify-center"
      @click="$emit('another')"
    />
    <p class="mt-5 text-sm text-muted">
      To be added, write to
      <a href="mailto:owe-yeah@osieka.dev" class="font-medium text-primary underline-offset-2 hover:underline">
        owe-yeah@osieka.dev</a
      >.
      <NuxtLink to="/privacy" class="underline underline-offset-2">How we use your email</NuxtLink>
    </p>
  </div>
</template>
