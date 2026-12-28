<script setup lang="ts">
import { MAX_UNITS, lineItemShares, minorUnits, newLineItemSplit } from '@osi/owe-yeah-domain';
import type { Participant, Rational } from '@osi/owe-yeah-domain';
import { draftLineItem, noDiscount, readLineItem } from '~/utils/expense-draft';
import type { DraftLineItem, LineItemReason } from '~/utils/expense-draft';

// A Receipt's Line items as the Till list enters them, at the till, as one card under its
// heading: one line after the other, each opened in place to edit it (one at a time, `openKey`),
// then the add forms, each folded into a row until tapped: one for goods, shaped as an open
// Line item (its header "New Line item" with the line's total, the optional Line discount and
// Deposit per unit folded until wanted, and its footer, Discard then Add Line item, weighted as
// an open line's), and one for a Deposit refund. An open add form is a pending line, tinted,
// showing the split it will get and saying it isn't on the Receipt until it is added (or
// discarded, which clears it); `pending` tells the form while either has something typed, and
// `pendingName` the goods' name, if typed, for the form to name what is pending. Such a form
// stays open when the other one opens. Whatever the slot holds
// (the Receipt's sums) closes the card. New goods copy the previous goods' split when it was
// Even, and otherwise start Even across all Participants; a Deposit refund always starts Even
// across all Participants.
const {
  participants,
  currency,
  unassignedAfter = null,
} = defineProps<{
  participants: ReadonlyArray<Participant>;
  currency: string;
  /**
   * What each line's unassigned value comes to after the Receipt discount, by its key
   * (`TillLine`'s `after`); `null` without a Receipt discount.
   */
  unassignedAfter?: ReadonlyMap<string, Rational> | null;
}>();
const lineItems = defineModel<Array<DraftLineItem>>({ required: true });
/** The key of the line open for editing; `null` while none is. */
const openKey = defineModel<string | null>('openKey', { default: null });
/** Whether an add form holds a line that isn't on the Receipt yet. */
const pending = defineModel<boolean>('pending', { default: false });
/** The name typed for pending goods; empty while there is none. */
const pendingName = defineModel<string>('pendingName', { default: '' });

const { t, locale } = useI18n();
const { lineItemReason } = useDraftReasons();
const splitText = useSplitText();

// A Receipt just itemised opens on its one line, the amount carried over, as the thing to edit.
if (openKey.value === null && lineItems.value.length === 1) {
  openKey.value = lineItems.value[0]!.key;
}

const everyone = () => participants.map(({ id }) => id);

/**
 * Why a Line item about to be added can't be (`readLineItem`), as the add forms say it: an
 * amount it can't read asks for one in the currency's decimals; `null` when it can be added.
 */
function addRefusal(line: DraftLineItem): string | null {
  const [reason]: Array<LineItemReason> = readLineItem(line, currency).reasons;
  if (!reason) {
    return null;
  }
  if (reason.field !== 'price' && reason.field !== 'amount') {
    return lineItemReason(reason);
  }
  const decimals = minorUnits(currency);
  return t('expense.amountInvalid', { decimals }, decimals);
}

const blankGoods = () => ({
  name: '',
  price: '',
  quantity: 1,
  discount: noDiscount(),
  deposit: '',
});
const adding = reactive(blankGoods());
const addError = ref<string | null>(null);
// The Line discount and Deposit per unit, folded as on an open Line item.
const extrasOpen = ref(false);
const extrasId = useId();

const priceInput = useTemplateRef('price');

// The split new goods get, shown before they are added.
const goodsSplit = computed(() =>
  newLineItemSplit(
    lineItems.value.filter(({ refund }) => !refund),
    everyone(),
  ),
);

// The goods as they would be added.
const goodsLine = () =>
  draftLineItem({
    name: adding.name.trim(),
    price: adding.price,
    quantity: adding.quantity,
    discount: { ...adding.discount },
    deposit: adding.deposit.trim(),
    split: goodsSplit.value,
  });

// What the goods being typed come to, as an open Line item's header says it; `null` while they
// can't be read.
const draftTotal = computed(() => {
  const item = readLineItem(goodsLine(), currency).lineItem;
  return item && formatMoney(lineItemShares(item, currency).net, currency, locale.value);
});

const refundAmount = ref('');
const refundError = ref<string | null>(null);

type AddForm = 'goods' | 'refund';
// Whether each add form holds a line that isn't on the Receipt yet.
const typed = computed<Record<AddForm, boolean>>(() => ({
  goods: [adding.name, adding.price, adding.discount.value, adding.deposit].some(
    (field) => field.trim() !== '',
  ),
  refund: refundAmount.value.trim() !== '',
}));
watchEffect(() => {
  pending.value = typed.value.goods || typed.value.refund;
  pendingName.value = typed.value.goods ? adding.name.trim() : '';
});

