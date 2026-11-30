<script setup lang="ts">
import { NOTIFICATIONS_OFF } from '~/sync/db';

// Opens a Trip for its tabs and Expense pages from the device, or from the server when the
// device doesn't have it yet, and offers them the device's handle for the Trip (changes sync
// by themselves). Only Accounts in the Trip get it (ADR 0007): for anyone else its address,
// an old Trip link's too, says they're not in it, with the way to My Trips. A Trip this tab
// sees read-only through an Invitation, and the device doesn't have, opens read-only instead
// (`ReadOnlyTrip`), until signing in joins through the Invitation.
const route = useRoute();
const { t } = useI18n();
const device = useDevice();

const tripId = String(route.params.id);
const handle = device.trip(tripId);
const known = await device.read(tripId);
const readOnly = ref(known ? null : readOnlyViewOf(tripId));
const fetched = ref(known || readOnly.value ? null : await device.fetchTrip(tripId));
if (known) void handle.open();

// Joined through the Invitation of the read-only view: the Trip comes to the device.
async function joined(): Promise<void> {
  endReadOnlyView();
  fetched.value = await device.fetchTrip(tripId);
  readOnly.value = null;
}

const view = useLiveQuery(() => device.read(tripId));
const trip = computed(() => view.value?.trip);
// Nothing to show: the Trip isn't on the device and the server says the Account isn't in it,
// or couldn't be asked (e.g. no signal); or it is, but there is nothing in it to show yet.
const onDevice = computed(() => known !== undefined || fetched.value === 'fetched');
const notInTrip = computed(() => fetched.value === 'notInTrip');
const nothingToShow = computed(() => !onDevice.value || view.value?.trip === null);
// A Trip that leaves the device while open, as the Account is no longer in it, returns to My
// Trips, where a Notice says so.
watch(view, (now, before) => {
  if (before && !now) void navigateTo('/', { replace: true });
});

provideOpenTrip({
  ...handle,
  // Only read by the pages under it, which render once there is a Trip to show.
  trip: computed(() => trip.value!),
  you: computed(() => view.value?.you ?? null),
  lastCurrency: computed(() => view.value?.lastCurrency ?? null),
  unsynced: computed(() => view.value?.unsynced ?? 0),
  everyone: computed(() => [
    ...(trip.value?.participants ?? []),
    ...(trip.value?.removedParticipants ?? []),
  ]),
  notices: computed(() => view.value?.notices ?? []),
  notifications: computed(() => view.value?.notifications ?? NOTIFICATIONS_OFF),
  readOnly: computed(() => null),
  // My Trips first, so nothing on screen still reads the Trip as it goes.
  async forget() {
    await navigateTo('/', { replace: true });
    await handle.forget();
  },
});

useHead({ title: () => trip.value?.name ?? (notInTrip.value ? t('trip.notInTrip') : '') });
</script>

<template>
  <!-- Passes the app column on, so a layout in here fills the screen's height like elsewhere. -->
  <div class="flex flex-1 flex-col">
    <ReadOnlyTrip v-if="readOnly" :view="readOnly" @joined="joined" />
    <NuxtPage v-else-if="trip" />
    <NuxtLayout v-else-if="nothingToShow" name="default">
      <UEmpty
        v-if="notInTrip"
        icon="i-lucide-users-round"
        :title="$t('trip.notInTrip')"
        :description="$t('trip.notInTripHelp')"
        :actions="[{ label: $t('myTrips.title'), to: '/', color: 'neutral', variant: 'outline' }]"
      />
      <UEmpty v-else icon="i-lucide-cloud-off" :title="$t('trip.loadFailed')" />
    </NuxtLayout>
  </div>
</template>
