<script setup lang="ts">
import type { Discount } from '@osi/owe-yeah-domain';
import type { DraftDiscount } from '~/utils/expense-draft';

// A Line or Receipt discount as typed: its value, marked like every money input (or "%"), and
// beside it whether that is an amount in the currency or a percentage. Empty means no discount, so
// the field is marked optional; `help` says more under it. `error` says why it can't be used,
// if it can't; the form reads and checks it. In a sum (`effect` given, the Receipt's summary) its
// label reads as one of the sum's parts, muted, and what it takes off ("−€1.90") stands at the
// end of the label row, in the sum's column, in place of "Optional" once there is a discount.
const {
  label,
  currency,
  help = undefined,
  optional = true,
  error = null,
  effect = undefined,
} = defineProps<{
  label: string;
  currency: string;
  help?: string;
  /** Marks the field optional; off where its section says so already. */
  optional?: boolean;
  error?: string | null;
  /** What the discount comes to in a sum, signed; `null` there while there is none. */
  effect?: string | null;
}>();
const discount = defineModel<DraftDiscount>({ required: true });

const { locale } = useI18n();

const kinds = computed(() =>
  (['amount', 'percent'] as const satisfies ReadonlyArray<Discount['kind']>).map((value) => ({
    value,
    label: value === 'amount' ? currencySymbol(currency, locale.value).text : '%',
  })),
);
const kind = computed({
  get: () => discount.value.kind,
  set: (value: Discount['kind']) => (discount.value = { ...discount.value, kind: value }),
});
</script>

<template>
  <UFormField
    :label="label"
    :hint="effect ?? (optional ? $t('form.optional') : undefined)"
    :help="help"
    :error="error ?? undefined"
    :ui="
      effect === undefined
        ? undefined
        : {
            label: 'font-normal text-muted',
            hint: effect ? 'text-default tabular-nums' : undefined,
          }
    "
  >
    <div class="flex gap-2">
      <MoneyInput
        :model-value="discount.value"
        :currency="currency"
        :percent="discount.kind === 'percent'"
        :color="error ? 'error' : undefined"
        class="min-w-0 flex-1"
        @update:model-value="discount = { ...discount, value: $event }"
      />
      <SegmentedControl
        v-model="kind"
        :options="kinds"
        :label="$t('receipt.discountKind', { label })"
        class="w-32 shrink-0"
      />
    </div>
  </UFormField>
</template>
