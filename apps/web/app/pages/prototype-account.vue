<script setup lang="ts">
// PROTOTYPE, throw away. Variant B's Account page, opened from the avatar on My Trips: who is
// signed in and with what, the color mode (moved here from the "⋯" menu), and Sign out last.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });
const { state } = useAccountPrototype();
const colorMode = useColorMode();
const modes = [
  { mode: 'system', label: 'System', icon: 'i-lucide-monitor' },
  { mode: 'light', label: 'Light', icon: 'i-lucide-sun' },
  { mode: 'dark', label: 'Dark', icon: 'i-lucide-moon' },
] as const;
const row =
  'flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-elevated/60';
</script>

<template>
  <NuxtLayout name="form" title="Your Account" parent="/">
    <div class="flex flex-col items-center pt-2 pb-6 text-center">
      <span class="grid size-20 place-items-center rounded-full bg-primary/12 text-3xl font-semibold text-primary">
        {{ state.account.name[0] }}
      </span>
      <p class="mt-3 text-2xl font-semibold tracking-tight text-highlighted">{{ state.account.name }}</p>
      <p class="mt-0.5 text-muted">{{ state.account.email }}</p>
      <p class="mt-2 text-sm text-muted">
        Signed in with {{ state.account.provider === 'google' ? 'Google' : 'Microsoft' }}. Your name and
        email come from there.
      </p>
    </div>

    <PrototypeExpiredNote v-if="state.auth === 'expired'" class="mb-7" />

    <section>
      <h2 class="section-heading">Appearance</h2>
      <div class="card divide-y divide-default overflow-hidden">
        <button v-for="mode in modes" :key="mode.mode" type="button" :class="row" @click="colorMode.preference = mode.mode">
          <UIcon :name="mode.icon" class="size-5 shrink-0 text-muted" />
          <span class="flex-1 text-highlighted">{{ mode.label }}</span>
          <UIcon v-if="colorMode.preference === mode.mode" name="i-lucide-check" class="size-5 text-primary" />
        </button>
      </div>
    </section>

    <div v-if="state.auth === 'signedIn'" class="card mt-7 overflow-hidden">
      <button type="button" :class="row" @click="state.signOutSheet = true">
        <UIcon name="i-lucide-log-out" class="size-5 shrink-0 text-muted" />
        <span class="flex-1 text-highlighted">Sign out</span>
      </button>
    </div>
    <p class="mt-2 px-4 text-sm text-muted">
      Signing out sends what's left to sync, then this phone forgets your Trips.
    </p>
    <LegalLinks class="mt-8" />
  </NuxtLayout>
</template>
