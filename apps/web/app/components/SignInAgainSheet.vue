<script setup lang="ts">
// Signing in again after the session expired (#317 B-15): a sheet with a button per provider,
// each returning to the page shown now, where the device's waiting changes send by themselves.
// It names the account to use by the email of the Account whose data the device holds. Offline,
// the buttons are disabled under a note saying why, as on the sign-in screen; a sign-in the rate
// limiter stopped opens the sheet again under a note saying so.
const { waiting, sheetOpen } = useExpiredSession();
const device = useDevice();
const account = useLiveQuery(() => device.readAccount());
const { providers, refusal } = useSignIn();
const online = useOnline();
const rateLimited = computed(() => refusal.value?.refused === 'rateLimited');
watch(rateLimited, (limited) => limited && (sheetOpen.value = true), { immediate: true });
</script>

<template>
  <UDrawer
    v-model:open="sheetOpen"
    :title="$t('expired.sheetTitle')"
    :description="
      account
        ? $t('expired.sheetBodyAs', { email: account.email, count: waiting }, waiting)
        : $t('expired.sheetBody', waiting)
    "
    :ui="{ footer: 'pb-2' }"
  >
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
        :label="$t('expired.notNow')"
        @click="sheetOpen = false"
      />
    </template>
  </UDrawer>
</template>
