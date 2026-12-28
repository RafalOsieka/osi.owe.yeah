<script setup lang="ts">
import {
  compare,
  expenseKind,
  expenseRate,
  expenseShares,
  fromMinor,
  isDepositRefund,
  decimal,
  multiply,
  roundMoney,
  shareBreakdown,
} from '@osi/owe-yeah-domain';
import type {
  Expense,
  LineItem,
  LineItemShares,
  Participant,
  Rational,
} from '@osi/owe-yeah-domain';

// An Expense in full, as its detail page and an old Revision show it: the full title, total,
// when it was paid in its own zone, the Main payer (who received it, for Income) with their
// part, named Main payer beside any Contribution from others, and each Participant's share;
// you are marked "you" wherever you appear. A Repayment says who paid whom
// once, with the amount, in its header. A Receipt also lists its Line items, each amount level
// with its name, with how each is split (an Amounts split with each one's amount), its Line
// discount, its Deposit, and what is not assigned yet (in units, for a Units split), Deposit
// refunds marked as such; then a summary: the goods after their Line discounts, the Receipt
// discount, the Deposits, the Deposit refunds and the total. Discounts read "25% off (−€1.49)",
// a Line discount said to be included in its Line item's amount ("Includes €1.00 off") and a
// Deposit added on top of it ("Plus €0.50 Deposit"). What is not assigned yet is counted in the
// Main payer's share, whose row says how much and why; each such Line item says it in amber
// with one figure, what it adds to that share after any Receipt discount, and a chip under the
// total says so too and scrolls to the first of them. Against another version (`against`: an
// older Revision against the Expense now), everything that differs gets the neutral highlight
// the Conflict screen uses (title, total, each payer's part, each share), the total with what
// it is now under it. On a Receipt, tapping a share opens where it comes from
// (`ShareBreakdownSheet`), as a note under the shares says. Shares are rounded only to show
// them, so the note also explains "≈" when they don't add up to the total. All amounts are in
// the Expense's own currency; `converted` adds its total in the Trip currency under it, at the
// rate for its local date, "≈" and explained at a Provisional rate, or says it is left out of
// balances while there is no rate yet. A Manual rate shows as it was typed.
const {
  expense,
  converted = false,
  against = null,
} = defineProps<{
  expense: Expense;
  /** Show the total converted into the Trip currency, as the Expense is now. */
  converted?: boolean;
  /** Another version of it, to mark what differs from (the Expense now, on a Revision). */
  against?: Expense | null;
}>();

const { trip, you, everyone } = useOpenTrip();
const { t, locale } = useI18n();
const splitText = useSplitText();
const unassignedOf = useUnassignedText();
const unassignedHeadline = useUnassignedHeadline();
const lineItemName = useLineItemName();
const discountText = useDiscountText();

// What differs from `against`, and that version's parts paid and shares, to compare by row.
const other = computed(() => {
  if (!against) {
    return null;
  }
  const { total, paid, shares } = expenseShares(against);
  const now = formatMoney(total, against.currency, locale.value);
  return { fields: changedFields(expense, against), now, paid, shares };
});

// The one marker for what differs, a neutral highlight, as the Conflict screen uses it: on the
// header's title and total as on the rows.
const MARK = 'rounded-sm bg-accented box-decoration-clone px-1.5';
// The hero's total is large, so its mark takes a wider pad.
const HERO_TOTAL_MARK = 'rounded-sm bg-accented box-decoration-clone px-3';
const marked = (...fields: Array<ExpenseField>) =>
  fields.some((field) => other.value?.fields.includes(field)) ? MARK : '';
const totalMarked = () => (marked('amount', 'currency') ? HERO_TOTAL_MARK : '');
// A payer's part or a share marked where the other version has a different one.
const markedAmount = (amount: Rational, theirs: Rational | undefined) =>
  other.value && (!theirs || compare(amount, theirs) !== 0) ? MARK : '';

