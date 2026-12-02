<script setup lang="ts">
import type { ReadOnlyOffer } from '~/utils/read-only-view';

// What a signed-out device shows in place of every page but the privacy notice and the terms
// (#317 A-01 to A-03), under the address that was opened, so signing in lands there. My Trips'
// welcome with a button per provider the server offers in place of New Trip; offline, they are
// disabled under a note saying why. A sign-in the server refused says why in the welcome's
// place, with a way to sign in with another account, or with the provider the email already
// signs in with. One the rate limiter stopped keeps the welcome, under a note. A refused
// sign-in that came through an Invitation offers its Trip read-only first (#317 A-10), as the
// main action; Sign in with another account then says so (`anotherAccount`) as it dismisses
// the refusal.
const { readOnly = null } = defineProps<{ readOnly?: ReadOnlyOffer | null }>();
const emit = defineEmits<{ continueReadOnly: []; anotherAccount: [] }>();
const { refusal, providers, dismissRefusal } = useSignIn();
const refused = computed(() => (refusal.value?.refused === 'rateLimited' ? null : refusal.value));

const online = useOnline();

// The one look of a link in this screen's copy.
const link = 'font-medium text-primary underline-offset-2 hover:underline';

function anotherAccount(): void {
  dismissRefusal();
  emit('anotherAccount');
}
</script>

<template>
  <NuxtLayout name="default">
    <div class="flex flex-1 flex-col items-center justify-center px-2 py-8 text-center">
      <template v-if="refused">
        <span
          class="grid size-14 place-items-center rounded-2xl bg-attention text-warning"
          aria-hidden="true"
        >
          <UIcon
            :name="
              refused.refused === 'emailTaken' ? 'i-lucide-key-round' : 'i-lucide-shield-alert'
            "
            class="size-7"
          />
        </span>
        <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted">
          {{ $t(`signIn.${refused.refused}.title`) }}
        </h1>
        <i18n-t
          v-if="refused.refused === 'emailTaken'"
          keypath="signIn.emailTaken.body"
          tag="p"
          scope="global"
          class="mt-2 text-balance text-muted"
        >
          <template #email>
            <span class="font-medium wrap-break-word text-highlighted">{{ refused.email }}</span>
          </template>
          <template #provider>{{ PROVIDER_NAMES[refused.provider] }}</template>
        </i18n-t>
        <p v-else class="mt-2 text-balance text-muted">
          {{ $t(`signIn.${refused.refused}.body`) }}
        </p>
        <!-- The email that was refused, on a line of its own so it scans. -->
        <p v-if="refused.refused === 'notAllowed'" class="mt-3 text-sm wrap-break-word text-muted">
          {{ $t('signIn.notAllowed.signedInAs', { email: refused.email }) }}
        </p>
      </template>
      <template v-else>
        <span
          class="grid size-20 place-items-center rounded-3xl bg-primary/10 text-primary dark:ring-1 dark:ring-primary/25 dark:ring-inset"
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
        <section v-if="refused && readOnly" class="card mb-3 p-4 text-start">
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
        <AttentionNote
          v-else-if="refusal?.refused === 'rateLimited'"
          icon="i-lucide-hourglass"
          class="mb-5 text-start"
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
          :color="readOnly ? 'neutral' : 'primary'"
          :variant="readOnly ? 'outline' : 'solid'"
          class="justify-center"
          @click="anotherAccount"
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

      <template v-if="refused?.refused === 'notAllowed'">
        <i18n-t
          keypath="signIn.notAllowed.contact"
          tag="p"
          scope="global"
          class="mt-5 text-sm text-balance text-muted"
        >
          <template #email>
            <a :href="`mailto:${OPERATOR.email}`" :class="['whitespace-nowrap', link]">
              {{ OPERATOR.email }}
            </a>
          </template>
        </i18n-t>
        <p class="mt-3 text-sm">
          <NuxtLink to="/privacy" :class="link">{{ $t('signIn.notAllowed.privacy') }}</NuxtLink>
        </p>
      </template>
      <p v-else-if="!refused" class="mt-4 max-w-72 text-sm text-balance text-muted">
        {{ $t('signIn.noPassword') }}
      </p>
    </div>
    <LegalLinks class="mt-auto pt-6" />
  </NuxtLayout>
</template>
