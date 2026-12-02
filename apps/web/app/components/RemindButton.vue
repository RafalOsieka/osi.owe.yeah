<script setup lang="ts">
import type { RemindBy } from '~/composables/useReminders';

// Remind on a creditor's own Suggested Repayment (#42), a quiet labelled button beside Record.
// Its icon says beforehand how it reminds: a bell sends a push notification; a message bubble
// (or copy) passes on a pre-filled message, as the debtor can't be notified or this device is
// offline (a line under the list says so); a tick, disabled, "Reminded today", once the pair
// was reminded today. Its accessible name, also shown on hover, says the same in words
// ("Remind Kasia with a message you share").
const {
  by,
  debtor,
  sending = false,
} = defineProps<{
  by: RemindBy;
  debtor: string;
  sending?: boolean;
}>();
defineEmits<{ remind: [] }>();

const { t } = useI18n();

const button = computed(() => {
  switch (by) {
    case 'remindedToday':
      return {
        icon: 'i-lucide-check',
        text: t('reminder.remindedToday'),
        label: t('reminder.remindedToday'),
      };
    case 'share':
      return {
        icon: 'i-lucide-message-circle-more',
        text: t('reminder.remind'),
        label: t('reminder.shareLabel', { name: debtor }),
      };
    case 'copy':
      return {
        icon: 'i-lucide-copy',
        text: t('reminder.remind'),
        label: t('reminder.copyLabel', { name: debtor }),
      };
    case 'push':
    case 'checking':
      return {
        icon: 'i-lucide-bell-ring',
        text: t('reminder.remind'),
        label: t('reminder.pushLabel', { name: debtor }),
      };
  }
});
</script>

<template>
  <UButton
    color="neutral"
    variant="soft"
    :icon="button.icon"
    :label="button.text"
    :aria-label="button.label"
    :title="button.label"
    :loading="sending || by === 'checking'"
    :disabled="by === 'remindedToday'"
    class="shrink-0 px-4"
    @click="$emit('remind')"
  />
</template>