const money = (amount: Rational) => formatMoney(amount, expense.currency, locale.value);
// How a Line item is split, "for all N" against the Participants in the Trip now.
const splitOf = (item: LineItem) =>
  splitText(draftSplit(item.split, expense.currency), trip.value.participants, {
    currency: expense.currency,
    item,
    everyone: everyone.value,
  });
const isYou = (participant: Participant) => participant.id === you.value?.id;

// What is not assigned yet of a Line item, with the money after the units of a Units split
// ("1 of 4 units unassigned · ≈ €1.12"); given `after`, what it comes to after the Receipt
// discount, that figure alone, so the lines add up to the amount in the Main payer's share.
function unassignedText(
  item: LineItem,
  shares: LineItemShares,
  after: Rational | null,
): string | null {
  const text = unassignedOf(item, shares, expense.currency, {
    withValue: true,
    after,
    afterOnly: true,
  });
  return text && keepApprox(text);
}

const kinded = computed(() => expenseKind(expense));

const details = computed(() => {
  const {
    total,
    subtotal,
    discountOff,
    deposits,
    depositRefunds,
    paid,
    shares,
    unassigned,
    unassignedByLine,
    lineItems,
  } = expenseShares(expense);
  const { kind, expense: narrowed } = kinded.value;
  const receipt = kind === 'receipt' ? narrowed : null;
  const payer = everyone.value.find(({ id }) => id === expense.mainPayerId);
  // The headline of what is not assigned yet, and the first Line item it is on.
  const headline =
    receipt &&
    unassignedHeadline({
      lineItems,
      unassigned,
      currency: expense.currency,
      payer,
      yours: !!payer && isYou(payer),
    });
  const firstOpen = lineItems.findIndex((line) => line.unassigned.numerator !== 0n);
  return {
    total,
    unassigned: unassigned.numerator === 0n ? null : unassigned,
    discount: receipt?.discount && discountText(receipt.discount, discountOff, expense.currency),
    refunds: depositRefunds.numerator === 0n ? null : depositRefunds,
    unassignedSummary: headline ? { text: headline.text, lineId: lineId(firstOpen) } : null,
    deposits: deposits.numerator === 0n ? null : deposits,
    lineItems: receipt
      ? receipt.lineItems.map((item, index) => ({
          discountText:
            item.discount &&
            discountText(item.discount, lineItems[index]!.discountOff, expense.currency, true),
          id: lineId(index),
          refund: isDepositRefund(item),
          name: lineItemName({ name: item.name, refund: isDepositRefund(item) }, index + 1),
          // E.g. "6 × €1.29 · Units · Ania 1, Tomek 3", a named Deposit refund marked as one.
          facts: [
            isDepositRefund(item) && item.name ? t('receipt.depositRefund') : null,
            item.quantity > 1
              ? t('receipt.facts', {
                  quantity: item.quantity,
                  price: money(fromMinor(item.unitPrice, expense.currency)),
                  split: splitOf(item),
                })
              : splitOf(item),
          ]
            .filter((fact) => fact !== null)
            .join(' · '),
          unassignedText: unassignedText(
            item,
            lineItems[index]!,
            receipt.discount ? unassignedByLine[index]! : null,
          ),
          ...lineItems[index]!,
        }))
      : null,
    subtotal,
    repayment: kind === 'repayment',
    recipient:
      kind === 'repayment'
        ? everyone.value.find(({ id }) => id === narrowed.recipientId)
        : undefined,
    income: kind === 'income',
    when: formatExpenseTime(expense.time, locale.value),
    payer,
    // The Main payer first, then the Contributions in the order they were added.
    payers: [...paid].flatMap(([id, amount]) => {
      const participant = everyone.value.find((other) => other.id === id);
      return participant
        ? [
            {
              participant,
              amount,
              contribution: id !== expense.mainPayerId,
              yours: isYou(participant),
            },
          ]
        : [];
    }),
    // In the Trip's order.
    shares: everyone.value.flatMap((participant) => {
      const share = shares.get(participant.id);
      // What is not assigned yet counts as the Main payer's own until it is.
      const unassignedHere = participant.id === expense.mainPayerId && unassigned.numerator !== 0n;
      return share ? [{ participant, share, yours: isYou(participant), unassignedHere }] : [];
    }),
    // Under the shares: what "≈" means when any is rounded, and on a Receipt that a share
    // opens where it comes from.
    footnote: [
      [...shares.values()].some((share) => !roundMoney(share, expense.currency).exact)
        ? t('breakdown.rounded', { total: money(total) })
        : null,
      receipt ? t('breakdown.openShare') : null,
    ]
      .filter((sentence) => sentence !== null)
      .join(' '),
  };
});

