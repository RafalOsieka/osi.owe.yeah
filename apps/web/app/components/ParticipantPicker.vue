<script setup lang="ts">
import type { Participant } from '@osi/owe-yeah-domain';

// Picks one Participant as radio chips under a label, e.g. "Paid by". Sits inside a
// `UFormField`; `name` groups the chips' radios. `unavailableId` greys out someone who can't be
// picked here, e.g. who paid, as a Repayment's recipient, and `unavailableReason` says why in a
// muted line under the chips, describing the group. The parent may refuse a pick by not taking
// it into its model; the radios then go back to the pick that stands.
const {
  participants,
  label,
  name,
  unavailableId = undefined,
  unavailableReason = undefined,
} = defineProps<{
  participants: ReadonlyArray<Participant>;
  label: string;
  name: string;
  unavailableId?: string;
  unavailableReason?: string;
}>();
const picked = defineModel<string>({ required: true });

const labelId = useId();
const reasonId = useId();
const reason = computed(() =>
  unavailableReason && participants.some(({ id }) => id === unavailableId)
    ? unavailableReason
    : null,
);
const group = useTemplateRef('group');

async function pick(participantId: string): Promise<void> {
  picked.value = participantId;
  await nextTick();
  if (picked.value === participantId) {
    return;
  }
  // The browser has already moved the check; nothing re-renders when the model stays.
  group.value?.querySelectorAll('input').forEach((input, index) => {
    input.checked = participants[index]?.id === picked.value;
  });
}
</script>

<template>
  <div
    ref="group"
    role="group"
    :aria-labelledby="labelId"
    :aria-describedby="reason ? reasonId : undefined"
  >
    <p :id="labelId" class="mb-2 text-sm font-medium text-highlighted">{{ label }}</p>
    <div class="grid grid-cols-2 gap-2">
      <ParticipantChip
        v-for="participant in participants"
        :key="participant.id"
        :participant="participant"
        type="radio"
        :name="name"
        :checked="picked === participant.id"
        :disabled="participant.id === unavailableId"
        @update:checked="pick(participant.id)"
      />
    </div>
    <p v-if="reason" :id="reasonId" class="mt-2 text-sm text-muted">{{ reason }}</p>
  </div>
</template>
