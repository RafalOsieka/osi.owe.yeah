<script setup lang="ts">
import type { Participant } from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';
import { NOTIFICATIONS_OFF, type BrowserSubscription } from '~/sync/db';

// Opens a Trip for its tabs and Expense pages from the device, joins it from a Trip link,
// offers them the device's handle for the Trip (changes sync by themselves), and asks "Who
// are you?" when needed: also when sync finds this device's Participant removed by someone
// else. A Claim made there is followed by the offer of notifications, once per Trip (#41).
// Holds Invite, opened from the Trip header, the Trip tab and the empty Expenses tab.
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const device = useDevice();

// The Trip link `/trips/<id>#<token>` is only needed to join (ADR 0001): its token is kept
// with the Trip on this device and the URL loses it. A device that doesn't know the Trip
// can't open it without the link.
const tripId = String(route.params.id);
const handle = device.trip(tripId);
const linkToken = route.hash.slice(1);
const known = await device.read(tripId);
// A link joins, or rejoins, the Trip, unless the device has its token already.
const joined = linkToken ? await device.joinTrip(tripId, linkToken) : null;
if (known) void handle.open();

const view = useLiveQuery(() => device.read(tripId));
const trip = computed(() => view.value?.trip);
// PROTOTYPE (Accounts map, signing in): read-only through an Invitation, or after joining
// with it, "you" is the Invitation's Participant; the read-only view needs a connection.
const prototype = useAccountPrototype();
const claim = computed(() => {
  const { state } = prototype;
  if (state.readOnly && state.invitation?.tripId === tripId) return state.invitation.participant;
  if (state.joinedAs?.tripId === tripId) return state.joinedAs.participant;
  return view.value?.claim ?? null;
});
const readOnlyOffline = computed(() => prototype.isReadOnly.value && !prototype.online.value);
// Nothing to show: the Trip isn't on the device and its link doesn't work, or couldn't be
// tried (e.g. no signal); or it is, but has never been pulled.
const onDevice = known !== undefined || joined === 'joined' || joined === 'known';
const invalidLink = !onDevice && joined !== 'unreachable';
const nothingToShow = computed(() => !onDevice || view.value?.trip === null);

const whoAreYouOpen = ref(false);
useCloseOnBack(whoAreYouOpen);
// Whether the sheet shows the offer of notifications that follows a Claim.
const offering = ref(false);
watch(whoAreYouOpen, (open) => {
  if (!open) offering.value = false;
});
const { support } = usePushNotifications();
const notifications = computed(() => view.value?.notifications ?? NOTIFICATIONS_OFF);

const inviteOpen = ref(false);
useCloseOnBack(inviteOpen);
// The Trip link to pass on, once the server has the Trip.
const tripLink = computed(() => {
  const link = view.value?.link;
  return link ? new URL(link, location.origin).href : null;
});
// Who this device was before someone else removed them, while it is asked again.
const removedClaim = ref<Participant | null>(null);

onMounted(async () => {
  if (!onDevice) return;
  if (linkToken) await router.replace({ path: route.path, query: route.query });
  // Asked the first time this device opens the Trip; after "Just looking" only on request.
  // Opened after the URL change: an open sheet cancels navigation.
  if (!known && claim.value === null && !prototype.isReadOnly.value) whoAreYouOpen.value = true;
  watch(
    () => view.value?.notices.find(({ kind }) => kind === 'claimRemoved'),
    (notice) => {
      if (notice?.kind !== 'claimRemoved') return;
      removedClaim.value = notice.participant;
      whoAreYouOpen.value = true;
      void handle.dismissNotice(notice.id);
    },
    { immediate: true },
  );
});

// Offered once where it can be turned on, and on iOS outside the installed app with the Home
// Screen hint; not where the person blocked notifications (the Trip tab says how to unblock
// them). Shown, it counts as "Not now" until turned on.
async function claimParticipant(participant: Participant): Promise<void> {
  await handle.claim(participant);
  removedClaim.value = null;
  if (
    !notifications.value.offered &&
    (support.value === 'available' || support.value === 'homeScreen')
  ) {
    offering.value = true;
    await handle.declineNotifications();
  } else {
    whoAreYouOpen.value = false;
  }
}

async function subscribedFromOffer(subscription: BrowserSubscription): Promise<void> {
  await handle.turnOnNotifications(subscription);
  whoAreYouOpen.value = false;
}

async function addMe(name: string): Promise<void> {
  const participant: Participant = { id: uuidv7(), name };
  await handle.addParticipant(participant);
  await claimParticipant(participant);
}

provideOpenTrip({
  ...handle,
  // Only read by the pages under it, which render once there is a Trip to show.
  trip: computed(() => trip.value!),
  claim,
  lastCurrency: computed(() => view.value?.lastCurrency ?? null),
  unsynced: computed(() => view.value?.unsynced ?? 0),
  everyone: computed(() => [
    ...(trip.value?.participants ?? []),
    ...(trip.value?.removedParticipants ?? []),
  ]),
  notices: computed(() => view.value?.notices ?? []),
  notifications,
  // My Trips first, so nothing on screen still reads the Trip as it goes.
  async forget() {
    await navigateTo('/', { replace: true });
    await handle.forget();
  },
  askWhoYouAre: () => (whoAreYouOpen.value = true),
  invite: () => (inviteOpen.value = true),
  link: tripLink,
});

useHead({ title: () => trip.value?.name ?? t('trip.invalidLink') });
</script>

<template>
  <!-- Passes the app column on, so a layout in here fills the screen's height like elsewhere. -->
  <div class="flex flex-1 flex-col">
    <NuxtLayout v-if="readOnlyOffline" name="default">
      <UEmpty
        icon="i-lucide-wifi-off"
        title="Seeing this Trip needs a connection"
        description="Read-only access isn't kept on this phone. Connect to the internet and it opens again."
      />
    </NuxtLayout>
    <template v-else-if="trip">
      <NuxtPage />
      <WhoAreYou
        v-model:open="whoAreYouOpen"
        :participants="trip.participants"
        :current="claim"
        :removed="removedClaim"
        :offer-for="offering ? trip.name : null"
        @claim="claimParticipant"
        @add-me="addMe"
        @subscribed="subscribedFromOffer"
      />
      <InviteSheet v-model:open="inviteOpen" :trip-name="trip.name" :link="tripLink" />
    </template>
    <NuxtLayout v-else-if="nothingToShow" name="default">
      <!-- PROTOTYPE: signed in, a Trip you aren't in (or an old Trip link) lands here. -->
      <UEmpty
        v-if="invalidLink"
        icon="i-lucide-lock"
        title="You're not in this Trip"
        description="Ask an Admin of the Trip for an Invitation."
        :actions="[{ label: 'My Trips', to: '/', color: 'neutral', variant: 'outline' }]"
      />
      <UEmpty v-else icon="i-lucide-cloud-off" :title="$t('trip.loadFailed')" />
    </NuxtLayout>
  </div>
</template>
