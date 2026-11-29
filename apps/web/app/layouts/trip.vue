<script setup lang="ts">
// The Trip's tabs (Expenses · Balances · Trip): the Trip header on top with the sync status
// (the list's mark while something isn't synced, or the server failed the last sync, as what
// was pulled may be stale: a cloud with an amber dot; its popover points at it, spans the
// content column and says whether the connection or the server holds sync up) and Invite,
// what sync has to tell (`TripNotices`) above the tab, the tab bar at the bottom and an
// optional `#action` floating just above it. Pulling a tab down syncs the Trip. Only for pages
// under `pages/trips/[id].vue`, which provides the open Trip.
const { trip, claim, unsynced, lastFailure, sync, askWhoYouAre, invite } = useOpenTrip();
const { t } = useI18n();
const back = useBack();
const { pulled, ready, refreshing } = usePullToRefresh(sync);
const syncOpen = ref(false);
const serverFailed = computed(() => lastFailure.value === 'server');
const needsSync = computed(() => unsynced.value > 0 || serverFailed.value);
const syncStatus = computed(() =>
  unsynced.value === 0 && serverFailed.value
    ? t('sync.serverFailed')
    : t('sync.unsynced', unsynced.value),
);

// PROTOTYPE (Accounts map, signing in): how the read-only view says so and offers to join
// (A, a card on top of each tab; B, a bar above the tabs; C, a chip and Join in the header),
// and how an expired session says to sign in again (A, an amber note on top; B, a strip under
// the header; C, only in the sync status, which every variant marks amber while expired).
const prototype = useAccountPrototype();
const { state: account, isReadOnly } = prototype;
const variant = computed(() => account.variant);
const expired = computed(() => account.auth === 'expired');
const signInAgain = () => (account.signInSheet = true);
// Variant C opens the read-only Trip with its Join sheet, once.
onMounted(() => {
  if (variant.value === 'C' && isReadOnly.value && !account.joinSheetShown) {
    account.joinSheetShown = true;
    account.signInSheet = true;
  }
});

const tabs = computed(() => {
  const base = `/trips/${trip.value.id}`;
  return [
    { label: t('expense.list'), icon: 'i-lucide-receipt-text', to: base },
    { label: t('balances.title'), icon: 'i-lucide-scale', to: `${base}/balances` },
    { label: t('trip.tab'), icon: 'i-lucide-users-round', to: `${base}/settings` },
  ];
});
</script>

<template>
  <header
    class="sticky top-0 z-10 border-b border-default bg-canvas pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150"
  >
    <div class="flex h-14 items-center gap-1 px-2">
      <UButton
        v-if="!isReadOnly || variant === 'A'"
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="ghost"
        :aria-label="$t('trip.backToMyTrips')"
        @click="isReadOnly ? navigateTo(`/prototype-invitations/${trip.id}`) : back('/')"
      />
      <span v-else class="w-2" />
      <div class="min-w-0 flex-1 leading-tight">
        <h1 class="truncate text-base font-semibold text-highlighted">{{ trip.name }}</h1>
        <button
          type="button"
          class="block max-w-full cursor-pointer truncate text-[0.8125rem] text-muted hover:text-default"
          @click="isReadOnly ? undefined : askWhoYouAre()"
        >
          <template v-if="isReadOnly && variant === 'C'">
            <span class="me-1 inline-flex items-center gap-1 rounded-full bg-elevated px-1.5 font-medium text-default">
              <UIcon name="i-lucide-eye" class="size-3.5" />Read-only
            </span>
            as {{ claim?.name }} · {{ trip.currency }}
          </template>
          <template v-else>{{
            $t('trip.subtitle', {
              who: claim ? $t('claim.youAre', { name: claim.name }) : $t('claim.title'),
              currency: trip.currency,
            })
          }}</template>
        </button>
      </div>
      <UButton
        v-if="isReadOnly && variant === 'C' && account.invitation?.email"
        size="md"
        icon="i-lucide-log-in"
        label="Join"
        class="me-1"
        @click="signInAgain"
      />
      <UButton
        v-if="!isReadOnly"
        color="neutral"
        variant="ghost"
        :aria-label="syncStatus"
        :aria-expanded="syncOpen"
        aria-controls="sync-status"
        @click="syncOpen = !syncOpen"
      >
        <span class="relative">
          <UIcon
            :name="expired ? 'i-lucide-cloud-alert' : needsSync ? 'i-lucide-cloud' : 'i-lucide-cloud-check'"
            class="block size-5"
            :class="expired ? 'text-warning' : 'text-muted'"
          />
          <span
            v-if="needsSync || (expired)"
            class="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-warning"
          />
        </span>
      </UButton>
