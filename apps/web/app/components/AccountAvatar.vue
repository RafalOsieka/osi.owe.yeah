<script setup lang="ts">
// The Account's initial on a soft primary circle: in My Trips' header (`sm`) and atop Your
// Account (`lg`). In dark mode it gets a faint ring, so it doesn't sink into the canvas.
// Decorative: the name or a label is always beside it.
const { name, size = 'sm' } = defineProps<{ name: string; size?: 'sm' | 'lg' }>();

const SIZES = { sm: 'size-9', lg: 'size-16 text-2xl' } as const;
</script>

<template>
  <span
    class="grid place-items-center rounded-full bg-primary/12 font-semibold text-primary dark:ring-1 dark:ring-primary/25 dark:ring-inset"
    :class="SIZES[size]"
    aria-hidden="true"
  >
    {{ initialOf(name) }}
  </span>
</template>
