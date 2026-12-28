<script setup lang="ts">
// Signing out (#317 S-02 to S-05): asked first, saying the phone forgets the Trips; then the
// changes on this phone are sent; then, if any are held, they are listed with their Trip, with
// Resolve or Discard and sign out. Offline, Sign out is disabled with how many changes haven't
// been sent. Once signed out, the sign-in screen shows, on My Trips' address.
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const toast = useToast();
const device = useDevice();
const { signOut } = useSignIn();
const online = useOnline();
const trips = useLiveQuery(() => device.readAll());

// How many changes were waiting as signing out began, for "Sending 3 changes…".
const sending = ref(0);
const unsynced = computed(() => (trips.value ?? []).reduce((sum, trip) => sum + trip.unsynced, 0));

const { phase, held, confirm, resolve } = useHeldChanges({
  open,
  trips: () => (trips.value ?? []).flatMap(({ trip }) => (trip ? [trip] : [])),
  failed: 'account.signOut.failed',
  async letGo(discardHeld) {
    // Held changes don't send: what is left to sign out with.
    sending.value = discardHeld ? 0 : Math.max(0, unsynced.value - held.value.length);
    if ((await signOut({ discardHeld })) === 'held') {
      return 'held';
    }
    open.value = false;
    toast.add({ title: t('account.signOut.done'), icon: 'i-lucide-log-out' });
    await navigateTo('/', { replace: true });
    return 'done';
  },
});
</script>

<template>
  <UDrawer
    v-model:open="open"
    :dismissible="phase !== 'sending'"
    :title="phase === 'held' ? $t('heldChanges.title', held.length) : $t('account.signOut.title')"
    :description="phase === 'held' ? $t('account.signOut.heldHelp') : $t('account.signOut.body')"
  >
    <!-- No body while there is nothing to add to the question, so no gap is left for one. -->
    <template v-if="!online || phase !== 'confirm' || unsynced > 0" #body>
      <AttentionNote v-if="!online" icon="i-lucide-wifi-off">
        {{ $t('account.signOut.offline', unsynced) }}
      </AttentionNote>
      <div
        v-else-if="phase === 'sending'"
        class="flex items-center gap-3 rounded-lg bg-elevated px-4 py-3.5"
      >
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-primary" />
        <span class="text-highlighted">{{ $t('account.signOut.sending', sending) }}</span>
      </div>
      <HeldChangesList v-else-if="phase === 'held'" :held="held" with-trip />
      <p v-else-if="unsynced > 0" class="text-sm text-muted">
        {{ $t('account.signOut.sendsFirst', unsynced) }}
      </p>
    </template>
    <template #footer>
      <template v-if="phase === 'held'">
        <UButton block size="xl" :label="$t('heldChanges.resolve')" @click="resolve" />
        <UButton
          color="error"
          variant="soft"
          block
          size="xl"
          :label="$t('account.signOut.discardAndSignOut')"
          :disabled="!online"
          @click="confirm(true)"
        />
      </template>
      <template v-else>
        <UButton
          block
          size="xl"
          icon="i-lucide-log-out"
          :label="$t('account.signOut.action')"
          :loading="phase === 'sending'"
          :disabled="!online"
          @click="confirm()"
        />
        <UButton
          variant="ghost"
          color="neutral"
          block
          :label="$t('form.cancel')"
          :disabled="phase === 'sending'"
          @click="open = false"
        />
      </template>
    </template>
  </UDrawer>
</template>
