<script setup lang="ts">
// Your Account (#317 B-12), opened from the avatar in My Trips' header: the Account whose data
// this phone holds, as the device keeps it, so offline too, with the provider it signs in with;
// then Appearance, the color mode, as one segmented control; then Sign out on its own card,
// while signed in, and the privacy notice and the terms. Signing out is a sheet
// (`SignOutSheet`).
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });

const { t } = useI18n();
const device = useDevice();
const account = useLiveQuery(() => device.readAccount());
const { status } = useSignIn();
const colorMode = useColorMode();

useHead({ title: () => t('account.title') });

const modes = computed(() =>
  COLOR_MODES.map(({ mode, icon }) => ({ value: mode, label: t(`colorMode.${mode}`), icon })),
);
const preference = computed({
  get: () => colorMode.preference,
  set: (mode) => (colorMode.preference = mode),
});

const signingOut = ref(false);
useCloseOnBack(signingOut);
</script>

<template>
  <NuxtLayout name="form" :title="$t('account.title')" parent="/">
    <div v-if="account" class="flex flex-col items-center pb-7 text-center">
      <AccountAvatar :name="account.name" size="lg" />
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
      <!-- On a card, as everywhere: the control's track is the canvas's own shade. -->
      <div class="card p-2">
        <SegmentedControl
          v-model="preference"
          :options="modes"
          :label="$t('account.appearance')"
          class="w-full"
        />
      </div>
    </section>

    <template v-if="status === 'signedIn'">
      <div class="card mt-7 overflow-hidden">
        <button type="button" class="card-row" @click="signingOut = true">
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
