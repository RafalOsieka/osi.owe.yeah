<script setup lang="ts">
// What a signed-out device shows in place of every page but the privacy notice and the terms
// (#317 A-01 to A-03), under the address that was opened, so signing in lands there. My Trips'
// welcome with Continue with Google in place of New Trip; offline, the button is disabled
// under a note saying why. A sign-in the server refused says why in the welcome's place, with
// a way to sign in with another account.
const { refusal, startHref, keepFragment } = useSignIn();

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
      <template v-if="refusal">
        <span
          class="grid size-14 place-items-center rounded-2xl bg-[color-mix(in_oklab,var(--ui-warning)_14%,var(--ui-bg))] text-warning"
          aria-hidden="true"
        >
          <UIcon name="i-lucide-shield-alert" class="size-7" />
        </span>
        <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted">
          {{ $t(`signIn.${refusal.refused}.title`) }}
        </h1>
        <i18n-t
          v-if="refusal.refused === 'notAllowed'"
          keypath="signIn.notAllowed.body"
          tag="p"
          scope="global"
          class="mt-2 text-balance text-muted"
        >
          <template #email>
            <span class="font-medium wrap-break-word text-highlighted">{{ refusal.email }}</span>
          </template>
        </i18n-t>
        <p v-else class="mt-2 text-balance text-muted">{{ $t('signIn.noVerifiedEmail.body') }}</p>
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
        <UButton
          v-if="refusal"
          :href="online ? startHref('google') : undefined"
          external
          :disabled="!online"
          size="xl"
          block
          :label="$t('signIn.anotherAccount')"
          class="justify-center"
          @click="keepFragment"
        />
        <UButton
          v-else
          :href="online ? startHref('google') : undefined"
          external
          :disabled="!online"
          color="neutral"
          variant="outline"
          size="xl"
          block
          class="h-13 justify-center bg-default font-semibold"
          @click="keepFragment"
        >
          <template #leading>
            <!-- Google's "G", in its own colours. -->
            <svg viewBox="0 0 24 24" class="size-5" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z"
              />
            </svg>
          </template>
          {{ $t('signIn.continueWithGoogle') }}
        </UButton>
      </div>

      <i18n-t
        v-if="refusal?.refused === 'notAllowed'"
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
      <p v-else-if="!refusal" class="mt-4 max-w-72 text-sm text-balance text-muted">
        {{ $t('signIn.noPassword') }}
      </p>
    </div>
    <LegalLinks class="mt-auto pt-6" />
  </NuxtLayout>
</template>
