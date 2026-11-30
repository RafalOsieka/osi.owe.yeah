<script setup lang="ts">
// Your Account (#317 B-12), opened from the avatar in My Trips' header: the Account whose data
// this phone holds, as the device keeps it, so offline too, with the provider it signs in with;
// then Appearance, the color mode; then Sign out on its own card, while signed in. Signing out
// is a sheet (`SignOutSheet`).
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });

const { t } = useI18n();
const device = useDevice();
const account = useLiveQuery(() => device.readAccount());
const { status } = useSignIn();
const colorMode = useColorMode();

useHead({ title: () => t('account.title') });

const modes = [
  { mode: 'system', icon: 'i-lucide-monitor' },
  { mode: 'light', icon: 'i-lucide-sun' },
  { mode: 'dark', icon: 'i-lucide-moon' },
] as const;

const signingOut = ref(false);
useCloseOnBack(signingOut);

const row =
  'flex w-full min-h-12 cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-elevated/60 active:bg-elevated';
</script>

<template>
  <NuxtLayout name="form" :title="$t('account.title')" parent="/">
    <div v-if="account" class="flex flex-col items-center pt-2 pb-7 text-center">
      <span
        class="grid size-20 place-items-center rounded-full bg-primary/12 text-3xl font-semibold text-primary"
        aria-hidden="true"
      >
        {{ initialOf(account.name) }}
      </span>
      <p class="mt-3 text-2xl font-semibold tracking-tight wrap-anywhere text-highlighted">
        {{ account.name }}
      </p>
      <p class="mt-0.5 wrap-anywhere text-muted">{{ account.email }}</p>
      <p class="mt-2 text-sm text-balance text-muted">
        {{ $t('account.signedInWith', { provider: PROVIDER_NAMES[account.provider] }) }}
      </p>
    </div>

    <section aria-labelledby="appearance-heading">
      <h2 id="appearance-heading" class="section-heading">{{ $t('account.appearance') }}</h2>
      <div class="card divide-y divide-default overflow-hidden">
        <button
          v-for="{ mode, icon } in modes"
          :key="mode"
          type="button"
          :class="row"
          :aria-pressed="colorMode.preference === mode"
          @click="colorMode.preference = mode"
        >
          <UIcon :name="icon" class="size-5 shrink-0 text-muted" />
          <span class="flex-1 text-highlighted">{{ $t(`colorMode.${mode}`) }}</span>
          <UIcon
            v-if="colorMode.preference === mode"
            name="i-lucide-check"
            class="size-5 shrink-0 text-primary"
          />
        </button>
      </div>
    </section>

    <template v-if="status === 'signedIn'">
      <div class="card mt-7 overflow-hidden">
        <button type="button" :class="row" @click="signingOut = true">
          <UIcon name="i-lucide-log-out" class="size-5 shrink-0 text-muted" />
          <span class="flex-1 text-highlighted">{{ $t('account.signOut.action') }}</span>
        </button>
      </div>
      <p class="mt-2 px-4 text-sm text-muted">{{ $t('account.signOut.help') }}</p>
      <SignOutSheet v-model:open="signingOut" />
    </template>

    <LegalLinks class="mt-10" />
  </NuxtLayout>
</template>
