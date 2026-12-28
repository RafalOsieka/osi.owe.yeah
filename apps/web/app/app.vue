<script setup lang="ts">
import { en, pl } from '@nuxt/ui/locale';

const { t, locale } = useI18n();

// Nuxt UI's own strings (aria labels, color mode button) follow the app locale. Named by hand,
// one per app locale: a namespace import indexed by the locale bundles all of Nuxt UI's.
const locales = { en, pl };
const uiLocale = computed(() => locales[locale.value]);

useHead({
  htmlAttrs: {
    lang: locale,
    dir: computed(() => uiLocale.value.dir),
  },
  // The logo's tab and home-screen icons (`app/assets/icons/app-mark.svg` lists them). Browsers
  // without SVG favicons take the `.ico`; its `sizes` keeps Chrome from preferring it.
  link: [
    { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
    { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
  ],
  titleTemplate: (pageTitle) => (pageTitle ? `${pageTitle} | ${t('app.title')}` : t('app.title')),
});

useAppUpdatePrompt();

// A signed-out device sees the sign-in screen on every page but the privacy notice, the terms,
// which can be read before signing in, an Invitation, which offers signing in itself, and a
// Trip this tab sees read-only through one (`ReadOnlyTrip`, which shows a refused sign-in
// itself); the address stays, so signing in lands on the page that was opened. Nothing shows
// while a device not known to be signed in asks. A device whose session expired keeps its
// pages, and the sheet to sign in again; a sign-in again the server refused shows the sign-in
// screen saying why, until dismissed (a rate limit says so in the sheet instead). A different
// Account signing in over another's unsent changes is asked what to do with them first.
// The router's own route, not `useRoute()`: Nuxt moves that one on only once `<NuxtPage>`
// renders the new page, which it never does while the sign-in screen stands in for it, so a
// link from the sign-in screen to an open path would change the address and nothing else.
const OPEN_PATHS = new Set(['/privacy', '/terms']);
const { status, refusal } = useSignIn();
const route = useRouter().currentRoute;
const shown = computed(() => {
  const { path, params } = route.value;
  const readOnly = path.startsWith('/trips/') && readOnlyViewOf(String(params.id)) !== null;
  const open = OPEN_PATHS.has(path) || path.startsWith('/invitations/') || readOnly;
  if (open || status.value === 'signedIn') {
    return 'page';
  }
  if (status.value !== 'expired') {
    return status.value;
  }
  return refusal.value && refusal.value.refused !== 'rateLimited' ? 'signedOut' : 'page';
});
</script>

<template>
  <UApp :locale="uiLocale">
    <NuxtRouteAnnouncer />
    <NuxtPwaManifest />
    <!-- A phone app first: wide screens get the same layout in a centered column. Each page
         wraps itself in its layout (`<NuxtLayout name>`), so layouts can take a title and a
         fixed action. A test environment's banner tops every page. The column stacks the
         banner and the layout's parts, so a layout can fill the screen's height under them. -->
    <div class="min-h-dvh bg-accented/60">
      <div
        class="mx-auto flex min-h-dvh max-w-120 flex-col bg-canvas ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)]"
      >
        <TestEnvironmentBanner />
        <NuxtPage v-if="shown === 'page'" />
        <SignInScreen v-else-if="shown === 'signedOut'" />
        <SignInAgainSheet v-if="status === 'expired'" />
        <OtherAccountSheet />
      </div>
    </div>
  </UApp>
</template>
