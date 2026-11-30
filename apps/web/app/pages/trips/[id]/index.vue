<script setup lang="ts">
import { PARTICIPANT_LIMIT } from '@osi/owe-yeah-domain';

// The Expenses tab: the Trip's Expenses, each opening its detail page, and "+ Expense".
// While there are none, a welcome offers Add Expense, and to Admins Invite under it (online
// only: offline it is disabled, saying why); to anyone else nothing more. Opened from a notification,
// `?highlight=<id>` marks the Expense it was about (#41), until the tab is opened again: the
// address loses it at once, so a reload doesn't mark it again. Seen read-only, it offers
// nothing to add.
definePageMeta({ scrollToTop: false, readOnly: true });
useKeptScroll();

const { trip, you, readOnly } = useOpenTrip();
// Invite adds someone new, so not once the Trip has as many Participants as it can.
const canInvite = computed(
  () =>
    isAdmin(trip.value.accounts, you.value?.id) &&
    trip.value.participants.length < PARTICIPANT_LIMIT,
);
const online = useOnline();
const route = useRoute();
const router = useRouter();
const highlight = ref<string | null>(null);
watch(
  () => route.query.highlight,
  (id) => {
    if (!id) return;
    highlight.value = String(id);
    const { highlight: _, ...query } = route.query;
    void router.replace({ query, hash: route.hash });
  },
  { immediate: true },
);

const canAdd = computed(() => trip.value.participants.length > 0);
const newExpense = computed(() => `/trips/${trip.value.id}/expenses/new`);
</script>

<template>
  <NuxtLayout name="trip">
    <ExpenseList
      v-if="trip.expenses.length > 0"
      :trip="trip"
      :you="you?.id"
      :highlight-id="highlight"
    />
    <!-- Centred in the space between the header and the tabs, as My Trips' welcome is. -->
    <div
      v-else
      class="flex min-h-[calc(100dvh-17rem)] flex-col items-center justify-center px-4 text-center"
    >
      <span
        class="grid size-20 place-items-center rounded-3xl bg-primary/10 text-primary"
        aria-hidden="true"
      >
        <UIcon name="i-lucide-receipt-text" class="size-9" />
      </span>
      <p class="mt-6 text-xl font-semibold tracking-tight text-highlighted">
        {{ $t('expense.empty') }}
      </p>
      <p class="mt-2 max-w-72 text-balance text-muted">{{ $t('expense.emptyHelp') }}</p>
      <UButton
        v-if="!readOnly"
        icon="i-lucide-plus"
        :label="$t('expense.add')"
        :disabled="!canAdd"
        :to="newExpense"
        size="xl"
        class="mt-8 px-6"
      />
      <template v-if="canInvite">
        <UButton
          icon="i-lucide-send"
          :label="$t('invite.action')"
          :to="online ? `/trips/${trip.id}/invite` : undefined"
          :disabled="!online"
          :aria-describedby="online ? undefined : 'invite-offline'"
          color="neutral"
          variant="ghost"
          class="mt-2"
        />
        <p v-if="!online" id="invite-offline" class="mt-2 text-sm text-muted">
          {{ $t('invite.offline') }}
        </p>
      </template>
    </div>

    <!-- While the list is empty, the empty state offers the button instead. -->
    <template v-if="trip.expenses.length > 0 && !readOnly" #action>
      <UButton
        icon="i-lucide-plus"
        :label="$t('expense.addShort')"
        :aria-label="$t('expense.add')"
        :disabled="!canAdd"
        :to="newExpense"
        size="xl"
        class="rounded-full px-5 shadow-lg shadow-black/15 dark:shadow-black/40"
      />
    </template>
  </NuxtLayout>
</template>
