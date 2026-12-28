<script setup lang="ts">
import {
  absolute,
  expenseKind,
  expenseRate,
  expenseShares,
  groupByLocalDay,
  rateSummary,
  spendingTotal,
  yourView,
} from '@osi/owe-yeah-domain';
import type { Rational } from '@osi/owe-yeah-domain';
import type { LocalExpense, LocalTrip } from '~/sync/local-trip';

// The Trip's Expenses, newest first, under a heading for each Expense's own local day with
// what was spent that day in the Trip currency ("spent €54.00": net of Income, without
// Repayments; "≈" when an Expense of the day uses a Provisional rate). Each row shows the
// Expense in its own currency (Income as the money received, without a minus), every amount in
// one column, with its payer's avatar (a Repayment, which is not spending, a quiet arrow
// instead), opens its detail page and, when it knows who you are (`you`), says what the Expense
// means for you. The title is cut short if need be, followed by its marks: a small receipt
// glyph on a Receipt, and a cloud with an amber dot, as in the header, on a row not synced yet.
// The second line says who paid ("you" when it was you) and for how many, after a short amber
// flag (a Conflict, a Provisional rate or none yet); Line items not fully assigned yet get a
// third, amber line of their own ("1 Line item unassigned"), so the payer stays in sight, and the
// avatar stays by the first two. The Expense `highlightId` names, e.g. the one a tapped
// notification was about, is scrolled to and marked.
const {
  trip,
  you = null,
  highlightId = null,
} = defineProps<{
  trip: LocalTrip;
  you?: string | null;
  highlightId?: string | null;
}>();

const { t, locale } = useI18n();

const participants = computed(() => new Map(trip.participants.map((p) => [p.id, p])));

const money = (amount: Rational, currency: string) => formatMoney(amount, currency, locale.value);

// What you see on the right of a row, under the total (`yourView`): what you lent or get back
// in green; your share, or money received that is all yours (a Repayment), in neutral, as a
// share is not a debt; and the others' part of money you received for them too, which you now
// owe, in red, as Balances says it.
function forYou(expense: LocalExpense): { text: string; tone: string } | null {
  if (you === null) {
    return null;
  }
  const view = yourView(expense, you);
  const amount = view.kind === 'notForYou' ? '' : money(view.amount, expense.currency);
  switch (view.kind) {
    case 'lent':
      return { text: t('expense.youLent', { amount }), tone: 'text-success' };
    case 'share':
      return { text: t('expense.yourShare', { amount }), tone: 'text-muted' };
    case 'received':
      return { text: t('expense.youReceived', { amount }), tone: 'text-muted' };
    case 'owe':
      return { text: t('expense.youOwe', { amount }), tone: 'text-error' };
    case 'getBack':
      return { text: t('expense.youGetBack', { amount }), tone: 'text-success' };
    case 'repaid':
      return { text: t('expense.youRepaid', { amount }), tone: 'text-muted' };
    case 'notForYou':
      return { text: t('expense.notForYou'), tone: 'text-muted' };
  }
}

// What needs attention about a row, leading its second line in amber: a Conflict to resolve,
// or no rate yet, or only a Provisional one.
function flagOf(expense: LocalExpense): string | null {
  if (expense.unsynced?.status === 'conflict') {
    return t('sync.conflictBadge');
  }
  const rate = expenseRate(expense, trip);
  if (rate === null) {
    return t('rate.missingBadge');
  }
  return rate.provisional ? t('rate.provisionalBadge') : null;
}

const nameOf = (id: string) => participants.value.get(id)?.name ?? '?';

// A row's summary by the Expense's kind, e.g. "Kasia paid · for all 4", "You paid · for 2" or
// "Kasia → Marta", saying "you" in place of your own name.
function summaryOf(expense: LocalExpense, forWhom: string): string {
  const paidByYou = expense.mainPayerId === you;
  const kinded = expenseKind(expense);
  switch (kinded.kind) {
    case 'repayment': {
      const { mainPayerId, recipientId } = kinded.expense;
      if (paidByYou) {
        return t('balances.youPay', { name: nameOf(recipientId) });
      }
      if (recipientId === you) {
        return t('balances.paysYou', { name: nameOf(mainPayerId) });
      }
      return t('repayment.fromTo', { payer: nameOf(mainPayerId), recipient: nameOf(recipientId) });
    }
    case 'income':
      return paidByYou
        ? t('expense.youReceivedFor', { forWhom })
        : t('expense.receivedFor', { name: nameOf(expense.mainPayerId), forWhom });
    case 'plain':
    case 'receipt':
      return paidByYou
        ? t('expense.youPaidFor', { forWhom })
        : t('expense.paidFor', { name: nameOf(expense.mainPayerId), forWhom });
  }
}

