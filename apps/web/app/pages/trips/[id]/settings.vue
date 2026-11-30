<script setup lang="ts">
import { PARTICIPANT_LIMIT } from '@osi/owe-yeah-domain';

// The Trip tab: everything about the Trip that is not money. The People card leads (#315 B-01):
// the first faces, how many Participants there are and how many have an Account, and for
// Admins online how many are invited; it opens the People page. Admins also get Invite on it,
// which opens the Invite page (online only: offline it is disabled, saying why; none once the
// Trip has as many Participants as it can). Then the Trip's name and Trip currency, which only
// Admins change: anyone else sees a plain row saying so (#315 B-02). Then Recently deleted;
// then what is only this device's: its notifications, installing the app while the browser
// can, and forgetting the Trip (last, quiet, and asked first); and the privacy notice and the
// terms. On iOS outside the installed app, the notifications row says to add the app to the
// Home Screen instead. Seen read-only (#317 A-07), the name and Trip currency are a plain row,
// and nothing is on this device.
definePageMeta({ scrollToTop: false, readOnly: true });
useKeptScroll();

const { trip, unsynced, notifications, forget, readOnly } = useOpenTrip();
const { admin, online, invitations } = useTripInvitations();
const { t } = useI18n();
const { support } = usePushNotifications();
// Blocked by the browser comes first: nothing arrives then, even if this device turned them on.
const notificationsState = computed(() => {
  if (support.value === 'denied') return t('notifications.blocked');
  return notifications.value.subscription ? t('notifications.on') : t('notifications.off');
});

// As many Participants as a Trip can have: Invite, which adds someone new, is off.
const full = computed(() => trip.value.participants.length >= PARTICIPANT_LIMIT);

// The first faces, and how many more there are.
const FACES = 5;
const faces = computed(() => trip.value.participants.slice(0, FACES));
const more = computed(() => Math.max(0, trip.value.participants.length - FACES));
// Invited: the Participants without an Account who have a live Invitation, once known.
const invited = computed(() => {
  if (!invitations.value) return null;
  const live = new Set(trip.value.participants.map(({ id }) => id));
  const accounts = new Set(trip.value.accounts.map(({ participantId }) => participantId));
  return invitations.value.filter(
    ({ participantId }) => live.has(participantId) && !accounts.has(participantId),
  ).length;
});
const peopleLine = computed(() => {
  const withAccount = t('people.withAccountCount', trip.value.accounts.length);
  return invited.value
    ? `${withAccount} · ${t('people.invitedCount', { count: invited.value })}`
    : withAccount;
});

const forgetting = ref(false);
useCloseOnBack(forgetting);

// Closed first: while it is open, leaving the page only closes it.
async function forgetTrip(): Promise<void> {
  forgetting.value = false;
  await forget();
}

// A tappable row of a card, its chevron, and the compact action under the People card.
const row =
  'flex w-full min-h-14 cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-elevated/60 active:bg-elevated';
const chevron = 'size-5 shrink-0 text-dimmed';
const action =
  'flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 px-3 font-medium text-primary transition-colors hover:bg-elevated/60 active:bg-elevated disabled:cursor-not-allowed disabled:bg-transparent disabled:text-dimmed';
</script>

