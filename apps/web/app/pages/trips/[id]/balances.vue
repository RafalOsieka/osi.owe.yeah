<script setup lang="ts">
import {
  balances,
  isSettled,
  participantIdSchema,
  rateSummary,
  shareBreakdowns,
  shareOfSpending,
  spendingTotal,
  suggestedRepayments,
} from '@osi/owe-yeah-domain';
import { z } from 'zod';

// The Balances tab: your balance, with your own Suggested Repayments ("To settle") on its
// card, then everyone's balance as diverging bars, headed by what the Trip spent, the other
// Suggested Repayments (all of them while it isn't known who you are), and a quiet Record a
// Repayment (another, once suggestions show) for one nobody suggested. Under "To settle"'s
// actions, a help line says when to record what you pay, or, for what you're owed, how Remind
// reaches whom it can't notify. Once the Trip
// is Settled, "All settled" replaces the balance and the suggestions, with what you paid and
// your share when you have one, and everyone's row keeps only the name and the zero. Balances
// are worked out exactly and rounded with the largest remainder method, as settling up uses
// them, in the Trip currency.
// The footer warns how many Expenses use a Provisional rate, so balances may still move a
// little (settling up stays allowed), and how many are left out without any rate. Tapping a
// bar opens where that Participant's Share of spending comes from, with what they paid, the
// Repayments they made and received, and their balance.
// On your suggestions as creditor, Remind reminds the debtor (#42); the
// line under them says once whom it can only remind by a message you send yourself.
// Opened from a Reminder, `?payer=<id>&recipient=<id>` marks the suggestion it was about,
// Record one tap away, until the tab is opened again: the address loses it at once. Seen
// read-only, there is no Record and no Remind, so nothing says when to use them.
definePageMeta({ scrollToTop: false, readOnly: true });
useKeptScroll();

const { trip, you, readOnly } = useOpenTrip();
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const reminders = useReminders();

// The suggestion a tapped Reminder is about.
const reminderQuerySchema = z.object({
  payer: participantIdSchema,
  recipient: participantIdSchema,
});
const highlight = ref<string | null>(null);
watch(
  () => route.query,
  (current) => {
    const reminded = reminderQuerySchema.safeParse(current);
    if (!reminded.success) {
      return;
    }
    const { payer, recipient } = reminded.data;
    highlight.value = suggestionKey({ payerId: payer, recipientId: recipient });
    const { payer: _, recipient: __, ...query } = current;
    void router.replace({ query, hash: route.hash });
  },
  { immediate: true },
);

const everyone = computed(() => balances(trip.value));
const settled = computed(() => isSettled(trip.value));
const mine = computed(
  () => everyone.value.find(({ participantId }) => participantId === you.value?.id) ?? null,
);
const total = computed(() => spendingTotal(trip.value));
const rates = computed(() => rateSummary(trip.value));
const summary = useBalanceSummary();
// Under "All settled", what you paid and your share, when you have one.
const settledSummary = computed(() =>
  mine.value && shareOfSpending(mine.value).exact.numerator !== 0n
    ? summary(mine.value, trip.value.currency)
    : null,
);

const breakdownOpen = ref(false);
const breakdownOf = ref<string | null>(null);
const opened = computed(() => {
  const participant = trip.value.participants.find(({ id }) => id === breakdownOf.value);
  const balance = everyone.value.find(({ participantId }) => participantId === breakdownOf.value);
  const breakdown = participant && shareBreakdowns(trip.value).get(participant.id);
  return participant && balance && breakdown ? { participant, balance, breakdown } : null;
});
useCloseOnBack(breakdownOpen);

function openBreakdown(participantId: string): void {
  breakdownOf.value = participantId;
  breakdownOpen.value = true;
}

const suggestions = computed(() => {
  const all = suggestedRepayments(everyone.value);
  const own = ({ payerId, recipientId }: (typeof all)[number]) =>
    payerId === you.value?.id || recipientId === you.value?.id;
  return { own: all.filter(own), others: all.filter((suggestion) => !own(suggestion)) };
});

// Your debtors, Remind on their suggestions: how it reminds each.
const remindable = computed(
  () =>
    new Map(
      suggestions.value.own
        .filter(({ recipientId }) => !readOnly.value && recipientId === you.value?.id)
        .map(({ payerId }) => {
          const debtor = trip.value.participants.find(({ id }) => id === payerId)?.name ?? '?';
          return [payerId, { by: reminders.by(payerId), debtor }];
        }),
    ),
);

// Said once under the debtors, before Remind is tapped: who it can only remind by a message
// this device shares (or copies), or that it does so for all of them while offline.
const reminderNote = computed(() => {
  const byMessage = [...remindable.value.values()].filter(
    ({ by }) => by === 'share' || by === 'copy',
  );
  const how = byMessage[0]?.by;
  if (how !== 'share' && how !== 'copy') {
    return null;
  }
  if (reminders.offline.value) {
    return t(`reminder.offline.${how}`);
  }
  const names = new Intl.ListFormat(locale.value).format(byMessage.map(({ debtor }) => debtor));
  return t(`reminder.unreachable.${how}`, { names });
});

