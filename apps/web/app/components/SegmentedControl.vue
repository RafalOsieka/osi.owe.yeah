<script setup lang="ts" generic="T extends string">
// A small set of mutually exclusive options as one pill: the chosen one raised on a quiet
// track (Split mode, a discount's kind, a Manual rate's kind). Touch-sized: 44 px tall, as tall
// as the money fields it sits beside. Each option is a toggle button (`aria-pressed`), named by
// its label, with an optional icon before it, in a group named by `label`. On the canvas
// (`onCanvas`, Appearance on Your Account) the track is the card surface with its hairline, so
// it is the one frame, and the chosen option sits on `bg-elevated` with a hairline, in semibold,
// so the choice reads outdoors too.
const {
  options,
  label,
  onCanvas = false,
} = defineProps<{
  options: ReadonlyArray<{ value: T; label: string; icon?: string }>;
  /** Names the group for screen readers. */
  label: string;
  onCanvas?: boolean;
}>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    class="inline-flex min-h-11 rounded-full p-1"
    :class="
      onCanvas ? 'bg-default ring-1 ring-default' : 'bg-elevated dark:ring dark:ring-muted/60'
    "
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :aria-pressed="model === option.value"
      class="flex flex-1 cursor-pointer items-center justify-center rounded-full px-3 text-sm font-medium whitespace-nowrap text-muted transition-colors hover:text-default focus-visible:outline-2 focus-visible:outline-primary aria-pressed:text-highlighted"
      :class="
        onCanvas
          ? 'aria-pressed:bg-elevated aria-pressed:font-semibold aria-pressed:ring-1 aria-pressed:ring-default'
          : 'aria-pressed:bg-default aria-pressed:font-semibold aria-pressed:shadow-sm aria-pressed:ring-1 aria-pressed:ring-default dark:aria-pressed:bg-accented'
      "
      @click="model = option.value"
    >
      <UIcon v-if="option.icon" :name="option.icon" class="me-1.5 size-4 shrink-0" />
      {{ option.label }}
    </button>
  </div>
</template>
