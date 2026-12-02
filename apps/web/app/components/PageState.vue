<script setup lang="ts">
// A page whose content is only a state, centred on the canvas: a first-use welcome (My Trips,
// the Expenses tab), nothing to show (a page that doesn't exist, a Trip you're not in), or a
// status (signing in and its refusals). A large icon tile in its `tone`, a bold title without
// a final period, a muted line (`help`, or `#help` for one with markup), then the action
// (`#default`): one solid primary `size="xl"` with its icon, and at most a `ghost` second. The
// primary tile gets a faint ring in dark mode, so it doesn't sink into the canvas. `heading`
// makes the title the page's `h1` where the layout shows none. `top` anchors the tile at one
// offset from the top instead of centring it, so states that replace each other (signing in
// and its refusals) keep the tile in place.
const {
  icon,
  title,
  help = null,
  tone = 'primary',
  heading = 'p',
  top = false,
} = defineProps<{
  icon: string;
  title: string;
  help?: string | null;
  tone?: 'primary' | 'neutral' | 'warning';
  heading?: 'h1' | 'p';
  top?: boolean;
}>();

const TONES = {
  primary: 'bg-primary/10 text-primary dark:ring-1 dark:ring-primary/25 dark:ring-inset',
  // One step darker than the canvas, whose own shade `bg-elevated` is in light mode.
  neutral: 'bg-accented text-toned dark:bg-elevated',
  warning: 'bg-attention text-warning',
} as const;
</script>

<template>
  <div
    class="flex flex-1 flex-col items-center px-4 pb-10 text-center"
    :class="top ? 'pt-[12dvh]' : 'justify-center pt-10'"
  >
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