<template>
  <NuxtLayout name="trip">
    <section aria-labelledby="people-heading">
      <h2 id="people-heading" class="section-heading">{{ $t('people.title') }}</h2>
      <div class="card divide-y divide-default overflow-hidden">
        <NuxtLink :to="`/trips/${trip.id}/people`" :class="row">
          <span class="flex shrink-0" aria-hidden="true">
            <ParticipantAvatar
              v-for="(face, index) in faces"
              :key="face.id"
              :participant="face"
              size="sm"
              class="ring-2 ring-(--ui-bg)"
              :class="{ '-ms-1.5': index > 0 }"
            />
            <span
              v-if="more > 0"
              class="-ms-1.5 grid size-8 place-items-center rounded-full bg-elevated text-xs font-semibold text-toned ring-2 ring-(--ui-bg)"
            >
              +{{ more }}
            </span>
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-highlighted">
              {{ $t('people.count', trip.participants.length) }}
            </span>
            <span class="block text-sm text-muted">{{ peopleLine }}</span>
          </span>
          <UIcon name="i-lucide-chevron-right" :class="chevron" />
        </NuxtLink>
        <template v-if="admin && !full">
          <NuxtLink v-if="online" :to="`/trips/${trip.id}/invite`" :class="action">
            <UIcon name="i-lucide-send" class="size-5 shrink-0" />
            {{ $t('invite.action') }}
          </NuxtLink>
          <button v-else type="button" disabled :class="action" aria-describedby="invite-offline">
            <UIcon name="i-lucide-send" class="size-5 shrink-0" />
            {{ $t('invite.action') }}
          </button>
        </template>
      </div>
      <p v-if="admin && !full && !online" id="invite-offline" class="mt-2 px-4 text-sm text-muted">
        {{ $t('invite.offline') }}
      </p>
    </section>

    <section aria-labelledby="this-trip-heading" class="mt-7">
      <h2 id="this-trip-heading" class="section-heading">
        {{ $t('trip.settings.thisTrip') }}
      </h2>
      <div class="card divide-y divide-default overflow-hidden">
        <div v-if="!admin" class="flex min-h-14 w-full flex-col justify-center px-4 py-3">
          <span class="text-highlighted">{{ $t('trip.details.title') }}</span>
          <span class="text-sm text-muted wrap-anywhere">
            {{
              readOnly
                ? $t('trip.details.row', { name: trip.name, currency: trip.currency })
                : $t('trip.details.adminsOnly', { name: trip.name, currency: trip.currency })
            }}
          </span>
        </div>
        <NuxtLink v-else :to="`/trips/${trip.id}/details`" :class="row">
          <span class="min-w-0 flex-1">
            <span class="block text-highlighted">{{ $t('trip.details.title') }}</span>
            <span class="block text-sm text-muted wrap-anywhere">
              {{ $t('trip.details.row', { name: trip.name, currency: trip.currency }) }}
            </span>
          </span>
          <UIcon name="i-lucide-chevron-right" :class="chevron" />
        </NuxtLink>
        <NuxtLink :to="`/trips/${trip.id}/deleted`" :class="row">
          <span class="min-w-0 flex-1 text-highlighted">{{ $t('deleted.title') }}</span>
          <UIcon name="i-lucide-chevron-right" :class="chevron" />
        </NuxtLink>
      </div>
    </section>

    <section v-if="!readOnly" aria-labelledby="device-heading" class="mt-7">
      <h2 id="device-heading" class="section-heading">
        {{ $t('trip.settings.onThisDevice') }}
      </h2>
      <div class="card divide-y divide-default overflow-hidden">
        <div v-if="support === 'homeScreen'" class="flex min-h-14 w-full items-center px-4 py-3">
          <span class="min-w-0 flex-1">
            <span class="block text-highlighted">{{ $t('notifications.title') }}</span>
            <span class="block text-sm text-muted">{{ $t('notifications.homeScreen') }}</span>
          </span>
        </div>
        <NuxtLink v-else :to="`/trips/${trip.id}/notifications`" :class="row">
          <span class="min-w-0 flex-1">
            <span class="block text-highlighted">{{ $t('notifications.title') }}</span>
            <span class="block text-sm text-muted">{{ notificationsState }}</span>
          </span>
          <UIcon name="i-lucide-chevron-right" :class="chevron" />
        </NuxtLink>
        <InstallRow />
        <!-- Last and quiet, like any row: only the sheet's confirmation is red. -->
        <button type="button" :class="row" @click="forgetting = true">
          <span class="min-w-0 flex-1">
            <span class="block text-highlighted">{{ $t('trip.forget.title') }}</span>
            <span class="block text-sm text-muted">{{ $t('trip.forget.row') }}</span>
          </span>
          <UIcon name="i-lucide-chevron-right" :class="chevron" />
        </button>
      </div>
    </section>

    <LegalLinks class="mt-8" />

    <UDrawer
      v-model:open="forgetting"
      :title="$t('trip.forget.title')"
      :description="$t('trip.forget.help', { name: trip.name })"
      :ui="{ description: 'text-pretty', footer: 'pb-2' }"
    >
      <template v-if="unsynced > 0" #body>
        <AttentionNote icon="i-lucide-cloud-off">
          {{ $t('trip.forget.unsynced', unsynced) }}
        </AttentionNote>
      </template>
      <template #footer>
        <UButton
          color="error"
          block
          size="xl"
          :label="unsynced > 0 ? $t('trip.forget.anyway', unsynced) : $t('trip.forget.confirm')"
          @click="forgetTrip"
        />
        <UButton
          variant="ghost"
          color="neutral"
          block
          :label="$t('trip.forget.keep')"
          @click="forgetting = false"
        />
      </template>
    </UDrawer>
  </NuxtLayout>
</template>