// Which add forms are open. Each stays folded into one row until tapped, so the Receipt leads;
// opening one folds the other unless it holds something typed. The goods form opens on its
// price, as the till prints it.
const open = reactive<Record<AddForm, boolean>>({ goods: false, refund: false });
async function compose(form: AddForm): Promise<void> {
  const other = form === 'goods' ? 'refund' : 'goods';
  if (!typed.value[other]) {
    discard(other);
  }
  open[form] = true;
  await nextTick();
  if (form === 'goods') {
    priceInput.value?.focus();
  }
}

// Folds an add form and clears what was typed in it.
function discard(form: AddForm): void {
  open[form] = false;
  if (form === 'goods') {
    Object.assign(adding, blankGoods());
    addError.value = null;
    extrasOpen.value = false;
  } else {
    refundAmount.value = '';
    refundError.value = null;
  }
}

function add(): void {
  const line = goodsLine();
  addError.value = addRefusal(line);
  if (addError.value) {
    return;
  }
  lineItems.value = [...lineItems.value, line];
  Object.assign(adding, blankGoods());
  priceInput.value?.focus();
}

function addRefund(): void {
  const line = draftLineItem({
    name: '',
    price: refundAmount.value,
    quantity: 1,
    refund: true,
    split: { mode: 'even', participantIds: everyone() },
  });
  refundError.value = addRefusal(line);
  if (refundError.value) {
    return;
  }
  lineItems.value = [...lineItems.value, line];
  refundAmount.value = '';
}

// Enter in an add form adds its line rather than saving the Expense, and the keyboard's action
// key says so ("next"). The Enter that picks an IME's suggestion (Japanese, Chinese, Korean) is
// still typing, so it adds nothing; Safari tells that one only by its key code.
function onEnter(event: KeyboardEvent, addLine: () => void): void {
  event.preventDefault();
  if (event.isComposing || event.keyCode === 229) {
    return;
  }
  addLine();
}

function replace(index: number, line: DraftLineItem): void {
  lineItems.value = lineItems.value.with(index, line);
}

function move(index: number, by: -1 | 1): void {
  const moved = [...lineItems.value];
  const [line] = moved.splice(index, 1);
  moved.splice(index + by, 0, line!);
  lineItems.value = moved;
}

function remove(index: number): void {
  lineItems.value = lineItems.value.toSpliced(index, 1);
}

// The neutral draft tint of a pending line, so it can't pass for one on the Receipt.
const pendingRow =
  'space-y-3 border-t border-default bg-elevated/70 px-4 pt-3 pb-4 dark:bg-elevated';
// A folded add form.
const addRow = 'card-row border-t border-default font-medium text-primary';
</script>

