import { fromMinor, parseMoney } from '@osi/owe-yeah-domain';
import type { MaybeRefOrGetter, Ref } from 'vue';

/**
 * What a money field shows (`AmountInput`, `MoneyInput`): what was typed while it has focus,
 * and otherwise the amount as the app writes it ("32,000", "20.00"), when what was typed reads
 * as money in `currency`. Display only: the field's value stays what was typed, as
 * `parseAmount` takes the last separator for the decimal point and would read "32,000" back as
 * 32. Bind `onFocus` and `onBlur` to the field.
 */
export function useMoneyDisplay(typed: Ref<string>, currency: MaybeRefOrGetter<string>) {
  const { locale } = useI18n();
  const focused = ref(false);
  const shown = computed(() => {
    if (focused.value) {
      return typed.value;
    }
    const code = toValue(currency);
    const minor = parseMoney(typed.value, code);
    return minor === null
      ? typed.value
      : formatMoney(fromMinor(minor, code), code, locale.value, 'number');
  });

  // The typed text goes into the field at once, not on the next render, and is selected, so
  // what is typed next replaces the amount, as on a calculator. Swapping the text drops any
  // selection or caret the focus came with (Chromium's `select()` focuses before it selects),
  // so the field selects it all itself.
  function onFocus(event: FocusEvent): void {
    focused.value = true;
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || typed.value === '') {
      return;
    }
    field.value = typed.value;
    field.select();
  }
  function onBlur(): void {
    focused.value = false;
  }

  return { shown, onFocus, onBlur };
}
