<script setup lang="ts">
// What a signed-out device shows in place of every page but the privacy notice and the terms
// (#317 A-01 to A-03), under the address that was opened, so signing in lands there. My Trips'
// welcome with a button per provider the server offers in place of New Trip; offline, they are
// disabled under a note saying why. A sign-in the server refused says why in the welcome's
// place, with a way to sign in with another account, or with the provider the email already
// signs in with. One the rate limiter stopped keeps the welcome, under a note.
const { refusal, providers, dismissRefusal } = useSignIn();
const refused = computed(() => (refusal.value?.refused === 'rateLimited' ? null : refusal.value));

const online = ref(navigator.onLine);
const goneOnline = () => (online.value = true);
const goneOffline = () => (online.value = false);
onMounted(() => {
  window.addEventListener('online', goneOnline);
  window.addEventListener('offline', goneOffline);
});
onBeforeUnmount(() => {
  window.removeEventListener('online', goneOnline);
  window.removeEventListener('offline', goneOffline);
});
</script>

<template>
  <NuxtLayout name="default">
    <div class="flex flex-1 flex-col items-center justify-center px-2 py-8 text-center">
      <template v-if="refused">
        <span
          class="grid size-14 place-items-center rounded-2xl bg-[color-mix(in_oklab,var(--ui-warning)_14%,var(--ui-bg))] text-warning"
          aria-hidden="true"
        >
          <UIcon name="i-lucide-shield-alert" class="size-7" />
        </span>
        <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted">
          {{ $t(`signIn.${refused.refused}.title`) }}
        </h1>
        <i18n-t
          v-if="refused.refused === 'notAllowed' || refused.refused === 'emailTaken'"
          :keypath="`signIn.${refused.refused}.body`"
          tag="p"
          scope="global"
          class="mt-2 text-balance text-muted"
        >
          <template #email>
            <span class="font-medium wrap-break-word text-highlighted">{{ refused.email }}</span>
          </template>
          <template v-if="refused.refused === 'emailTaken'" #provider>
            {{ PROVIDER_NAMES[refused.provider] }}
          </template>
        </i18n-t>
        <p v-else class="mt-2 text-balance text-muted">
          {{ $t(`signIn.${refused.refused}.body`) }}
        </p>
      </template>
      <template v-else>
        <span
          class="grid size-20 place-items-center rounded-3xl bg-primary/10 text-primary"
          aria-hidden="true"
        >
          <UIcon name="i-lucide-luggage" class="size-9" />
        </span>
        <h1 class="mt-6 text-2xl font-semibold tracking-tight text-balance text-highlighted">
          {{ $t('myTrips.welcome') }}
        </h1>
        <p class="mt-2 max-w-80 text-balance text-muted">{{ $t('signIn.help') }}</p>
      </template>

      <div class="mt-8 w-full max-w-80">
        <AttentionNote v-if="!online" icon="i-lucide-wifi-off" class="mb-3 text-start">
          {{ $t('signIn.offline') }}
        </AttentionNote>
        <AttentionNote
          v-else-if="refusal?.refused === 'rateLimited'"
          icon="i-lucide-hourglass"
          class="mb-3 text-start"
        >
          {{ $t('signIn.rateLimited') }}
        </AttentionNote>
        <ProviderButton
          v-if="refused?.refused === 'emailTaken' && providers.includes(refused.provider)"
          :provider="refused.provider"
          :disabled="!online"
        />
        <UButton
          v-else-if="refused"
          size="xl"
          block
          :label="$t('signIn.anotherAccount')"
          class="justify-center"
          @click="dismissRefusal"
        />
        <div v-else class="space-y-2.5">
          <ProviderButton
            v-for="provider in providers"
            :key="provider"
            :provider
            :disabled="!online"
          />
        </div>
      </div>

      <i18n-t
        v-if="refused?.refused === 'notAllowed'"
        keypath="signIn.notAllowed.contact"
        tag="p"
        scope="global"
        class="mt-5 text-sm text-balance text-muted"
      >
        <template #email>
          <a
            :href="`mailto:${OPERATOR.email}`"
            class="font-medium whitespace-nowrap text-primary underline-offset-2 hover:underline"
          >
            {{ OPERATOR.email }}
          </a>
        </template>
        <template #privacy>
          <NuxtLink to="/privacy" class="underline underline-offset-2">
            {{ $t('signIn.notAllowed.privacy') }}
          </NuxtLink>
        </template>
      </i18n-t>
      <p v-else-if="!refused" class="mt-4 max-w-72 text-sm text-balance text-muted">
        {{ $t('signIn.noPassword') }}
      </p>
    </div>
    <LegalLinks class="mt-auto pt-6" />
  </NuxtLayout>
</template>
