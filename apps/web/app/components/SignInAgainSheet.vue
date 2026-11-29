<script setup lang="ts">
// Signing in again after the session expired (#317 B-15): a sheet with a button per provider,
// each returning to the page shown now, where the device's waiting changes send by themselves.
// It names the account to use without its email until the device keeps its Account. Offline,
// the buttons are disabled under a note saying why, as on the sign-in screen.
const { waiting, sheetOpen } = useExpiredSession();
const { providers } = useSignIn();
const online = useOnline();
</script>

<template>
  <UDrawer
    v-model:open="sheetOpen"
    :title="$t('expired.sheetTitle')"
    :description="$t('expired.sheetBody', waiting)"
    :ui="{ footer: 'pb-2' }"
  >
    <template #body>
      <AttentionNote v-if="!online" icon="i-lucide-wifi-off" class="mb-3">
        {{ $t('signIn.offline') }}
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