const days = computed(() =>
  groupByLocalDay(trip.expenses).map(({ day, expenses }) => {
    const rows = expenses.map((expense) => {
      const { total, shares, lineItems } = expenseShares(expense);
      const count = shares.size;
      const unassigned = lineItems.filter(({ unassigned }) => unassigned.numerator !== 0n).length;
      const forWhom =
        count === trip.participants.length
          ? t('expense.forAll', { count })
          : t('expense.forSome', { count });
      return {
        expense,
        // Income as the money received.
        total: absolute(total),
        payer: participants.value.get(expense.mainPayerId),
        repayment: expenseKind(expense).kind === 'repayment',
        receipt: expenseKind(expense).kind === 'receipt',
        summary: summaryOf(expense, forWhom),
        unassigned,
        flag: flagOf(expense),
        notSynced: !!expense.unsynced && expense.unsynced.status !== 'conflict',
        forYou: forYou(expense),
      };
    });
    const ofDay = { ...trip, expenses };
    const total = spendingTotal(ofDay);
    const approximate = rateSummary(ofDay).provisional > 0;
    return {
      day,
      total: t('expense.daySpent', {
        amount: formatMoney(total, trip.currency, locale.value, 'currency', approximate),
      }),
      rows,
    };
  }),
);

const rowId = (expenseId: string) => `expense-${expenseId}`;
// Also when a notification is tapped while the list is open already.
watch(
  () => highlightId,
  (id) => id && document.getElementById(rowId(id))?.scrollIntoView({ block: 'center' }),
  { immediate: true, flush: 'post' },
);

// A local day (`YYYY-MM-DD`) in words, e.g. "Sunday, July 5", with the year only when it isn't
// this one. It is a calendar date, not an instant, so it is formatted in UTC to keep the
// device's zone from shifting it.
function dayHeading(day: string): string {
  const thisYear = day.startsWith(String(new Date().getFullYear()));
  return new Intl.DateTimeFormat(locale.value, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: thisYear ? undefined : 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}
</script>

<template>
  <div class="space-y-6">
    <section v-for="{ day, total, rows } in days" :key="day">
      <div class="section-heading flex items-baseline justify-between gap-2">
        <h3 class="min-w-0 truncate">{{ dayHeading(day) }}</h3>
        <span class="shrink-0 font-medium tabular-nums">{{ total }}</span>
      </div>
      <ul class="card overflow-hidden">
        <li
          v-for="row in rows"
          :id="rowId(row.expense.id)"
          :key="row.expense.id"
          class="relative after:absolute after:start-[4.25rem] after:end-0 after:bottom-0 after:h-px after:bg-(--ui-border) last:after:hidden"
          :class="{ 'bg-primary/8': row.expense.id === highlightId }"
        >
          <NuxtLink :to="`/trips/${trip.id}/expenses/${row.expense.id}`" class="card-row">
            <span
              v-if="row.repayment"
              class="grid size-9 shrink-0 place-items-center rounded-full bg-elevated text-muted"
            >
              <UIcon name="i-lucide-arrow-right-left" class="size-4.5" />
            </span>
            <!-- Centred on the first two lines when a third follows. -->
            <ParticipantAvatar
              v-else-if="row.payer"
              :participant="row.payer"
              size="lg"
              :class="{ 'mt-1.25 self-start': row.unassigned > 0 }"
            />
            <!-- Two lanes: the title against the amount, the summary against what it means
                 for you, so neither line squeezes the other. -->
            <span class="min-w-0 flex-1">
              <span class="flex items-baseline gap-3">
                <!-- After the title, its marks: a Receipt's glyph, and the header's not-synced
                     cloud in small, so the amounts keep one column. -->
                <span class="flex min-w-0 flex-1 items-center gap-1.5">
                  <span class="truncate font-medium text-highlighted">{{ row.expense.title }}</span>
                  <UIcon
                    v-if="row.receipt"
                    name="i-lucide-receipt-text"
                    class="size-3.5 shrink-0 text-muted"
                    role="img"
                    :aria-label="$t('receipt.kind')"
                  />
                  <template v-if="row.notSynced">
                    <SyncMark small class="shrink-0 text-muted" />
                    <span class="sr-only">{{ $t('sync.notSynced') }}</span>
                  </template>
                </span>
                <span class="shrink-0 font-semibold text-highlighted tabular-nums">
                  {{ money(row.total, row.expense.currency) }}
                </span>
              </span>
              <span class="mt-0.5 flex items-baseline gap-3 text-sm">
                <!-- The parts, joined by " · " -->
                <span
                  class="min-w-0 flex-1 truncate text-muted [&>span+span]:before:mx-1 [&>span+span]:before:font-normal [&>span+span]:before:text-muted [&>span+span]:before:content-['·']"
                >
                  <span v-if="row.flag" class="font-medium text-warning">{{ row.flag }}</span>
                  <span>{{ row.summary }}</span>
                </span>
                <span v-if="row.forYou" class="shrink-0 tabular-nums" :class="row.forYou.tone">
                  {{ row.forYou.text }}
                </span>
              </span>
              <span
                v-if="row.unassigned > 0"
                class="mt-0.5 flex items-center gap-1 text-sm font-medium text-warning"
              >
                <UIcon name="i-lucide-circle-alert" class="size-3.5 shrink-0" aria-hidden="true" />
                {{ $t('receipt.unassignedBadge', row.unassigned) }}
              </span>
            </span>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </div>
</template>
