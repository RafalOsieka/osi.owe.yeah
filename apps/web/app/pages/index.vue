<script setup lang="ts">
import { absolute, balances, groupByLocalDay, isSettled } from '@osi/owe-yeah-domain';

// My Trips: every Trip on this device, most recently opened first, and Settled ones in their
// own group below the rest. Each row has the Trip's initial on its own tint (none repeated
// while one is free), so Trips tell apart at a glance, the faces of its first Participants,
// when its Expenses were (or "No Expenses yet"), your balance there under the name you are in
// it, e.g. "Ania owes", and how many of your changes haven't synced yet. Above them, the Notices
// on My Trips first, then the Invitations to the Account's email, then the install nudge;
// below, the privacy notice and the terms. A first visit, or a device whose last Trip left it,
// gets a welcome saying what the app does, with "New Trip". Opening it asks the server for the
// Account's Trips (`refreshTrips`), so a Trip joined on another device comes here too; offline,
// it shows what this device has.
const { t, locale } = useI18n();
const device = useDevice();
const trips = useLiveQuery(() => device.readAll());
onMounted(() => void device.refreshTrips());

// Each Trip's tile tint, different for every Trip on this device while a free one is left.
const tints = computed(() => distinctAvatarColors((trips.value ?? []).map(({ id }) => id)));

const rows = computed(() =>
  (trips.value ?? []).flatMap(({ id, you, trip: local, unsynced }) => {
    // A Trip moved over from before the device store shows once it has been pulled.
    if (!local) return [];
    const settled = isSettled(local);
    const dates = dateRange(local.expenses);
    const mine = you && balances(local).find(({ participantId }) => participantId === you.id);
    const sign = mine ? shownSign(mine.rounded, local.currency) : 0;
    // The right side: your balance.
    const balance = (): { label: string; text: string | null; tone: string } | null => {
      if (settled || !dates || !you) return null;
      const { name } = you;
      if (!mine || sign === 0) return { label: t('myTrips.even', { name }), text: null, tone: '' };
      return {
        label: sign > 0 ? t('myTrips.owed', { name }) : t('myTrips.owes', { name }),
        text: formatMoney(absolute(mine.rounded), local.currency, locale.value),
        tone: sign > 0 ? 'text-success' : 'text-error',
      };
    };
    return [
      {
        id,
        name: local.name,
        tint: settled ? null : (tints.value.get(id) ?? avatarColor(id)),
        unsynced,
        settled,
        participants: local.participants,
        colors: participantAvatarColors(local),
        when: dates ?? t('myTrips.noExpenses'),
        balance: balance(),
      },
    ];
  }),
);
// The Trips still going, then the Settled ones under their own heading.
const groups = computed(() =>
  [
    { id: 'active', heading: null, rows: rows.value.filter(({ settled }) => !settled) },
    {
      id: 'settled',
      heading: t('myTrips.settledHeading'),
      rows: rows.value.filter(({ settled }) => settled),
    },
  ].filter((group) => group.rows.length > 0),
);
// Anything to list: a Trip, or an Invitation.
const listing = computed(() => rows.value.length > 0 || device.invitations.value.length > 0);

// When the Trip's Expenses were, e.g. "Jul 3 – 5", from their local days; `null` without any.
// The days are calendar dates, so they are formatted in UTC to keep the device's zone out.
function dateRange(expenses: Parameters<typeof groupByLocalDay>[0]): string | null {
  const days = groupByLocalDay(expenses);
  const last = days.at(0)?.day;
  const first = days.at(-1)?.day;
  if (!first || !last) return null;
  const format = new Intl.DateTimeFormat(locale.value, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return format.formatRange(new Date(`${first}T00:00:00Z`), new Date(`${last}T00:00:00Z`));
}

useHead({ title: () => t('myTrips.title') });
</script>

<template>
  <NuxtLayout name="default" :title="listing ? $t('myTrips.title') : null">
    <h1 v-if="!listing" class="sr-only">{{ $t('myTrips.title') }}</h1>
    <MyTripsNotices />
    <PendingInvitations />
    <!-- Once there are Trips to keep safe: a first visit gets "New Trip" alone. -->
    <InstallNudge v-if="rows.length > 0" class="mb-3" />
    <template v-if="listing">
      <section
        v-for="group in groups"
        :key="group.id"
        :aria-labelledby="group.heading ? `${group.id}-heading` : undefined"
        class="not-first-of-type:mt-7"
      >
        <h2 v-if="group.heading" :id="`${group.id}-heading`" class="section-heading">
          {{ group.heading }}
        </h2>
        <ul class="space-y-3">
          <li v-for="trip in group.rows" :key="trip.id">
            <NuxtLink
              :to="`/trips/${trip.id}`"
              class="card flex items-center gap-3.5 p-4 transition-colors hover:bg-elevated/40 active:bg-elevated/70"
            >
              <TripTile :name="trip.name" :tint="trip.tint" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-lg font-semibold tracking-tight text-highlighted">
                  {{ trip.name }}
                </span>
                <span class="mt-1 flex min-w-0 items-center gap-2 text-sm text-muted">
                  <ParticipantFaces
                    :participants="trip.participants"
                    :max="4"
                    :colors="trip.colors"
                  />
                  <span class="truncate">
                    {{ trip.when }}
                    <span v-if="trip.unsynced > 0" class="text-warning">
                      {{ $t('sync.unsyncedShort', { count: trip.unsynced }) }}
                    </span>
                  </span>
                </span>
              </span>
              <span v-if="trip.balance" class="shrink-0 text-end">
                <span class="block max-w-36 truncate text-sm text-muted">
                  {{ trip.balance.label }}
                </span>
                <span
                  v-if="trip.balance.text"
                  class="block font-semibold tabular-nums"
                  :class="trip.balance.tone"
                >
                  {{ trip.balance.text }}
                </span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </section>
    </template>
    <WelcomeState
      v-else-if="trips"
      icon="i-lucide-luggage"
      :lead="$t('myTrips.empty')"
      :title="$t('myTrips.welcome')"
      :help="$t('myTrips.emptyHelp')"
    >
      <UButton
        icon="i-lucide-plus"
        :label="$t('myTrips.create')"
        to="/trips/new"
        size="xl"
        class="px-6"
      />
    </WelcomeState>
    <LegalLinks class="mt-auto pt-10" />

    <template v-if="listing" #action>
      <UButton
        icon="i-lucide-plus"
        :label="$t('myTrips.create')"
        to="/trips/new"
        size="xl"
        class="px-5 shadow-float"
      />
    </template>
  </NuxtLayout>
</template>
