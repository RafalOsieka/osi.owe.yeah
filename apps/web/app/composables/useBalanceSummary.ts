import { compare, shareOfSpending } from '@osi/owe-yeah-domain';
import type { ParticipantBalance, Rational } from '@osi/owe-yeah-domain';

/**
 * The muted lines under your balance, as lines of facts to join with " · ": what you paid
 * towards Expenses and your Share of spending ("You paid €48.00 · your Share €24.00"), then, on
 * a line of their own, the Repayments you made and received, each only when not zero. The
 * share shown is what is left once the rounded balance is taken from the rest, so the lines add
 * up, with "≈" while it differs from the exact one. Each fact is shown whole (`FactLines`).
 */
export function useBalanceSummary() {
  const { t, locale } = useI18n();

  return (balance: ParticipantBalance, currency: string): Array<Array<string>> => {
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
    const repayments = [
      ...(repaymentsMade.amount.numerator !== 0n
        ? [t('balances.repaymentsMade', { amount: money(repaymentsMade.amount) })]
        : []),
      ...(repaymentsReceived.amount.numerator !== 0n
        ? [t('balances.repaymentsReceived', { amount: money(repaymentsReceived.amount) })]
        : []),
    ];
    return [
      [
        t('balances.youPaid', { amount: money(paidForExpenses.amount) }),
        t('balances.yourShare', { amount: share }),
      ],
      ...(repayments.length > 0 ? [repayments] : []),
    ];
  };
}
