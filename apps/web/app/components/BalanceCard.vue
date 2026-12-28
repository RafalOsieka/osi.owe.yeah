<script setup lang="ts">
import { absolute } from '@osi/owe-yeah-domain';
import type { ParticipantBalance, Rational } from '@osi/owe-yeah-domain';

// Your balance, first on the Balances tab: "You're owed X" (green), "You owe X" (red) or
// "You're even" (neutral), told by the icon (← owing, → owed, as the bars below point), over
// what you paid, your Share and your Repayments (`useBalanceSummary`). The balance shown is the rounded one
// settling up uses, so a fraction of a cent left over by an Even split doesn't read as owing.
// While it isn't known who you are it shows the Trip total instead. The default slot sits under
// a line at the bottom, for what settles it.
const { balance, total, currency } = defineProps<{
  /** Your balance, or `null` when it isn't known who you are. */
  balance: ParticipantBalance | null;
  total: Rational;
  currency: string;
}>();

const { t, locale } = useI18n();
const summary = useBalanceSummary();

const money = (amount: Rational) => formatMoney(amount, currency, locale.value);

const tones = {
  owed: { icon: 'i-lucide-arrow-right', chip: 'bg-success/12 text-success' },
  owe: { icon: 'i-lucide-arrow-left', chip: 'bg-error/12 text-error' },
  even: { icon: 'i-lucide-equal', chip: 'bg-elevated text-muted' },
  total: { icon: 'i-lucide-wallet', chip: 'bg-primary/12 text-primary' },
};

const card = computed(() => {
  if (!balance) {
    return { ...tones.total, label: t('balances.tripTotal'), amount: money(total), sub: [] };
  }
  const sign = shownSign(balance.rounded, currency);
  const amount = money(absolute(balance.rounded));
  const sub = summary(balance, currency);
  if (sign > 0) {
    return { ...tones.owed, label: t('balances.owed'), amount, sub };
  }
  if (sign < 0) {
    return { ...tones.owe, label: t('balances.owe'), amount, sub };
  }
  return { ...tones.even, label: t('balances.even'), amount: '', sub };
});
</script>

<template>
  <section class="card overflow-hidden p-5">
    <h2 class="flex items-center gap-2 text-sm font-medium text-toned">
      <span class="grid size-6 place-items-center rounded-full" :class="card.chip">
        <UIcon :name="card.icon" class="size-3.5" />
      </span>
      {{ card.label }}
    </h2>
    <p
      v-if="card.amount"
      class="mt-3 text-amount leading-none font-semibold tracking-tight text-highlighted tabular-nums"
    >
      {{ card.amount }}
    </p>
    <FactLines
      v-if="card.sub.length > 0"
      :lines="card.sub"
      class="mt-3 text-sm text-muted tabular-nums"
    />
    <div v-if="$slots.default" class="-mx-5 mt-5 -mb-5 border-t border-default">
      <slot />
    </div>
  </section>
</template>
