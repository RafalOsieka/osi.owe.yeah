<script setup lang="ts">
// Leaving the open Trip, from your own page: asked first (with how many changes it sends
// first), then the Trip's changes are sent, then any held ones are listed with Resolve or
// Discard and leave (`useHeldChanges`). The Trip then leaves the phone, and the open Trip
// returns to My Trips. `blocked` says why you can't leave (the Owner hands over first), and the
// sheet ends with Done. Online only.
const { name, blocked } = defineProps<{
  /** Your name in the Trip. */
  name: string;
  blocked: string | null;
}>();
const open = defineModel<boolean>('open', { required: true });

const { trip, unsynced, leave } = useOpenTrip();
const { t } = useI18n();
const toast = useToast();
const online = useOnline();

const { phase, held, confirm, resolve } = useHeldChanges({
  open,
  trips: () => [trip.value],
  failed: 'people.role.failed',
  async letGo(discardHeld) {
    const tripName = trip.value.name;
    if ((await leave({ discardHeld })) === 'held') {
      return 'held';
    }
    toast.add({ title: t('people.leave.done', { trip: tripName }), icon: 'i-lucide-check' });
    return 'done';
  },
});
</script>

<template>
  <UDrawer
    v-model:open="open"
    :dismissible="phase !== 'sending'"
    :title="
      phase === 'held'
        ? $t('heldChanges.title', held.length)
        : $t('people.leave.title', { trip: trip.name })
    "
    :description="
      phase === 'held'
        ? $t('people.leave.heldHelp')
        : (blocked ?? $t('people.leave.help', { name }))
    "
  >
    <template v-if="!blocked" #body>
      <div
        v-if="phase === 'sending'"
        class="flex items-center gap-3 rounded-lg bg-elevated px-4 py-3.5"
      >
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-primary" />
        <span class="text-highlighted">{{ $t('people.leave.sending') }}</span>
      </div>
      <HeldChangesList v-else-if="phase === 'held'" :held="held" />
      <p v-else-if="unsynced > 0" class="text-sm text-muted">
        {{ $t('people.leave.sendsFirst', unsynced) }}
      </p>
    </template>
    <template #footer>
      <UButton
        v-if="blocked"
        variant="soft"
        color="neutral"
        block
        size="xl"
        :label="$t('form.done')"
        @click="open = false"
      />
      <template v-else-if="phase === 'held'">
        <UButton block size="xl" :label="$t('heldChanges.resolve')" @click="resolve" />
        <UButton
          color="error"
          variant="soft"
          block
          size="xl"
          :label="$t('people.leave.discardAndLeave')"
          :disabled="!online"
          @click="confirm(true)"
        />
      </template>
      <template v-else>
        <UButton
          color="error"
          block
          size="xl"
          icon="i-lucide-log-out"
          :label="$t('people.leave.action')"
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
