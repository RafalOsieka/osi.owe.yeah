<script setup lang="ts">
import type { ReadOnlyAccess } from '~/composables/useOpenTrip';

// On top of every tab of a Trip seen read-only through an Invitation (#317 A-05, A-09): who
// you are seen as, and, when the Invitation names an email, the email that joins with Join,
// which opens a sheet with a button per provider. Signing in returns to the page shown now,
// where the view joins through the Invitation. Signed in with another email, it says so instead
// of Join; an Invitation without an email says to ask an Admin to add one. Offline, the
// buttons are disabled under a note saying why; a sign-in the rate limiter stopped opens the
// sheet again under a note saying so.
const { access } = defineProps<{ access: ReadOnlyAccess }>();
const { trip, you } = useOpenTrip();
const { providers, refusal, account } = useSignIn();
const online = useOnline();

const joining = ref(false);
useCloseOnBack(joining);
const rateLimited = computed(() => refusal.value?.refused === 'rateLimited');
watch(rateLimited, (limited) => limited && (joining.value = true), { immediate: true });
</script>

<template>
  <section
    class="card flex items-center gap-3 py-3 ps-3.5 pe-3"
    :aria-label="$t('readOnly.as', { name: you?.name ?? '' })"
  >
    <span
      class="grid size-9 shrink-0 place-items-center rounded-full bg-elevated text-muted"
      aria-hidden="true"
    >
      <UIcon name="i-lucide-eye" class="size-5" />
    </span>
    <p class="min-w-0 flex-1 text-sm leading-snug">
      <span class="block font-medium text-highlighted">
        {{ $t('readOnly.as', { name: you?.name ?? '' }) }}
      </span>
      <span class="block text-muted wrap-break-word">
        <template v-if="access.otherEmail">
          {{
            account
              ? $t('invitation.otherEmail', { email: account.email })
              : $t('invitation.otherEmailUnknown')
          }}
        </template>
        <template v-else-if="access.email">
          {{ $t('readOnly.signInToEdit', { email: access.email }) }}
        </template>
        <template v-else>{{ $t('invitation.withoutEmail') }}</template>
      </span>
    </p>
    <UButton
      v-if="access.email && !access.otherEmail"
      variant="soft"
      :label="$t('readOnly.join')"
      class="shrink-0"
      @click="joining = true"
    />
  </section>

  <UDrawer
    v-if="access.email && !access.otherEmail"
    v-model:open="joining"
    :title="$t('readOnly.joinTitle', { trip: trip.name, name: you?.name ?? '' })"
    :ui="{ footer: 'pb-2' }"
  >
    <template #description>
      <i18n-t keypath="readOnly.joinHelp" tag="span" scope="global">
        <template #email>
          <span class="font-medium wrap-break-word text-highlighted">{{ access.email }}</span>
        </template>
        <template #name>{{ you?.name }}</template>
      </i18n-t>
    </template>
    <template #body>
      <AttentionNote v-if="!online" icon="i-lucide-wifi-off" class="mb-3">
        {{ $t('signIn.offline') }}
      </AttentionNote>
      <AttentionNote v-else-if="rateLimited" icon="i-lucide-hourglass" class="mb-3">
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
    </template>
    <template #footer>
      <UButton
        color="neutral"
        variant="ghost"
        size="xl"
        block
        :label="$t('readOnly.notNow')"
        @click="joining = false"
      />
    </template>
  </UDrawer>
</template>
