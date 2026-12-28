<script setup lang="ts">
// Short facts joined by " · " (your balance's "You paid €48.00 · your Share €24.00", "Last
// changed by you · 2 minutes ago"), one line of facts per entry of `lines`, or `text` cut at its
// " · " as one line, each fact kept whole, so a line never breaks inside one and the "·" always
// leads the fact after it, never ending a line. The caller sets the text style.
const { lines = [], text = null } = defineProps<{
  lines?: ReadonlyArray<ReadonlyArray<string>>;
  text?: string | null;
}>();

// Each line's facts, every one after the first led by its "·" (kept with it by a no-break space).
const shown = computed(() =>
  (text === null ? lines : [text.split(' · ')]).map((line) =>
    line.map((fact, index) => (index > 0 ? `·\u00a0${fact}` : fact)),
  ),
);
</script>

<template>
  <div>
    <p v-for="(line, index) in shown" :key="index">
      <template v-for="(fact, factIndex) in line" :key="factIndex">
        {{ ' ' }}
        <span class="whitespace-nowrap">{{ fact }}</span>
      </template>
    </p>
  </div>
</template>
