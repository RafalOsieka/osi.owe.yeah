<script setup lang="ts">
// PROTOTYPE, throw away. The floating bar: ← variant →, who you are in the Trip (Owner, Admin,
// or neither) and online or offline. Arrow keys cycle variants outside text fields.
// Dev builds only.
const VARIANTS = [
  { key: 'A', name: 'Sheets on the Trip tab' },
  { key: 'B', name: 'People page' },
  { key: 'C', name: 'Row menus' },
] as const;

const route = useRoute();
const router = useRouter();
const { state } = usePeoplePrototypeState();
const dev = import.meta.dev;

const index = computed(() =>
  Math.max(
    0,
    VARIANTS.findIndex(({ key }) => key === route.query.variant),
  ),
);
const current = computed(() => VARIANTS[index.value] ?? VARIANTS[0]);

function go(step: number): void {
  const next = VARIANTS[(index.value + step + VARIANTS.length) % VARIANTS.length];
  if (next) router.replace({ query: { ...route.query, variant: next.key } });
}

function onKey(event: KeyboardEvent): void {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.closest('input, textarea, [contenteditable]') !== null)
  ) {
    return;
  }
  if (event.key === 'ArrowLeft') go(-1);
  if (event.key === 'ArrowRight') go(1);
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

const roles = [
  { value: 'owner', label: 'Owner' },
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
] as const;
</script>

<!-- Icons named only in the prototype composable, so the icon scan bundles them: i-lucide-mail i-lucide-shield-off i-lucide-shield-check i-lucide-log-out i-lucide-crown i-lucide-refresh-cw i-lucide-link-2-off i-lucide-user-minus i-lucide-send -->
<template>
  <div
    v-if="dev"
    class="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.75rem)] z-50 flex justify-center px-2"
  >
    <div
      class="pointer-events-auto flex items-center gap-1 rounded-full bg-neutral-900 px-1.5 py-1 text-xs text-white shadow-xl ring-1 ring-white/20"
    >
      <button type="button" class="grid size-8 place-items-center rounded-full hover:bg-white/15" @click="go(-1)">
        <UIcon name="i-lucide-chevron-left" class="size-4" />
      </button>
      <span class="max-w-28 truncate font-semibold">{{ current.key }} · {{ current.name }}</span>
      <button type="button" class="grid size-8 place-items-center rounded-full hover:bg-white/15" @click="go(1)">
        <UIcon name="i-lucide-chevron-right" class="size-4" />
      </button>
      <span class="mx-0.5 h-5 w-px bg-white/25" />
      <button
        v-for="role in roles"
        :key="role.value"
        type="button"
        class="rounded-full px-2 py-1.5"
        :class="state.viewer === role.value ? 'bg-white text-neutral-900' : 'hover:bg-white/15'"
        @click="state.viewer = role.value"
      >
        {{ role.label }}
      </button>
      <span class="mx-0.5 h-5 w-px bg-white/25" />
      <button
        type="button"
        class="grid size-8 place-items-center rounded-full hover:bg-white/15"
        :aria-label="state.online ? 'Go offline' : 'Go online'"
        @click="state.online = !state.online"
      >
        <UIcon :name="state.online ? 'i-lucide-wifi' : 'i-lucide-wifi-off'" class="size-4" />
      </button>
    </div>
  </div>
</template>