<!-- PROTOTYPE: the share icon goes, as the people screen decided. -->
    </div>
    <!-- The sync status opens in the header itself and pushes the page down, so it never
         sits over the list. -->
    <div
      v-if="syncOpen && expired"
      id="sync-status"
      class="flex gap-3 border-t border-default px-4 py-3"
    >
      <UIcon name="i-lucide-cloud-alert" class="mt-0.5 size-5 shrink-0 text-warning" />
      <div class="min-w-0 flex-1">
        <p class="font-semibold text-highlighted">Not syncing: you're signed out</p>
        <p class="mt-0.5 text-sm text-muted">
          <template v-if="account.unsent > 0">Your {{ account.unsent }} changes stay on this phone. </template>Sign in again to sync.
        </p>
        <UButton label="Sign in again" icon="i-lucide-log-in" class="mt-2.5" @click="signInAgain" />
      </div>
    </div>
    <div v-else-if="syncOpen" id="sync-status" class="flex gap-3 border-t border-default px-4 py-3">
      <span class="relative mt-0.5 shrink-0">
        <UIcon
          :name="needsSync ? 'i-lucide-cloud' : 'i-lucide-cloud-check'"
          class="block size-5"
          :class="needsSync ? 'text-muted' : 'text-success'"
        />
        <span v-if="needsSync" class="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-warning" />
      </span>
      <div>
        <p class="font-semibold text-highlighted">{{ syncStatus }}</p>
        <p v-if="needsSync" class="mt-0.5 text-sm text-muted">
          {{ serverFailed ? $t('sync.serverFailedHelp') : $t('sync.unsyncedHelp') }}
        </p>
      </div>
    </div>
    <PrototypeExpiredStrip v-if="expired && variant === 'B'" />
  </header>
  <div
    v-if="pulled > 0 || refreshing"
    class="flex items-center justify-center gap-2 overflow-hidden text-xs text-muted"
    :style="{ height: refreshing ? '2.5rem' : `${pulled}px` }"
  >
    <UIcon
      name="i-lucide-refresh-cw"
      class="size-4 shrink-0"
      :class="{ 'animate-spin': refreshing }"
    />
    <span v-if="!refreshing">
      {{ ready ? $t('sync.releaseToRefresh') : $t('sync.pullToRefresh') }}
    </span>
  </div>
  <!-- At the end, the last card stops 1rem above the floating action (4rem tabs + 1rem + 3rem). -->
  <main class="px-4 pt-4 pb-[calc(9rem+env(safe-area-inset-bottom))]">
    <PrototypeExpiredNote v-if="expired && variant === 'A'" class="mb-4" />
    <PrototypeReadOnlyCard v-if="isReadOnly && variant === 'A'" class="mb-4" />
    <TripNotices />
    <slot />
  </main>
  <div
    v-if="$slots.action"
    class="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-120 justify-end p-4"
  >
    <div class="pointer-events-auto">
      <slot name="action" />
    </div>
  </div>
  <div
    v-if="isReadOnly && variant === 'B'"
    class="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-120 items-center gap-3 border-t border-default bg-default px-4 py-2.5"
  >
    <UIcon name="i-lucide-eye" class="size-5 shrink-0 text-muted" />
    <p class="min-w-0 flex-1 text-sm leading-snug">
      <span class="block font-medium text-highlighted">Read-only, as {{ claim?.name }}</span>
      <span class="block text-muted">
        {{ account.invitation?.email ? 'Join to add and edit' : 'This link only shows the Trip' }}
      </span>
    </p>
    <UButton v-if="account.invitation?.email" label="Sign in to join" @click="signInAgain" />
  </div>
  <nav
    :aria-label="$t('trip.tabs')"
    class="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-120 border-t border-default bg-default pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150"
  >
    <!-- Tabs replace each other in history, so back always leaves the Trip. -->
    <ul class="flex">
      <li v-for="tab in tabs" :key="tab.to" class="flex-1">
        <NuxtLink
          :to="tab.to"
          replace
          class="group flex h-16 flex-col items-center justify-center gap-1 text-[0.8125rem] font-medium text-muted aria-[current=page]:text-highlighted"
        >
          <span
            class="grid h-7 w-14 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-primary/12 group-aria-[current=page]:text-primary"
          >
            <UIcon :name="tab.icon" class="size-5" />
          </span>
          {{ tab.label }}
        </NuxtLink>
      </li>
    </ul>
  </nav>
</template>
