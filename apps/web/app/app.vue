<script setup lang="ts">
import * as locales from '@nuxt/ui/locale';

const { t, locale } = useI18n();

// Nuxt UI's own strings (aria labels, color mode button) follow the app locale.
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

// PROTOTYPE (Accounts map, signing in): a signed-out device sees the sign-in screen on every
// page but the privacy notice, the terms, an Invitation and the Trip it opened read-only; a
// refused sign-in shows the Allowlist's refusal in its place. The URL stays, so signing in
// lands on the page that was opened.
const prototype = useAccountPrototype();
const route = useRoute();
const gated = computed(() => {
  const { state } = prototype;
  if (state.refused) return true;
  if (state.auth !== 'signedOut') return false;
  const path = route.path;
  if (path === '/privacy' || path === '/terms' || path.startsWith('/prototype-invitations')) return false;
  return !(state.readOnly && state.invitation && path.startsWith(`/trips/${state.invitation.tripId}`));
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
        <PrototypeSignIn v-if="gated" />
        <NuxtPage v-else />
        <PrototypeAccountSheets />
        <PrototypeAccountBar />
      </div>
    </div>
  </UApp>
</template>
