import {
  compare,
  shareOfSpending,
  type ParticipantBalance,
  type Rational,
} from '@osi/owe-yeah-domain';

/**
 * The muted line under your balance, e.g. "You paid €48.00 · your share €24.00": what you paid
 * towards Expenses and your Share of spending, and the Repayments you made (beside what you
 * paid) and received (after your share), each only when not zero. The share shown is what is
 * left once the rounded balance is taken from the rest, so the line adds up, with "≈" while it
 * differs from the exact one. Each segment is kept whole (no-break spaces) when the line wraps.
 */
export function useBalanceSummary() {
  const { t, locale } = useI18n();

  return (balance: ParticipantBalance, currency: string): string => {
    const money = (amount: Rational) => formatMoney(amount, currency, locale.value);
    const { paidForExpenses, repaymentsMade, repaymentsReceived } = balance;
    const { exact, shown } = shareOfSpending(balance);
    const share = formatMoney(
      shown,
      currency,
      locale.value,
      'currency',
      compare(shown, exact) !== 0,
    );
    return [
      t('balances.youPaid', { amount: money(paidForExpenses.amount) }),
      ...(repaymentsMade.amount.numerator !== 0n
        ? [t('balances.youRepaid', { amount: money(repaymentsMade.amount) })]
        : []),
      t('balances.yourShare', { amount: share }),
      ...(repaymentsReceived.amount.numerator !== 0n
        ? [t('balances.repaidToYou', { amount: money(repaymentsReceived.amount) })]
        : []),
    ]
      .map((segment) => segment.replaceAll(' ', '\u00a0'))
      .join(' · ');
  };
}
