<script setup lang="ts">
// A sheet that asks before an action: what it does (`title`, `description`), the action and
// Cancel. `destructive` makes the action the red confirm, for what can't be taken back (revoking
// a link, removing an Account); a plain one (a role, a new link) stays primary. The page that
// owns `open` calls `useCloseOnBack(open)`.
const {
  title,
  description,
  label,
  icon,
  destructive = false,
} = defineProps<{
  title: string;
  description: string;
  /** The action's button, named for what it does. */
  label: string;
  icon: string;
  destructive?: boolean;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ confirm: [] }>();
</script>

<template>
  <UDrawer v-model:open="open" :title="title" :description="description">
    <template #footer>
      <UButton
        :color="destructive ? 'error' : 'primary'"
        block
        size="xl"
        :icon="icon"
        :label="label"
        @click="emit('confirm')"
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