// A Line item's element id, for the headline of what is not assigned yet to scroll to.
const idPrefix = useId();
function lineId(index: number): string {
  return `${idPrefix}-line-${index}`;
}

function scrollToLine(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// The total in the Trip currency, when the Expense is in another one.
const conversion = computed(() => {
  const { currency } = trip.value;
  if (!converted || expense.currency === currency) {
    return null;
  }
  const found = expenseRate(expense, trip.value);
  const manual = manualRateText();
  if (!found) {
    return {
      text: t('rate.noRate'),
      manual,
      help: t('rate.missingHelp', { from: expense.currency }),
    };
  }
  const total = multiply(details.value.total, found.rate);
  return {
    manual,
    text: t('rate.converted', {
      amount: formatMoney(total, currency, locale.value, 'currency', found.provisional),
      from: expense.currency,
      rate: formatRate(found.rate, locale.value),
      to: currency,
    }),
    help: found.provisional ? t('rate.provisionalHelp', { currency }) : null,
  };
});

// The Manual rate as typed, e.g. "Manual rate: 1 USD = 4.05 PLN" or "Manual rate: zł45.00
// charged"; `null` without one.
function manualRateText(): string | null {
  const { manualRate } = expense;
  if (!manualRate) {
    return null;
  }
  if (manualRate.kind === 'rate') {
    return t('rate.manualTypedRate', {
      from: expense.currency,
      rate: formatRate(decimal(manualRate.rate), locale.value),
      to: manualRate.currency,
    });
  }
  return t('rate.manualTypedCharged', {
    amount: formatMoney(
      fromMinor(manualRate.amount, manualRate.currency),
      manualRate.currency,
      locale.value,
    ),
  });
}

// Every share's breakdown, on a Receipt; the open sheet shows the one tapped.
const breakdowns = computed(() =>
  kinded.value.kind === 'receipt' ? shareBreakdown(kinded.value.expense) : null,
);
const breakdownOpen = ref(false);
const breakdownOf = ref<string | null>(null);
const opened = computed(() => {
  const participant = everyone.value.find(({ id }) => id === breakdownOf.value);
  const breakdown = breakdowns.value?.get(breakdownOf.value ?? '');
  return participant && breakdown ? { participant, breakdown } : null;
});
useCloseOnBack(breakdownOpen);

function openBreakdown(participantId: string): void {
  breakdownOf.value = participantId;
  breakdownOpen.value = true;
}
</script>

<template>
  <div>
    <div class="card px-5 py-6 text-center">
      <p class="text-lg leading-snug font-medium text-highlighted wrap-anywhere">
        <span :class="marked('title')">{{ expense.title }}</span>
      </p>
      <p
        class="text-amount leading-none font-semibold tracking-tight text-highlighted tabular-nums"
        :class="totalMarked() ? 'mt-2' : 'mt-1'"
      >
        <span :class="totalMarked()">{{ money(details.total) }}</span>
      </p>
      <p
        v-if="other && marked('amount', 'currency')"
        class="mt-3 text-sm font-medium text-toned tabular-nums"
      >
        {{ $t('history.nowAmount', { amount: other.now }) }}
      </p>
      <template v-if="conversion">
        <p class="mt-2 font-medium tabular-nums">{{ keepApprox(conversion.text) }}</p>
        <p v-if="conversion.manual" class="text-sm text-muted tabular-nums">
          {{ conversion.manual }}
        </p>
        <p v-if="conversion.help" class="mt-1 text-sm text-warning">{{ conversion.help }}</p>
      </template>
      <!-- Who paid whom, for a Repayment: said once, here. -->
      <p
        v-if="details.repayment && details.payer && details.recipient"
        class="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1"
      >
        <span class="flex items-center gap-2">
          <ParticipantAvatar :participant="details.payer" size="sm" />
          <span class="text-highlighted">{{ details.payer.name }}</span>
          <YouBadge v-if="isYou(details.payer)" />
        </span>
        <UIcon name="i-lucide-arrow-right" class="size-4 text-muted" aria-hidden="true" />
        <span class="sr-only">{{ $t('repayment.paidTo') }}</span>
        <span class="flex items-center gap-2">
          <ParticipantAvatar :participant="details.recipient" size="sm" />
          <span class="text-highlighted">{{ details.recipient.name }}</span>
          <YouBadge v-if="isYou(details.recipient)" />
        </span>
      </p>
      <p class="mt-3 text-sm text-muted">
        {{ $t('expense.timeInZone', { time: details.when, zone: zoneName(expense.time.zone) }) }}
      </p>
      <button
        v-if="details.unassignedSummary"
        type="button"
        class="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-attention px-3.5 text-sm font-medium text-warning ring-1 ring-warning/25 transition-colors ring-inset hover:bg-attention-hover"
        @click="scrollToLine(details.unassignedSummary.lineId)"
      >
        <UIcon name="i-lucide-circle-alert" class="size-4 shrink-0" aria-hidden="true" />
        {{ keepApprox(details.unassignedSummary.text) }}
        <UIcon name="i-lucide-arrow-down" class="-me-1 size-4 shrink-0" aria-hidden="true" />
      </button>
    </div>

    <section v-if="!details.repayment" aria-labelledby="paid-by-heading">
      <h2 id="paid-by-heading" class="section-heading mt-7">
        {{ details.income ? $t('expense.receivedBy') : $t('expense.paidBy') }}
      </h2>
      <ul class="card divide-y divide-default">
        <li
          v-for="{ participant, amount, contribution, yours } in details.payers"
          :key="participant.id"
          class="flex items-center gap-3 px-4 py-3"
        >
          <ParticipantAvatar :participant="participant" size="md" />
          <span class="min-w-0 flex-1 leading-snug">
            <span class="block truncate text-highlighted">
              {{ participant.name }}
              <YouBadge v-if="yours" />
            </span>
            <span v-if="details.payers.length > 1" class="block text-sm text-muted">
              {{ contribution ? $t('contribution.label') : $t('contribution.mainPayer') }}
            </span>
          </span>
          <span class="shrink-0 font-medium text-highlighted tabular-nums">
            <span :class="markedAmount(amount, other?.paid.get(participant.id))">
              {{ money(amount) }}
            </span>
          </span>
        </li>
      </ul>
    </section>

    <section v-if="details.lineItems" aria-labelledby="line-items-heading">
      <h2 id="line-items-heading" class="section-heading mt-7">
        {{ $t('receipt.lineItems') }}
      </h2>
      <div class="card overflow-hidden">
        <ol class="divide-y divide-default">
          <li
            v-for="(line, index) in details.lineItems"
            :id="line.id"
            :key="index"
            class="flex scroll-mt-20 items-start gap-3 px-4 py-3"
          >
            <span class="min-w-0 flex-1 leading-snug">
              <span class="block text-highlighted wrap-anywhere">{{ line.name }}</span>
              <span class="mt-0.5 flex items-center gap-1 text-sm text-muted">
                <UIcon
                  v-if="line.refund"
                  name="i-lucide-undo-2"
                  class="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                {{ line.facts }}
              </span>
              <span v-if="line.discountText" class="block text-sm text-muted">
                {{ line.discountText }}
              </span>
              <span v-if="line.deposit.numerator !== 0n" class="block text-sm text-muted">
                {{ $t('receipt.depositFact', { deposit: money(line.deposit) }) }}
              </span>
              <span
                v-if="line.unassignedText"
                class="mt-0.5 flex items-center gap-1 text-sm font-medium text-warning"
              >
                <UIcon name="i-lucide-circle-alert" class="size-3.5 shrink-0" aria-hidden="true" />
                {{ line.unassignedText }}
              </span>
            </span>
            <span class="shrink-0 font-medium text-highlighted tabular-nums">
              {{ money(line.net) }}
            </span>
          </li>
        </ol>
        <!-- What the Receipt comes to, apart from its Line items. -->
        <dl
          v-if="details.discount || details.deposits || details.refunds"
          class="border-t border-default bg-elevated/40 px-4 py-2 tabular-nums dark:bg-elevated/70"
        >
          <div class="flex justify-between gap-3 py-1 text-sm">
            <dt class="text-muted">{{ $t('receipt.subtotal') }}</dt>
            <dd class="shrink-0">{{ money(details.subtotal) }}</dd>
          </div>
          <div v-if="details.discount" class="flex justify-between gap-3 py-1 text-sm">
            <dt class="text-muted">{{ $t('receipt.receiptDiscount') }}</dt>
            <dd class="shrink-0">{{ details.discount }}</dd>
          </div>
          <div v-if="details.deposits" class="flex justify-between gap-3 py-1 text-sm">
            <dt class="text-muted">{{ $t('receipt.deposits') }}</dt>
            <dd class="shrink-0">{{ money(details.deposits) }}</dd>
          </div>
          <div v-if="details.refunds" class="flex justify-between gap-3 py-1 text-sm">
            <dt class="text-muted">{{ $t('breakdown.part.depositRefunds') }}</dt>
            <dd class="shrink-0">{{ money(details.refunds) }}</dd>
          </div>
          <div
            class="mt-1 flex justify-between gap-3 border-t border-default pt-2 dark:border-accented pb-1 font-semibold text-highlighted"
          >
            <dt>{{ $t('receipt.total') }}</dt>
            <dd class="shrink-0">{{ money(details.total) }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section v-if="!details.repayment" aria-labelledby="for-whom-heading">
      <h2 id="for-whom-heading" class="section-heading mt-7">
        {{ details.lineItems ? $t('receipt.shares') : $t('expense.forWhomEven') }}
      </h2>
      <ul class="card divide-y divide-default overflow-hidden">
        <li
          v-for="{ participant, share, yours, unassignedHere } in details.shares"
          :key="participant.id"
        >
          <component
            :is="breakdowns ? 'button' : 'div'"
            :type="breakdowns ? 'button' : undefined"
            :aria-haspopup="breakdowns ? 'dialog' : undefined"
            :class="breakdowns ? 'card-row' : 'flex w-full items-center gap-3 px-4 py-3 text-start'"
            @click="breakdowns && openBreakdown(participant.id)"
          >
            <ParticipantAvatar :participant="participant" size="md" />
            <span class="min-w-0 flex-1 leading-snug">
              <span class="block truncate text-highlighted">
                {{ participant.name }}
                <YouBadge v-if="yours" />
              </span>
              <span v-if="unassignedHere && details.unassigned" class="block text-sm text-warning">
                {{
                  keepApprox(
                    `${$t('receipt.includesUnassigned', { amount: money(details.unassigned) })}, ${$t('receipt.forNow')}`,
                  )
                }}
              </span>
            </span>
            <span class="shrink-0 font-medium text-highlighted tabular-nums">
              <span :class="markedAmount(share, other?.shares.get(participant.id))">
                {{ money(share) }}
              </span>
            </span>
          </component>
        </li>
      </ul>
      <p v-if="details.footnote" class="mt-2 px-4 text-sm text-muted">
        {{ details.footnote }}
      </p>
    </section>

    <ShareBreakdownSheet
      v-if="opened"
      v-model:open="breakdownOpen"
      :participant="opened.participant"
      :breakdown="opened.breakdown"
      :currency="expense.currency"
      :you="you?.id"
      :context="expense.title"
    />
  </div>
</template>