<template>
  <section aria-labelledby="till-list-heading">
    <h2 id="till-list-heading" class="section-heading">
      {{ $t('receipt.lineItems') }}
    </h2>
    <div class="card overflow-hidden">
      <ol v-if="lineItems.length > 0" class="divide-y divide-default">
        <TillLine
          v-for="(line, index) in lineItems"
          :key="line.key"
          :line="line"
          :open="openKey === line.key"
          :participants="participants"
          :currency="currency"
          :after="unassignedAfter?.get(line.key) ?? null"
          :position="index + 1"
          :first="index === 0"
          :last="index === lineItems.length - 1"
          @update:line="replace(index, $event)"
          @update:open="openKey = $event ? line.key : null"
          @move="move(index, $event)"
          @remove="remove(index)"
        />
      </ol>

      <button
        v-if="!open.goods"
        type="button"
        :class="[addRow, { 'border-t-0': lineItems.length === 0 }]"
        @click="compose('goods')"
      >
        <span
          class="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 dark:ring-1 dark:ring-primary/25 dark:ring-inset"
        >
          <UIcon name="i-lucide-plus" class="size-4" />
        </span>
        {{ $t('receipt.addLineItem') }}
      </button>
      <div
        v-else
        role="group"
        :aria-label="$t('receipt.addLineItem')"
        :class="[pendingRow, { 'border-t-0': lineItems.length === 0 }]"
      >
        <!-- Headed as an open Line item: its name, then the total it would add. -->
        <div class="flex items-start justify-between gap-3 leading-snug">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">{{ $t('receipt.newLineItem') }}</p>
            <p class="mt-0.5 text-sm text-muted">
              {{ splitText(goodsSplit, participants, { currency }) }}
            </p>
          </div>
          <p class="shrink-0 font-semibold text-highlighted tabular-nums">
            {{ draftTotal ?? '–' }}
          </p>
        </div>
        <UFormField :label="$t('receipt.name')">
          <UInput
            v-model="adding.name"
            :placeholder="$t('receipt.namePlaceholder')"
            :aria-label="$t('receipt.newName')"
            class="w-full"
            enterkeyhint="next"
            @keydown.enter="onEnter($event, add)"
          />
        </UFormField>
        <div class="flex gap-2">
          <UFormField :label="$t('receipt.unitPrice')" class="min-w-0 flex-1">
            <MoneyInput
              ref="price"
              v-model="adding.price"
              :currency="currency"
              :aria-label="$t('receipt.newUnitPrice')"
              :color="addError ? 'error' : undefined"
              class="w-full"
              enterkeyhint="next"
              @keydown.enter="onEnter($event, add)"
            />
          </UFormField>
          <UFormField
            :label="$t('receipt.quantity')"
            class="w-36 shrink-0"
            :ui="{ labelWrapper: 'justify-start' }"
          >
            <template #hint>
              <HelpTip :label="$t('receipt.quantity')" :text="$t('receipt.weighedHelp')" />
            </template>
            <UInputNumber
              v-model="adding.quantity"
              :min="1"
              :max="MAX_UNITS"
              :increment="{ color: 'neutral', class: 'disabled:opacity-30' }"
              :decrement="{ color: 'neutral', class: 'disabled:opacity-30' }"
              :aria-label="$t('receipt.newQuantity')"
              :ui="{ base: 'h-11' }"
            />
          </UFormField>
        </div>
        <button
          type="button"
          class="flex min-h-11 w-full cursor-pointer items-center gap-2 border-t border-default text-start text-sm font-medium text-default"
          :aria-expanded="extrasOpen"
          :aria-controls="extrasId"
          @click="extrasOpen = !extrasOpen"
        >
          <span class="flex-1">{{ $t('receipt.extras') }}</span>
          <span class="font-normal text-muted">{{ $t('form.optional') }}</span>
          <UIcon
            name="i-lucide-chevron-down"
            class="size-4 text-dimmed transition-transform"
            :class="{ 'rotate-180': extrasOpen }"
          />
        </button>
        <div v-if="extrasOpen" :id="extrasId" class="-mt-1 space-y-3">
          <DiscountField
            v-model="adding.discount"
            :label="$t('receipt.lineDiscount')"
            :currency="currency"
            :help="adding.quantity > 1 ? $t('receipt.perUnitDiscountHelp') : undefined"
            :optional="false"
          />
          <UFormField :label="$t('receipt.depositPerUnit')" :ui="{ labelWrapper: 'justify-start' }">
            <template #hint>
              <HelpTip :label="$t('receipt.depositPerUnit')" :text="$t('receipt.depositHelp')" />
            </template>
            <!-- In the Line discount's column: as wide as its field beside the €/% control. -->
            <div class="flex gap-2">
              <MoneyInput
                v-model="adding.deposit"
                :currency="currency"
                :aria-label="$t('receipt.newDeposit')"
                class="min-w-0 flex-1"
                enterkeyhint="next"
                @keydown.enter="onEnter($event, add)"
              />
              <span class="w-32 shrink-0" aria-hidden="true" />
            </div>
          </UFormField>
        </div>
        <p v-if="addError" class="text-sm text-error">{{ addError }}</p>
        <p class="flex gap-2 text-sm text-muted">
          <UIcon name="i-lucide-info" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {{ $t('receipt.pendingHelp') }}
        </p>
        <div class="border-t border-default pt-3">
          <div class="-ms-2 flex items-center gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              :label="$t('receipt.closeAdding')"
              class="font-normal"
              @click="discard('goods')"
            />
            <UButton :label="$t('receipt.addLine')" class="ms-auto" @click="add" />
          </div>
        </div>
      </div>

      <button v-if="!open.refund" type="button" :class="addRow" @click="compose('refund')">
        <span
          class="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 dark:ring-1 dark:ring-primary/25 dark:ring-inset"
        >
          <UIcon name="i-lucide-undo-2" class="size-4" />
        </span>
        {{ $t('receipt.addDepositRefund') }}
      </button>
      <div v-else role="group" :aria-label="$t('receipt.addDepositRefund')" :class="pendingRow">
        <div class="flex items-center justify-between">
          <div class="min-w-0">
            <p class="font-semibold text-highlighted">{{ $t('receipt.depositRefund') }}</p>
            <p class="text-sm text-muted">
              {{ splitText({ mode: 'even', participantIds: everyone() }, participants) }}
            </p>
          </div>
          <UButton
            color="neutral"
            variant="link"
            :label="$t('receipt.closeAdding')"
            class="-me-3"
            @click="discard('refund')"
          />
        </div>
        <UFormField :label="$t('receipt.refundAmount')">
          <MoneyInput
            v-model="refundAmount"
            :currency="currency"
            :aria-label="$t('receipt.newRefundAmount')"
            :color="refundError ? 'error' : undefined"
            class="w-full"
            enterkeyhint="next"
            @keydown.enter="onEnter($event, addRefund)"
          />
        </UFormField>
        <p v-if="refundError" class="text-sm text-error">{{ refundError }}</p>
        <UButton :label="$t('receipt.addRefund')" block @click="addRefund" />
        <p class="text-center text-sm text-muted">{{ $t('receipt.pendingHelp') }}</p>
      </div>

      <div v-if="$slots.default" class="border-t border-default p-4">
        <slot />
      </div>
    </div>
  </section>
</template>