// The help line under "To settle"'s actions, in line with the names: when to record what you
// pay, or, for money coming in, how Remind reaches whom it can't notify.
const settleNote = computed(() => {
  if (readOnly.value) {
    return null;
  }
  const creditor = suggestions.value.own.some(({ recipientId }) => recipientId === you.value?.id);
  return creditor ? reminderNote.value : t('balances.recordWhenPaid');
});
</script>

<template>
  <NuxtLayout name="trip">
    <section v-if="settled" class="card flex items-center gap-4 p-5">
      <span
        class="grid size-12 shrink-0 place-items-center rounded-full bg-success/12 text-success"
      >
        <UIcon name="i-lucide-check" class="size-6" />
      </span>
      <div>
        <h2 class="text-xl font-semibold tracking-tight text-highlighted">
          {{ $t('balances.allSettled') }}
        </h2>
        <p class="text-sm text-muted">{{ $t('balances.allSettledHelp') }}</p>
        <FactLines
          v-if="settledSummary"
          :lines="settledSummary"
          class="mt-2 text-sm text-muted tabular-nums"
        />
      </div>
    </section>
    <template v-else>
      <BalanceCard :balance="mine" :total="total" :currency="trip.currency">
        <template v-if="suggestions.own.length > 0" #default>
          <section aria-labelledby="to-settle-heading" class="pt-4">
            <h2 id="to-settle-heading" class="px-4 text-sm font-medium text-muted">
              {{ $t('balances.toSettle') }}
            </h2>
            <SuggestedRepaymentList
              :suggestions="suggestions.own"
              :participants="trip.participants"
              :trip-id="trip.id"
              :currency="trip.currency"
              :you="you?.id"
              :highlight="highlight"
              :recordable="!readOnly"
            >
              <template v-if="remindable.size > 0" #action="{ suggestion }">
                <RemindButton
                  :by="remindable.get(suggestion.payerId)?.by ?? 'checking'"
                  :debtor="remindable.get(suggestion.payerId)?.debtor ?? '?'"
                  :sending="reminders.sending.value === suggestion.payerId"
                  @remind="reminders.remind(suggestion)"
                />
              </template>
            </SuggestedRepaymentList>
            <!-- In line with the names: past the avatar (`size-8`) and its gap. -->
            <p v-if="settleNote" class="-mt-1 ps-15 pe-4 pb-3 text-sm text-balance text-muted">
              {{ settleNote }}
            </p>
          </section>
        </template>
      </BalanceCard>
    </template>

    <section aria-labelledby="everyone-heading">
      <div class="section-heading mt-7 flex items-baseline justify-between gap-2">
        <h2 id="everyone-heading">{{ $t('balances.everyone') }}</h2>
        <p class="font-normal tabular-nums">
          {{
            $t('balances.tripTotalIs', {
              amount: formatMoney(total, trip.currency, locale, 'currency', rates.provisional > 0),
            })
          }}
        </p>
      </div>
      <BalanceBars
        :balances="everyone"
        :participants="trip.participants"
        :currency="trip.currency"
        :you="you?.id"
        :bars="!settled"
        @select="openBreakdown"
      />
    </section>

    <section v-if="!settled && suggestions.others.length > 0" aria-labelledby="suggestions-heading">
      <h2 id="suggestions-heading" class="section-heading mt-7">
        {{ you ? $t('balances.otherSuggestions') : $t('balances.suggestions') }}
      </h2>
      <SuggestedRepaymentList
        class="card overflow-hidden"
        :suggestions="suggestions.others"
        :participants="trip.participants"
        :trip-id="trip.id"
        :currency="trip.currency"
        :you="you?.id"
        :highlight="highlight"
        :recordable="!readOnly"
        compact
      />
    </section>

    <!-- Soft on the canvas takes the card surface and hairline, as the canvas is the soft fill's
         own shade. -->
    <div v-if="!readOnly" class="mt-5 flex justify-center">
      <UButton
        :to="`/trips/${trip.id}/repayments/new`"
        icon="i-lucide-plus"
        :label="
          !settled && suggestions.own.length + suggestions.others.length > 0
            ? $t('balances.recordAnother')
            : $t('balances.recordOne')
        "
        color="neutral"
        variant="soft"
        class="bg-default ring-1 ring-default ring-inset"
      />
    </div>

    <div
      v-if="rates.provisional > 0 || rates.missing > 0"
      class="mt-5 space-y-1 px-1 text-sm text-muted"
    >
      <p v-if="rates.provisional > 0" class="flex items-center gap-1.5">
        <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-warning" />
        {{ $t('rate.provisionalCount', rates.provisional) }}
      </p>
      <p v-if="rates.missing > 0" class="flex items-center gap-1.5">
        <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-warning" />
        {{ $t('rate.missingCount', rates.missing) }}
      </p>
    </div>

    <ShareBreakdownSheet
      v-if="opened"
      v-model:open="breakdownOpen"
      :participant="opened.participant"
      :breakdown="opened.breakdown"
      :currency="trip.currency"
      :you="you?.id"
      :balance="opened.balance"
    />
  </NuxtLayout>
</template>
