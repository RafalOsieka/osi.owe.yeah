<script setup lang="ts">
// Removing someone without an Account from the Trip: first how many Expenses they are on
// (`referencing`), then what that means. While any are, removing is refused and the sheet ends
// with Done; with none, it is the red confirm (`remove`).
const { referencing } = defineProps<{ referencing: number }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ remove: [] }>();
</script>

<template>
  <UDrawer
    v-model:open="open"
    :title="$t('participants.remove')"
    :ui="{ description: 'mt-3', footer: 'pt-2' }"
  >
    <template #description>
      <span class="block text-base text-highlighted">
        {{ $t('participants.onExpenses', referencing) }}
      </span>
      <span class="mt-1 block text-pretty">
        {{ referencing > 0 ? $t('participants.onExpensesHelp') : $t('participants.removeHelp') }}
      </span>
    </template>
    <template #footer>
      <template v-if="referencing === 0">
        <UButton
          color="error"
          block
          size="xl"
          icon="i-lucide-user-minus"
          :label="$t('participants.remove')"
          @click="emit('remove')"
        />
        <UButton
          variant="ghost"
          color="neutral"
          block
          :label="$t('form.cancel')"
          @click="open = false"
        />
      </template>
      <UButton
        v-else
        variant="soft"
        color="neutral"
        block
        size="xl"
        :label="$t('form.done')"
        @click="open = false"
      />
    </template>
  </UDrawer>
</template>
