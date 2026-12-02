<script setup lang="ts">
import type { ReadOnlyOffer } from '~/utils/read-only-view';

// What a signed-out device shows in place of every page but the privacy notice and the terms
// (#317 A-01 to A-03), under the address that was opened, so signing in lands there. My Trips'
// welcome with a button per provider the server offers in place of New Trip; offline, they are
// disabled under a note saying why. A sign-in the server refused says why in the welcome's
// place (`PageState`, amber; neutral for an email that only signs in elsewhere), the email on a
// line of its own, with a way to sign in with another email, or with the provider the email
// already signs in with. One the rate limiter stopped keeps the welcome, under a note. A
// refused sign-in that came through an Invitation offers its Trip read-only first (#317 A-10),
// as the main action; Sign in with another email then says so (`anotherAccount`) as it
// dismisses the refusal. The privacy notice and the terms close the screen, in a band of their
// own.
const { readOnly = null } = defineProps<{ readOnly?: ReadOnlyOffer | null }>();
const emit = defineEmits<{ continueReadOnly: []; anotherAccount: [] }>();
const { refusal, providers, dismissRefusal } = useSignIn();
const refused = computed(() => (refusal.value?.refused === 'rateLimited' ? null : refusal.value));

const online = useOnline();

// The one look of a link in this screen's copy, and of the email a refusal is about.
const link = 'font-medium text-primary underline-offset-2 hover:underline';
const email = 'block font-medium wrap-break-word text-highlighted';

function anotherAccount(): void {
  dismissRefusal();
  emit('anotherAccount');
}
</script>

<template>
  <NuxtLayout name="default">
    <PageState
      v-if="refused"
      :icon="refused.refused === 'emailTaken' ? 'i-lucide-key-round' : 'i-lucide-shield-alert'"
      :tone="refused.refused === 'emailTaken' ? 'neutral' : 'warning'"
      :title="$t(`signIn.${refused.refused}.title`)"
      heading="h1"
    >
      <template #help>
        <i18n-t
          v-if="refused.refused === 'emailTaken'"
          keypath="signIn.emailTaken.body"
          tag="p"
          scope="global"
        >
          <template #email>
            <span :class="email">{{ refused.email }}</span>
          </template>
          <template #provider>{{ PROVIDER_NAMES[refused.provider] }}</template>
        </i18n-t>
        <template v-else>
          <span v-if="refused.refused === 'notAllowed'" :class="email">{{ refused.email }}</span>
          <p>{{ $t(`signIn.${refused.refused}.body`) }}</p>
        </template>
      </template>
      <div class="w-full max-w-80">
        <section v-if="readOnly" class="card mb-3 p-4 text-start">
          <i18n-t keypath="signIn.readOnly" tag="p" scope="global" class="mb-3.5 text-highlighted">
            <template #trip>
              <span class="font-semibold">{{ readOnly.tripName }}</span>
            </template>
            <template #name>{{ readOnly.name }}</template>
          </i18n-t>
          <UButton
            size="xl"
            block
            icon="i-lucide-eye"
            :label="$t('invitation.continueWithout')"
            class="justify-center"
            @click="emit('continueReadOnly')"
          />
        </section>
        <AttentionNote v-if="!online" icon="i-lucide-wifi-off" class="mb-3 text-start">
          {{ $t('signIn.offline') }}
        </AttentionNote>
        <ProviderButton
          v-if="refused.refused === 'emailTaken' && providers.includes(refused.provider)"
          :provider="refused.provider"
          :disabled="!online"
        />
        <UButton
          v-else
          size="xl"
          block
          :label="$t('signIn.anotherAccount')"
          :color="readOnly ? 'neutral' : 'primary'"
          :variant="readOnly ? 'outline' : 'solid'"
          class="justify-center"
          @click="anotherAccount"
        />
      </div>
      <template v-if="refused.refused === 'notAllowed'">
        <i18n-t
          keypath="signIn.notAllowed.contact"
          tag="p"
          scope="global"
          class="mt-3 text-sm text-balance text-muted"
        >
          <template #email>
            <a :href="`mailto:${OPERATOR.email}`" :class="['whitespace-nowrap', link]">
              {{ OPERATOR.email }}
            </a>
          </template>
        </i18n-t>
        <p class="mt-1 text-sm">
          <NuxtLink to="/privacy" :class="link">{{ $t('signIn.notAllowed.privacy') }}</NuxtLink>
        </p>
      </template>
    </PageState>
    <PageState
      v-else
      icon="i-lucide-luggage"
      :title="$t('myTrips.welcome')"
      :help="$t('signIn.help')"
      heading="h1"
    >
      <div class="w-full max-w-80">
        <AttentionNote v-if="!online" icon="i-lucide-wifi-off" class="mb-5 text-start">
          {{ $t('signIn.offline') }}
        </AttentionNote>
        <AttentionNote
          v-else-if="refusal?.refused === 'rateLimited'"
          icon="i-lucide-hourglass"
          class="mb-5 text-start"
        >
          {{ $t('signIn.rateLimited') }}
        </AttentionNote>
        <div class="space-y-2.5">
          <ProviderButton
            v-for="provider in providers"
            :key="provider"
            :provider
            :disabled="!online"
          />
        </div>
      </div>
      <p class="mt-2 max-w-72 text-sm text-balance text-muted">{{ $t('signIn.noPassword') }}</p>
    </PageState>
    <LegalLinks class="mt-auto pt-12" />
  </NuxtLayout>
</template>
