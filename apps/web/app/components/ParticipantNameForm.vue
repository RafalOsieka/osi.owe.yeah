<script setup lang="ts">
import { participantNameSchema } from '@osi/owe-yeah-domain';
import type { FormError } from '@nuxt/ui';

// One name field and a button beside it, given their `name`, for correcting a Participant's
// name; or, given an `id`, the field alone, full width, for a sheet whose footer holds the
// submit button (`form` set to that id), as Add Participant does. The button beside the field
// is the solid primary once a new name is typed, and plainly unavailable before. Emits the
// trimmed name, never an unchanged one, and the parent does the saving. A form for a new name
// then clears itself; one correcting a name keeps what was typed.
const {
  name = '',
  icon = 'i-lucide-user-plus',
  submitLabel = '',
  id = undefined,
  labelHidden = false,
} = defineProps<{
  label: string;
  submitLabel?: string;
  icon?: string;
  name?: string;
  /** The form's id, for a submit button outside it; there is then none beside the field. */
  id?: string;
  /** Keeps the label for screen readers only, where a section heading above already says it. */
  labelHidden?: boolean;
}>();
const emit = defineEmits<{ submit: [name: string] }>();

const { t } = useI18n();
const state = reactive({ name });
const typed = computed(() => {
  const trimmed = state.name.trim();
  return trimmed !== '' && trimmed !== name;
});

function validate(form: Partial<typeof state>): Array<FormError> {
  return participantNameSchema.safeParse(form.name).success
    ? []
    : [{ name: 'name', message: t('participants.nameInvalid') }];
}

function submit(): void {
  // Enter submits even while the button is unavailable.
  if (!typed.value) {
    return;
  }
  emit('submit', participantNameSchema.parse(state.name));
  if (name === '') {
    state.name = '';
  }
}
</script>

<template>
  <UForm :id :state="state" :validate="validate" class="flex items-start gap-2" @submit="submit">
    <UFormField
      name="name"
      :label="label"
      :ui="labelHidden ? { label: 'sr-only', container: 'mt-0' } : undefined"
      class="grow"
    >
      <UInput
        v-model="state.name"
        :placeholder="$t('participants.namePlaceholder')"
        enterkeyhint="done"
        class="w-full"
      />
    </UFormField>
    <UButton
      v-if="!id"
      type="submit"
      :color="typed ? 'primary' : 'neutral'"
      :variant="typed ? 'solid' : 'soft'"
      :disabled="!typed"
      :icon="icon"
      :label="submitLabel"
      class="shrink-0 disabled:text-dimmed"
      :class="{ 'mt-6': !labelHidden }"
    />
  </UForm>
</template>
