<script setup lang="ts">
import {
  invitationResponseSchema,
  pullResponseSchema,
  revisionsResponseSchema,
} from '@osi/owe-yeah-domain';
import type { Participant } from '@osi/owe-yeah-domain';
import { NOTIFICATIONS_OFF } from '~/sync/db';
import type { Notice } from '~/sync/db';
import { localTrip } from '~/sync/local-trip';
import type { LocalTrip } from '~/sync/local-trip';
import type { InvitationAnswer } from '~/utils/invitation-api';
import type { ReadOnlyOffer } from '~/utils/read-only-view';

// A Trip seen read-only through an Invitation (#311, #317 A-05 to A-09), in place of the
// device's under `pages/trips/[id].vue`: the Trip's own pages, offered the Trip as the server
// shows it to whoever holds the Invitation's token, with its Participant as you. Online only:
// each open, and pull-to-refresh, asks the server again, and nothing goes into the device
// store; offline, it says seeing the Trip needs a connection (S-09). Only the pages that change
// nothing show (`readOnly` in their page meta); any other address of the Trip opens its
// Expenses. Signed in, it joins through the Invitation first (`joined`), as its email's Account
// does; another email keeps the view and says so. A sign-in the server refused shows why, with
// the way back to the view first, and signing in with another account opens the Join sheet
// again. An Invitation that no longer works shows its neutral screen; any other failure, such
// as the rate limiter, offers to try again, or keeps the Trip shown when it was a refresh.
const { view } = defineProps<{ view: ReadOnlyView }>();
const emit = defineEmits<{ joined: [] }>();
const route = useRoute();
const { status, refusal, dismissRefusal } = useSignIn();
const online = useOnline();
const refused = computed(() => (refusal.value?.refused === 'rateLimited' ? null : refusal.value));
const joining = useReadOnlyJoin();

/** What the view shows, once online. */
type Shown =
  | { is: 'loading' | 'dead' | 'failed' }
  | { is: 'trip'; trip: LocalTrip; you: Participant; email: string | null };

const shown = ref<Shown>({ is: 'loading' });
// Signed in with an email the Invitation isn't for, as joining found.
const otherEmail = ref(false);
const invitationPath = `/api/invitations/${view.invitationId}`;

// Each load that started, so an answer to an older one is dropped.
let loads = 0;

async function load(): Promise<void> {
  const current = ++loads;
  const show = (next: Shown) => {
    if (current === loads) {
      shown.value = next;
    }
  };
  const showFailure = (answer: InvitationAnswer) => {
    const dead = invitationFailure(answer) === 'dead';
    // A refresh that didn't get through keeps the Trip as it was.
    if (dead || shown.value.is !== 'trip') {
      show({ is: dead ? 'dead' : 'failed' });
    }
  };
  // Offline, the page says a connection is needed, and loads once back.
  if (!online.value || status.value === 'checking') {
    return;
  }

  if (status.value === 'signedIn' && !otherEmail.value) {
    const joining = await askInvitation(`${invitationPath}/join`, view.token, 'POST');
    if (joining?.ok) {
      if (current === loads) {
        emit('joined');
      }
      return;
    }
    if (joining?.status === 403) {
      otherEmail.value = true;
    }
    // A session the server no longer has sees the Trip as anyone signed out does.
    else if (joining?.status !== 401) {
      return showFailure(joining);
    }
  }

  const [invitation, pulled] = await Promise.all([
    askInvitation(invitationPath, view.token),
    askInvitation(`${invitationPath}/trip`, view.token),
  ]);
  if (!invitation?.ok) {
    return showFailure(invitation);
  }
  if (!pulled?.ok) {
    return showFailure(pulled);
  }
  const { email } = invitationResponseSchema.parse(invitation._data);
  const pull = pullResponseSchema.parse(pulled._data);
  const trip = localTrip(pull.trip, [], pull.rates, pull.you);
  const you = trip?.participants.find(({ id }) => id === pull.you);
  if (!trip || !you) {
    return show({ is: 'failed' });
  }
  show({ is: 'trip', trip, you, email });
}

