<script setup lang="ts">
import { roundMoney } from '@osi/owe-yeah-domain';
import type { Participant, SuggestedRepayment } from '@osi/owe-yeah-domain';
import type { VNode } from 'vue';

// Suggested Repayments, one settlement row each wherever they show: the avatars (a second one
// overlapping the first, cut out by a ring in the card colour), who pays whom with an arrow
// ("Kasia → Marta"; "You → Kasia" and "Marek → you" from your side, with the other's avatar)
// and the amount trailing right; under them, in line with the names, Record Repayment, which
// opens the Repayment form filled with it, then the `action` slot (a labelled button, e.g.
// Remind). Record Repayment is solid only on what you pay, your own to-do, and tinted
// otherwise, and small (`compact`) where the suggestions are someone else's. Without
// `recordable` (a Trip seen read-only), there is no Record Repayment. The suggestion `highlight`
// names (`payerId→recipientId`, as `suggestionKey` writes it), e.g. the one a tapped Reminder
// is about, is marked and scrolled to. Bare rows: the caller puts them on a card.
const {
  suggestions,
  participants,
  tripId,
  currency,
  you = null,
  highlight = null,
  recordable = true,
  compact = false,
} = defineProps<{
  suggestions: ReadonlyArray<SuggestedRepayment>;
  participants: ReadonlyArray<Participant>;
  tripId: string;
  currency: string;
  you?: string | null;
  highlight?: string | null;
  recordable?: boolean;
  compact?: boolean;
}>();
defineSlots<{ action?: (props: { suggestion: SuggestedRepayment }) => Array<VNode> }>();

const { t, locale } = useI18n();

const rows = computed(() => {
  const byId = new Map(participants.map((participant) => [participant.id, participant]));
  return suggestions.map((suggestion) => {
    const { payerId, recipientId, amount } = suggestion;
    const payer = byId.get(payerId);
    const recipient = byId.get(recipientId);
    const own = payerId === you || recipientId === you;
    let text: string;
    if (payerId === you) {
      text = t('balances.youPay', { name: recipient?.name ?? '?' });
    } else if (recipientId === you) {
      text = t('balances.paysYou', { name: payer?.name ?? '?' });
    } else {
      text = t('balances.pays', { payer: payer?.name ?? '?', recipient: recipient?.name ?? '?' });
    }
    const money = formatMoney(amount, currency, locale.value);
    return {
      suggestion,
      key: suggestionKey(suggestion),
      yours: payerId === you,
      // The other side of one's own suggestion; both sides otherwise.
      avatars: own ? [payerId === you ? recipient : payer] : [payer, recipient],
      text,
      money,
      record: {
        path: `/trips/${tripId}/repayments/new`,
        query: {
          payer: payerId,
          recipient: recipientId,
          amount: roundMoney(amount, currency).decimal,
        },
      },
    };
  });
});

const rowId = (key: string) => `suggestion-${key}`;
// Also when a Reminder is tapped while Balances is open already.
watch(
  () => highlight,
  (key) => key && document.getElementById(rowId(key))?.scrollIntoView({ block: 'center' }),
  { immediate: true, flush: 'post' },
);
</script>

<template>
  <ul>
    <li
      v-for="row in rows"
      :id="rowId(row.key)"
      :key="row.key"
      class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-default px-4 py-3 last:border-b-0"
      :class="{ 'bg-primary/8': row.key === highlight }"
      :aria-current="row.key === highlight ? 'true' : undefined"
    >
      <span class="flex items-center">
        <template v-for="(avatar, index) in row.avatars" :key="index">
          <ParticipantAvatar
            v-if="avatar"
            :participant="avatar"
            size="md"
            :class="{ 'relative -ms-2 ring-2 ring-(--ui-bg)': index > 0 }"
          />
        </template>
      </span>
      <span class="text-highlighted wrap-anywhere">{{ row.text }}</span>
      <span class="font-semibold text-highlighted tabular-nums">{{ row.money }}</span>
      <span
        v-if="recordable || $slots.action"
        class="col-span-2 col-start-2 mt-2.5 flex flex-wrap items-center gap-2"
      >
        <UButton
          v-if="recordable"
          :to="row.record"
          :variant="row.yours ? 'solid' : 'soft'"
          :size="compact ? 'sm' : undefined"
          :label="$t('balances.record')"
          :aria-label="$t('balances.recordLabel', { what: row.text, amount: row.money })"
        />
        <slot name="action" :suggestion="row.suggestion" />
      </span>
    </li>
  </ul>
</template>
