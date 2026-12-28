import { rational } from '@osi/owe-yeah-domain';
import type { Participant, Rational } from '@osi/owe-yeah-domain';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import type { VueWrapper } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import TillList from '../../app/components/TillList.vue';
import { draftLineItem } from '../../app/utils/expense-draft';
import type { DraftLineItem } from '../../app/utils/expense-draft';
import { withOpenTrip } from './open-trip';

const participants: Array<Participant> = [
  { id: '019a2b3c-4d5e-7f00-8a1b-000000000001', name: 'Kasia' },
  { id: '019a2b3c-4d5e-7f00-8a1b-000000000002', name: 'Ania' },
];

// A line on the Receipt marks you; it isn't known who you are here.
const openTrip = withOpenTrip({ you: ref(null) });

/**
 * The Till list as the Receipt form holds it, with `lines` on it and what their unassigned
 * values come to after the Receipt discount, and its `pending` flag and name to read.
 */
async function tillList(
  lines: Array<DraftLineItem> = [],
  unassignedAfter: ReadonlyMap<string, Rational> | null = null,
): Promise<{ wrapper: VueWrapper; pending: () => boolean; pendingName: () => string }> {
  const pending = ref(false);
  const pendingName = ref('');
  const lineItems = ref<Array<DraftLineItem>>(lines);
  const wrapper = await mountSuspended(
    defineComponent({
      setup: () => () =>
        h(TillList, {
          participants,
          currency: 'EUR',
          unassignedAfter,
          modelValue: lineItems.value,
          'onUpdate:modelValue': (value: Array<DraftLineItem>) => (lineItems.value = value),
          pending: pending.value,
          'onUpdate:pending': (value: boolean) => (pending.value = value),
          pendingName: pendingName.value,
          'onUpdate:pendingName': (value: string) => (pendingName.value = value),
        }),
    }),
    openTrip,
  );
  return { wrapper, pending: () => pending.value, pendingName: () => pendingName.value };
}

async function click(wrapper: VueWrapper, label: string): Promise<void> {
  const button = wrapper.findAll('button').find((b) => b.text() === label);
  if (!button) {
    throw new Error(`No "${label}" button`);
  }
  await button.trigger('click');
}

const input = (wrapper: VueWrapper, label: string) =>
  wrapper.find<HTMLInputElement>(`input[aria-label="${label}"]`);

// `FactLines` joins the facts with no-break spaces.
const read = (text: string) => text.replaceAll(/\s+/g, ' ');

const nobody = (name: string, price: string) =>
  draftLineItem({ name, price, quantity: 1, split: { mode: 'even', participantIds: [] } });

describe('TillList', () => {
  it('keeps typed goods pending while the Deposit refund form opens', async () => {
    const { wrapper, pending } = await tillList();
    await click(wrapper, 'Add a Line item');
    await input(wrapper, 'New Line item name').setValue('Mineral water');
    expect(pending()).toBe(true);

    await click(wrapper, 'Add a Deposit refund');

    expect(pending()).toBe(true);
    expect(input(wrapper, 'New Line item name').element.value).toBe('Mineral water');
  });

  it('keeps a typed Deposit refund pending while the goods form opens', async () => {
    const { wrapper, pending } = await tillList();
    await click(wrapper, 'Add a Deposit refund');
    await input(wrapper, 'Deposit refund amount').setValue('1');

    await click(wrapper, 'Add a Line item');

    expect(pending()).toBe(true);
    expect(input(wrapper, 'Deposit refund amount').exists()).toBe(true);
  });

  it('keeps goods with only a Deposit per unit typed pending', async () => {
    const { wrapper, pending } = await tillList();
    await click(wrapper, 'Add a Line item');
    const extras = wrapper.findAll('button').find((b) => b.text().startsWith('Line discount'));
    await extras!.trigger('click');
    await input(wrapper, 'New Line item Deposit per unit').setValue('0,25');

    await click(wrapper, 'Add a Deposit refund');

    expect(pending()).toBe(true);
    expect(input(wrapper, 'New Line item Deposit per unit').exists()).toBe(true);
  });

  it('names the pending goods once they have a name', async () => {
    const { wrapper, pendingName } = await tillList();
    await click(wrapper, 'Add a Line item');
    await input(wrapper, 'New Line item unit price').setValue('2,49');
    expect(pendingName()).toBe('');

    await input(wrapper, 'New Line item name').setValue(' Tomatoes ');

    expect(pendingName()).toBe('Tomatoes');
  });

  it('folds an empty add form when the other one opens', async () => {
    const { wrapper } = await tillList();
    await click(wrapper, 'Add a Line item');

    await click(wrapper, 'Add a Deposit refund');

    expect(input(wrapper, 'New Line item name').exists()).toBe(false);
  });

  it('clears what was typed on Discard', async () => {
    const { wrapper, pending } = await tillList();
    await click(wrapper, 'Add a Line item');
    await input(wrapper, 'New Line item name').setValue('Mineral water');

    await click(wrapper, 'Discard');
    expect(pending()).toBe(false);
    await click(wrapper, 'Add a Line item');

    expect(input(wrapper, 'New Line item name').element.value).toBe('');
  });

  it('adds the Line item on Enter, but not on the Enter that picks an IME suggestion', async () => {
    const { wrapper } = await tillList();
    await click(wrapper, 'Add a Line item');
    const name = input(wrapper, 'New Line item name');
    await name.setValue('水');
    await input(wrapper, 'New Line item unit price').setValue('2');

    await name.trigger('keydown', { key: 'Enter', isComposing: true });
    expect(name.element.value).toBe('水');
    expect(wrapper.text()).not.toContain('水');

    await name.trigger('keydown', { key: 'Enter' });
    expect(name.element.value).toBe('');
    expect(wrapper.text()).toContain('水');
  });

  it('says on each unassigned line what it comes to after the Receipt discount', async () => {
    const lines = [nobody('Bread', '10'), nobody('Cheese', '30')];
    const after = new Map(lines.map(({ key }, index) => [key, rational([9n, 27n][index]!)]));

    const { wrapper } = await tillList(lines, after);

    expect(wrapper.text()).toContain('€10.00 not assigned yet (€9.00 after the Receipt discount)');
    expect(wrapper.text()).toContain('€30.00 not assigned yet (€27.00 after the Receipt discount)');
  });

  it('says one figure for unassigned units, what they come to after the Receipt discount', async () => {
    const everyone = { mode: 'even' as const, participantIds: participants.map(({ id }) => id) };
    const units = (after: boolean) => {
      const line = draftLineItem({
        name: 'Ice cream',
        price: '1,50',
        quantity: 4,
        split: { mode: 'units', parts: [{ participantId: participants[0]!.id, units: 3 }] },
      });
      // A second line, so neither opens by itself.
      const other = draftLineItem({ name: 'Bread', price: '1', quantity: 1, split: everyone });
      return {
        lines: [line, other],
        after: after ? new Map([[line.key, rational(140n, 100n)]]) : null,
      };
    };

    const discounted = units(true);
    const { wrapper } = await tillList(discounted.lines, discounted.after);
    expect(read(wrapper.text())).toContain(
      '1 of 4 units unassigned · €1.40 after the Receipt discount',
    );

    const plain = units(false);
    const { wrapper: without } = await tillList(plain.lines, plain.after);
    expect(read(without.text())).toContain('1 of 4 units unassigned · €1.50');
  });
});
