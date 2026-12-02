<script setup lang="ts">
// Removing someone without an Account from the Trip. While they are on any Expenses
// (`referencing`), removing is refused: "Tomek can't be removed yet", how many Expenses they are
// on and what to do, ending with Done. On none, it says so and what removing means, with the
// red confirm (`remove`).
const { name, referencing } = defineProps<{ name: string; referencing: number }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ remove: [] }>();
</script>

<template>
  <UDrawer
    v-if="referencing > 0"
    v-model:open="open"
    :title="$t('participants.blockedTitle', { name })"
    :description="$t('participants.blockedHelp', { name, count: referencing }, referencing)"
  >
    <template #footer>
      <UButton
        variant="soft"
        color="neutral"
        block
        size="xl"
        :label="$t('form.done')"
        @click="open = false"
      />
    </template>
  </UDrawer>
  <UDrawer
    v-else
    v-model:open="open"
    :title="$t('participants.remove')"
    :ui="{ description: 'mt-3', footer: 'pt-2' }"
  >
    <template #description>
      <span class="block text-base text-highlighted">
        {{ $t('participants.onExpenses', referencing) }}
      </span>
      <span class="mt-1 block text-pretty">{{ $t('participants.removeHelp') }}</span>
    </template>
    <template #footer>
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
  </UDrawer>
</template>
