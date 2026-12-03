import { fromMinor, parseMoney } from '@osi/owe-yeah-domain';
import type { MaybeRefOrGetter, Ref } from 'vue';

/**
 * What a money field shows (`AmountInput`, `MoneyInput`): what was typed while it has focus
 * (`focused`, set from its focus and blur), and otherwise the amount as the app writes it
 * ("32,000", "20.00"), when what was typed reads as money in `currency`. Display only: the
 * field's value stays what was typed, as `parseAmount` takes the last separator for the
 * decimal point and would read "32,000" back as 32.
 */
export function useMoneyDisplay(typed: Ref<string>, currency: MaybeRefOrGetter<string>) {
  const { locale } = useI18n();
  const focused = ref(false);
  const shown = computed(() => {
    if (focused.value) return typed.value;
    const code = toValue(currency);
    const minor = parseMoney(typed.value, code);
    return minor === null
      ? typed.value
      : formatMoney(fromMinor(minor, code), code, locale.value, 'number');
  });
  return { focused, shown };
}
