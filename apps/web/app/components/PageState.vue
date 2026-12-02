<script setup lang="ts">
// A page whose content is only a state, centred on the canvas: a first-use welcome (My Trips,
// the Expenses tab), nothing to show (a page that doesn't exist, a Trip you're not in), or a
// status (signing in and its refusals). A large icon tile in its `tone`, a bold title without
// a final period, a muted line (`help`, or `#help` for one with markup), then the action
// (`#default`): one solid primary `size="xl"` with its icon, and at most a `ghost` second. The
// primary tile gets a faint ring in dark mode, so it doesn't sink into the canvas. `heading`
// makes the title the page's `h1` where the layout shows none.
const {
  icon,
  title,
  help = null,
  tone = 'primary',
  heading = 'p',
} = defineProps<{
  icon: string;
  title: string;
  help?: string | null;
  tone?: 'primary' | 'neutral' | 'warning';
  heading?: 'h1' | 'p';
}>();

const TONES = {
  primary: 'bg-primary/10 text-primary dark:ring-1 dark:ring-primary/25 dark:ring-inset',
  // The card's surface and hairline: `bg-elevated` is the canvas's own shade in light mode.
  neutral: 'bg-default text-muted ring-1 ring-default ring-inset',
  warning: 'bg-attention text-warning',
} as const;
</script>

<template>
  <div class="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
    <span
      class="grid size-20 place-items-center rounded-3xl"
      :class="TONES[tone]"
      aria-hidden="true"
    >
      <UIcon :name="icon" class="size-9" />
    </span>
    <component
      :is="heading"
      class="mt-6 text-2xl font-semibold tracking-tight text-balance text-highlighted"
    >
      {{ title }}
    </component>
    <div v-if="$slots.help" class="mt-2 max-w-80 text-balance text-muted">
      <slot name="help" />
    </div>
    <p v-else-if="help" class="mt-2 max-w-80 text-balance text-muted">{{ help }}</p>
    <div v-if="$slots.default" class="mt-8 flex w-full flex-col items-center gap-2">
      <slot />
    </div>
  </div>
</template>
