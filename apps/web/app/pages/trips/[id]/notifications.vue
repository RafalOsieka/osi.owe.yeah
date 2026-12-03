<script setup lang="ts">
import type { BrowserSubscription } from '~/sync/db';

// "Notifications", opened from the Trip tab (#41): the toggle for this Trip on this device,
// in one card headed by the Trip's name, "On this device" and a status chip, beside a bell
// tile in the status's tone (struck through while not on). While off, the explanation comes
// before the browser's prompt (back is the way out, so no "Not now"), or the steps to unblock
// while the browser blocks them; while on, it says so and turns them off.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });

const { trip, notifications, turnOnNotifications, turnOffNotifications } = useOpenTrip();
const { t } = useI18n();
const back = useBack();

const parent = computed(() => `/trips/${trip.value.id}/settings`);
const { support } = usePushNotifications();

// The status chip under the Trip's name, as the Trip tab's row says it. Turned on, then
// blocked by the browser, counts as not on: nothing arrives, so the page shows the steps to
// unblock and "Check again", which takes the browser's subscription anew.
const on = computed(() => notifications.value.subscription !== null && support.value !== 'denied');
const state = computed(() => {
  if (on.value) {
    const tile = 'bg-primary/12 text-primary';
    return {
      label: t('notifications.on'),
      color: 'success',
      icon: 'i-lucide-bell-ring',
      tile,
    } as const;
  }
  return support.value === 'denied'
    ? ({
        label: t('notifications.blockedShort'),
        color: 'warning',
        icon: 'i-lucide-bell-off',
        tile: 'bg-attention text-warning',
      } as const)
    : ({
        label: t('notifications.off'),
        color: 'neutral',
        icon: 'i-lucide-bell-off',
        tile: 'bg-elevated text-muted',
      } as const);
});

async function turnOn(subscription: BrowserSubscription): Promise<void> {
  await turnOnNotifications(subscription);
  await back(parent.value);
}

useHead({ title: () => t('notifications.title') });
</script>

<template>
  <NuxtLayout name="form" :title="$t('notifications.title')" :parent="parent">
    <div class="card p-4">
      <div class="-mx-4 mb-4 flex items-center gap-3 border-b border-default px-4 pb-4">
        <span
          class="grid size-11 shrink-0 place-items-center rounded-xl"
          :class="state.tile"
          aria-hidden="true"
        >
          <UIcon :name="state.icon" class="size-5" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="font-semibold text-highlighted wrap-anywhere">{{ trip.name }}</p>
          <p class="text-sm text-muted">{{ $t('notifications.onThisDevice') }}</p>
        </div>
        <UBadge
          :label="state.label"
          :color="state.color"
          variant="subtle"
          size="lg"
          class="shrink-0 rounded-full"
          :class="{ 'ring-default': state.color === 'neutral' }"
        />
      </div>
      <div v-if="on" class="space-y-4">
        <p class="text-sm text-toned">{{ $t('notifications.isOn', { name: trip.name }) }}</p>
        <UButton
          block
          size="xl"
          variant="outline"
          color="neutral"
          icon="i-lucide-bell-off"
          :label="$t('notifications.turnOff')"
          @click="turnOffNotifications"
        />
      </div>
      <NotificationsOffer v-else @subscribed="turnOn" />
    </div>
  </NuxtLayout>
</template>
