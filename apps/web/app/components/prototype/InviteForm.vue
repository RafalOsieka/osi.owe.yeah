<script setup lang="ts">
import type { Person } from '~/composables/usePeoplePrototype';

// PROTOTYPE, throw away. Who an Invitation is for (a Participant without an Account, or
// someone new, named here) and an optional email. `fixed` skips the choice (opened from a
// Participant's row); `emailOnly` only changes the email of an existing Invitation.
const {
  fixed = null,
  emailOnly = false,
  newOnly = false,
} = defineProps<{
  fixed?: Person | null;
  emailOnly?: boolean;
  /** Only someone new, named here. */
  newOnly?: boolean;
}>();
const emit = defineEmits<{ done: [] }>();

const { invitable, invite, setEmail } = usePeoplePrototype();
const { showLink } = usePrototypeSheets();
const choices = computed(() => invitable.value.filter(({ invitation }) => !invitation));
const picked = ref<string>(
  fixed?.participant.id ?? (newOnly ? 'new' : (choices.value[0]?.participant.id ?? 'new')),
);
const name = ref('');
const email = ref(fixed?.invitation?.email ?? '');

const ready = computed(() => fixed || picked.value !== 'new' || name.value.trim() !== '');

function submit(): void {
  const address = email.value.trim().toLocaleLowerCase() || null;
  if (emailOnly && fixed) {
    setEmail(fixed.participant.id, address);
    emit('done');
    return;
  }
  const target =
    fixed ? { id: fixed.participant.id } : picked.value === 'new' ? { name: name.value.trim() } : { id: picked.value };
  const shownName =
    fixed?.participant.name ??
    (picked.value === 'new'
      ? name.value.trim()
      : (choices.value.find(({ participant }) => participant.id === picked.value)?.participant.name ?? ''));
  const link = invite(target, address);
  emit('done');
  showLink(shownName, link, address);
}
</script>

<template>
  <form class="space-y-5" @submit.prevent="submit">
    <fieldset v-if="!fixed && !newOnly" class="space-y-2">
      <legend class="mb-2 text-sm font-medium text-highlighted">Who is it for?</legend>
      <div class="flex flex-wrap gap-2">
        <label
          v-for="choice in choices"
          :key="choice.participant.id"
          class="flex min-h-11 cursor-pointer items-center gap-2 rounded-full py-1 ps-1 pe-3.5 ring-1 ring-accented has-checked:bg-primary/10 has-checked:ring-primary"
        >
          <input v-model="picked" type="radio" :value="choice.participant.id" class="sr-only" />
          <ParticipantAvatar :participant="choice.participant" size="sm" />
          {{ choice.participant.name }}
        </label>
        <label
          class="flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3.5 ring-1 ring-accented has-checked:bg-primary/10 has-checked:ring-primary"
        >
          <input v-model="picked" type="radio" value="new" class="sr-only" />
          <UIcon name="i-lucide-user-plus" class="size-4" />
          Someone new
        </label>
      </div>
      <p v-if="choices.length > 0" class="text-sm text-muted">
        Inviting someone already in the Trip lets them join with the Expenses entered for them.
      </p>
    </fieldset>
    <UFormField v-if="!fixed && picked === 'new'" label="Their name in this Trip">
      <UInput v-model="name" placeholder="e.g. Kasia" class="w-full" />
    </UFormField>
    <UFormField
      label="Email (optional)"
      :help="
        email.trim()
          ? 'Signing in with this email joins the Trip. Anyone else who opens the link sees it read-only.'
          : 'Without an email the link only shows the Trip read-only. You can add one later, and the link stays the same.'
      "
    >
      <UInput v-model="email" type="email" inputmode="email" placeholder="kasia@gmail.com" class="w-full" />
    </UFormField>
    <UButton
      type="submit"
      block
      size="xl"
      :disabled="!ready"
      :icon="emailOnly ? 'i-lucide-check' : 'i-lucide-send'"
      :label="emailOnly ? 'Save email' : 'Create Invitation'"
    />
  </form>
</template>