watch([online, status], load, { immediate: true });

const loaded = computed(() => (shown.value.is === 'trip' ? shown.value : null));
const refuse = () => Promise.reject(new Error('The Trip is seen read-only'));

provideOpenTrip({
  // Only read by the pages, which render once the Trip is loaded.
  trip: computed(() => loaded.value!.trip),
  you: computed(() => loaded.value?.you ?? null),
  everyone: computed(() => [
    ...(loaded.value?.trip.participants ?? []),
    ...(loaded.value?.trip.removedParticipants ?? []),
  ]),
  lastCurrency: computed(() => null),
  unsynced: computed(() => 0),
  notices: computed((): Array<Notice> => []),
  notifications: computed(() => NOTIFICATIONS_OFF),
  readOnly: computed(() => ({
    email: loaded.value?.email ?? null,
    otherEmail: otherEmail.value,
    invitation: { path: `/invitations/${view.invitationId}`, hash: `#${view.token}` },
  })),
  lastFailure: computed(() => null),
  sync: load,
  resync: load,
  async open() {},
  async revisions(expenseId) {
    const path = `${invitationPath}/expenses/${expenseId}/revisions`;
    const answer = await askInvitation(path, view.token);
    if (!answer?.ok) {
      throw new Error(`The Revisions weren't loaded: ${answer?.status ?? 'offline'}`);
    }
    return revisionsResponseSchema.parse(answer._data).revisions;
  },
  turnOnNotifications: refuse,
  turnOffNotifications: refuse,
  addParticipant: refuse,
  removeParticipant: refuse,
  saveTripDetails: refuse,
  dismissNotice: refuse,
  saveExpense: refuse,
  deleteExpense: refuse,
  keepMine: refuse,
  discardChanges: refuse,
  lookupRate: refuse,
  reminderStatus: refuse,
  remind: refuse,
  leave: refuse,
});

// A page that changes something isn't shown: its address opens the Trip's Expenses instead.
const shownPage = computed(() => route.meta.readOnly === true);
watch(
  shownPage,
  (shows) => {
    if (!shows) {
      void navigateTo(`/trips/${view.tripId}`, { replace: true });
    }
  },
  { immediate: true },
);

// What the refused sign-in screen offers instead.
const readOnlyOffer = computed(
  (): ReadOnlyOffer | null =>
    loaded.value && { tripName: loaded.value.trip.name, name: loaded.value.you.name },
);
useHead({ title: () => loaded.value?.trip.name ?? '' });
</script>

<template>
  <SignInScreen
    v-if="refused"
    :read-only="readOnlyOffer"
    @continue-read-only="dismissRefusal"
    @another-account="joining = true"
  />
  <NuxtPage v-else-if="online && loaded && shownPage" />
  <NuxtLayout v-else name="default">
    <UEmpty
      v-if="!online"
      icon="i-lucide-wifi-off"
      :title="$t('readOnly.offline')"
      :description="$t('readOnly.offlineHelp')"
    />
    <UEmpty
      v-else-if="shown.is === 'dead'"
      icon="i-lucide-link-2-off"
      :title="$t('invitation.dead')"
      :description="$t('invitation.deadHelp')"
      :actions="[
        {
          label: status === 'signedIn' ? $t('myTrips.title') : $t('invitation.signIn'),
          to: '/',
          color: 'neutral',
          variant: 'outline',
          onClick: endReadOnlyView,
        },
      ]"
    />
    <UEmpty
      v-else-if="shown.is === 'failed'"
      icon="i-lucide-cloud-off"
      :title="$t('readOnly.loadFailed')"
      :actions="[
        { label: $t('form.tryAgain'), color: 'neutral', variant: 'outline', onClick: load },
      ]"
    />
    <div v-else class="flex flex-1 items-center justify-center">
      <UIcon
        name="i-lucide-loader-circle"
        class="size-6 animate-spin text-muted"
        :aria-label="$t('readOnly.loading')"
      />
    </div>
  </NuxtLayout>
</template>
