<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';

// App pages (My Trips, a page that doesn't exist): the app mark with the page's `title` as its
// large heading (or the app's name, e.g. on a first visit), and, signed in, the Account's avatar,
// which opens Your Account and has an amber dot while the session is expired; signed out, a "⋯"
// menu holding the color mode instead. An optional `#action` floats at the bottom right; the
// page's last element can sit at the bottom (`mt-auto`), just above the action or the safe area. The page fills what the header
// (and a test environment's banner) leave of the screen, so that bottom stays on screen. While
// the session is expired, a strip under the header says sync waits (`ExpiredSessionStrip`).
const { title = null } = defineProps<{
  /** The page's heading, shown large in the header instead of the app's name. */
  title?: string | null;
}>();

const { t } = useI18n();
const colorMode = useColorMode();
const { status } = useSignIn();
const device = useDevice();
const kept = useLiveQuery(() => device.readAccount());
// The Account whose data this phone holds, while signed in or expired.
const account = computed(() => (status.value === 'signedOut' ? null : kept.value));

const modes = [
  { mode: 'system', icon: 'i-lucide-monitor' },
  { mode: 'light', icon: 'i-lucide-sun' },
  { mode: 'dark', icon: 'i-lucide-moon' },
] as const;

const menu = computed<DropdownMenuItem[]>(() => [
  { type: 'label', label: t('colorMode.title') },
  ...modes.map(({ mode, icon }) => ({
    type: 'checkbox' as const,
    label: t(`colorMode.${mode}`),
    icon,
    checked: colorMode.preference === mode,
    onUpdateChecked: () => (colorMode.preference = mode),
  })),
]);
</script>

<template>
  <header
    class="sticky top-0 z-10 bg-canvas pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150"
  >
    <div class="flex h-16 items-center gap-2.5 ps-4 pe-2">
      <template v-if="title">
        <AppBrandMark class="size-7 text-primary" />
        <h1 class="min-w-0 flex-1 truncate text-2xl font-semibold tracking-tight text-highlighted">
          {{ title }}
        </h1>
      </template>
      <NuxtLink
        v-else
        to="/"
        class="flex min-w-0 flex-1 items-center gap-2.5 text-lg font-semibold tracking-tight text-highlighted"
      >
        <AppBrandMark class="size-6 text-primary" />
        <span class="truncate">{{ $t('app.title') }}</span>
      </NuxtLink>
      <NuxtLink
        v-if="account"
        to="/account"
        class="relative grid size-11 shrink-0 place-items-center rounded-full"
        :aria-label="status === 'expired' ? $t('account.openExpired') : $t('account.title')"
      >
        <span
          class="grid size-9 place-items-center rounded-full bg-primary/12 font-semibold text-primary"
          aria-hidden="true"
        >
          {{ initialOf(account.name) }}
        </span>
        <span
          v-if="status === 'expired'"
          class="absolute end-1 top-1 size-3 rounded-full bg-warning ring-2 ring-(--ui-bg)"
          aria-hidden="true"
        />
      </NuxtLink>
      <!-- Kept off the screen's edge by the same gutter as the content: 48 px rows in the text
           colour under a smaller, muted section label. -->
      <UDropdownMenu
        v-else
        :items="menu"
        :content="{ align: 'end', collisionPadding: 16 }"
        :ui="{
          item: 'min-h-12',
          itemLabel: 'text-highlighted',
          itemLeadingIcon: 'text-muted',
          label: 'px-3 pt-3 pb-2 text-sm font-semibold text-muted',
        }"
      >
        <UButton
          icon="i-lucide-ellipsis"
          color="neutral"
          variant="ghost"
          :aria-label="$t('app.more')"
        />
      </UDropdownMenu>
    </div>
    <ExpiredSessionStrip />
  </header>
  <main
    class="flex flex-1 flex-col px-4 pt-2"
    :class="
      $slots.action
        ? 'pb-[calc(6rem+env(safe-area-inset-bottom))]'
        : 'pb-[calc(1rem+env(safe-area-inset-bottom))]'
    "
  >
    <slot />
  </main>
  <div
    v-if="$slots.action"
    class="pointer-events-none fixed inset-x-0 bottom-0 mx-auto flex max-w-120 justify-end p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
  >
    <div class="pointer-events-auto">
      <slot name="action" />
    </div>
  </div>
</template>
