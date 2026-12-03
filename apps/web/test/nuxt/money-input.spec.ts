import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import MoneyInput from '../../app/components/MoneyInput.vue';

/** A money field holding `typed`, with what its model holds to read. */
async function moneyInput(typed: string, props: { currency?: string; percent?: boolean } = {}) {
  const value = ref(typed);
  const wrapper = await mountSuspended(
    defineComponent({
      setup: () => () =>
        h(MoneyInput, {
          currency: 'HUF',
          ...props,
          modelValue: value.value,
          'onUpdate:modelValue': (next: string) => (value.value = next),
        }),
    }),
  );
  return { input: wrapper.find<HTMLInputElement>('input'), value: () => value.value };
}

describe('MoneyInput', () => {
  it('shows the amount formatted out of focus and what was typed while it is edited', async () => {
    const { input, value } = await moneyInput('32000');
    expect(input.element.value).toBe('32,000');

    await input.trigger('focus');
    expect(input.element.value).toBe('32000');

    await input.setValue('32500');
    await input.trigger('blur');
    expect(input.element.value).toBe('32,500');
    // The model keeps what was typed; the formatted value is never read back.
    expect(value()).toBe('32500');
  });

  it('swaps in what was typed as it is focused, selected, so typing replaces the amount', async () => {
    const { input } = await moneyInput('10', { currency: 'EUR' });
    expect(input.element.value).toBe('10.00');

    // No render in between: typing can follow the focus at once.
    input.element.dispatchEvent(new FocusEvent('focus'));
    expect(input.element.value).toBe('10');
    expect([input.element.selectionStart, input.element.selectionEnd]).toEqual([0, 2]);
  });

  it('leaves what it can not read, and a percentage, as typed', async () => {
    // More decimals than the currency has.
    const { input: unreadable } = await moneyInput('1.005');
    expect(unreadable.element.value).toBe('1.005');

    const { input: percent } = await moneyInput('12.5', { percent: true });
    expect(percent.element.value).toBe('12.5');
  });
});
