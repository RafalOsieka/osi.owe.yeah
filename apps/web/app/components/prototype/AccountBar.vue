<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import { v7 as uuidv7 } from 'uuid';

// PROTOTYPE, throw away. The floating bar on every page: ← variant →, the scenario menu
// (session, what the next sign-in does, what the device holds, your role, screens to open)
// and online or offline. Arrow keys cycle variants outside text fields, `h` hides the bar.
// Dev builds only.
const { state, online, setVariant } = useAccountPrototype();
const people = usePeoplePrototypeState();
const device = useDevice();
const trips = useLiveQuery(() => device.readAll());
const dev = import.meta.dev;
// `h` hides the bar, e.g. for screenshots; `?bar=0` starts with it hidden.
const hidden = ref(useRoute().query.bar === '0');

const index = computed(() => VARIANTS.findIndex(({ key }) => key === state.variant));
const current = computed(() => VARIANTS[index.value] ?? VARIANTS[0]);

function go(step: number): void {
  const next = VARIANTS[(index.value + step + VARIANTS.length) % VARIANTS.length];
  if (next) setVariant(next.key);
}

function onKey(event: KeyboardEvent): void {
  const target = event.target;
  if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable]')) return;
  if (event.key === 'ArrowLeft') go(-1);
  if (event.key === 'ArrowRight') go(1);
  if (event.key === 'h') hidden.value = !hidden.value;
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

const firstTrip = computed(() => trips.value?.find(({ trip }) => trip)?.id ?? null);

function pick<T>(label: string, options: readonly { value: T; label: string }[], get: () => T, set: (value: T) => void): DropdownMenuItem[] {
  return [
    { type: 'label', label },
    ...options.map((option) => ({
      type: 'checkbox' as const,
      label: option.label,
      checked: get() === option.value,
      onUpdateChecked: () => set(option.value),
    })),
  ];
}

const menu = computed<DropdownMenuItem[][]>(() => [
  pick(
    'Session',
    [
      { value: 'signedOut', label: 'Signed out (fresh device)' },
      { value: 'signedIn', label: 'Signed in' },
      { value: 'expired', label: 'Session expired' },
    ] as const,
    () => state.auth,
    (value) => {
      state.auth = value;
      state.refused = null;
      state.joinedAs = null;
      state.signInSheet = false;
      if (value !== 'signedOut') state.readOnly = false;
      if (value === 'signedIn' || value === 'expired') {
        state.account = { name: 'Ania Nowak', email: 'ania.nowak@gmail.com', provider: 'google' };
      }
    },
  ),
  pick(
    'Next sign-in',
    [
      { value: 'allowed', label: 'Allowed (Ania)' },
      { value: 'refused', label: 'Not on the Allowlist' },
      { value: 'otherAccount', label: 'A different Account (Tomek)' },
    ] as const,
    () => state.outcome,
    (value) => (state.outcome = value),
  ),
  pick(
    'This device',
    [
      { value: 0, label: 'Nothing unsent' },
      { value: 3, label: '3 unsent changes' },
    ] as const,
    () => state.unsent,
    (value) => (state.unsent = value),
  ),
  [
    {
      type: 'checkbox',
      label: '2 held changes (Conflict, rejected)',
      checked: state.held > 0,
      onUpdateChecked: (checked: boolean) => (state.held = checked ? 2 : 0),
    },
    {
      type: 'checkbox',
      label: '"No longer in a Trip" Notice',
      checked: state.noLongerIn,
      onUpdateChecked: (checked: boolean) => (state.noLongerIn = checked),
    },
  ],
  pick(
    'Your role in the Trip',
    [
      { value: 'owner', label: 'Owner' },
      { value: 'admin', label: 'Admin' },
      { value: 'member', label: 'Neither' },
    ] as const,
    () => people.state.viewer,
    (value) => (people.state.viewer = value),
  ),
  [
    { type: 'label', label: 'Open' },
    {
      label: 'An Invitation link (Kasia)',
      icon: 'i-lucide-link',
      disabled: !firstTrip.value,
      to: firstTrip.value ? `/prototype-invitations/${firstTrip.value}` : undefined,
    },
    { label: "An Invitation that doesn't work", icon: 'i-lucide-link-2-off', to: '/prototype-invitations/dead' },
    { label: "A Trip you're not in", icon: 'i-lucide-lock', to: `/trips/${uuidv7()}` },
    { label: 'My Trips', icon: 'i-lucide-house', to: '/' },
  ],
]);
</script>

<!-- Icons named only in prototype script, so the icon scan bundles them: i-lucide-link i-lucide-link-2-off i-lucide-lock i-lucide-house i-lucide-eye i-lucide-log-in i-lucide-log-out i-lucide-user-round i-lucide-cloud-alert i-lucide-loader-circle i-lucide-mail i-lucide-shield-alert i-lucide-wifi-off i-lucide-trash-2 i-lucide-check -->
<template>
  <div
    v-if="dev && !hidden"
    data-prototype-bar
    class="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.25rem)] z-[60] flex justify-center px-2"
  >
    <div
      class="pointer-events-auto flex items-center gap-1 rounded-full bg-neutral-900/90 px-1.5 py-1 text-xs text-white shadow-xl ring-1 ring-white/20"
    >
      <button type="button" class="grid size-7 place-items-center rounded-full hover:bg-white/15" @click="go(-1)">
        <UIcon name="i-lucide-chevron-left" class="size-4" />
      </button>
      <span class="max-w-32 truncate font-semibold">{{ current.key }} · {{ current.name }}</span>
      <button type="button" class="grid size-7 place-items-center rounded-full hover:bg-white/15" @click="go(1)">
        <UIcon name="i-lucide-chevron-right" class="size-4" />
      </button>
      <span class="mx-0.5 h-5 w-px bg-white/25" />
      <UDropdownMenu :items="menu" :content="{ align: 'center', collisionPadding: 8 }" :ui="{ content: 'max-h-[80dvh]' }">
        <button type="button" class="flex h-7 items-center gap-1 rounded-full px-2 hover:bg-white/15">
          <UIcon name="i-lucide-sliders-horizontal" class="size-4" />
          {{ state.auth === 'signedOut' ? (state.readOnly ? 'Read-only' : 'Signed out') : state.auth === 'expired' ? 'Expired' : 'Signed in' }}
        </button>
      </UDropdownMenu>
      <span class="mx-0.5 h-5 w-px bg-white/25" />
      <button
        type="button"
        class="grid size-7 place-items-center rounded-full hover:bg-white/15"
        :aria-label="online ? 'Go offline' : 'Go online'"
        @click="online = !online"
      >
        <UIcon :name="online ? 'i-lucide-wifi' : 'i-lucide-wifi-off'" class="size-4" />
      </button>
    </div>
  </div>
</template>
