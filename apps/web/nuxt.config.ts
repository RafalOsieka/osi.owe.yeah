// https://nuxt.com/docs/api/configuration/nuxt-config
import { fileURLToPath } from 'node:url';

const dev = process.env.NODE_ENV === 'development';

export default defineNuxtConfig({
  // SPA served by Nitro: the app works from local data, so there is nothing to server-render.
  ssr: false,
  modules: [
    '@nuxt/ui',
    '@nuxt/test-utils/module',
    '@nuxt/eslint',
    'nuxt-security',
    '@nuxtjs/i18n',
    '@vite-pwa/nuxt',
  ],
  // An installable PWA that opens offline: the service worker (`app/service-worker/sw.ts`)
  // precaches the app shell, the i18n catalogs and the icons (bundled into the JS, see
  // `icon`). API responses are never cached by it: the device store holds the data (ADR 0002).
  // The first visit is taken over right away, so it works offline without a reload; a new
  // version waits until every tab of the app is closed, or the "New version" toast reloads
  // (`useAppUpdatePrompt`). It also shows push notifications (#41).
  pwa: {
    // Off under Vitest, whose Nuxt environment can't load the service worker's virtual
    // modules; the ui e2e suite builds outside Vitest and gets the real thing, and the api
    // suite turns it back on.
    disable: !!process.env.VITEST,
    // Built from TypeScript and bundled, then given the precache manifest; served as `/sw.js`.
    strategies: 'buildSW',
    buildSW: {
      swSrc: '~/service-worker/sw.ts',
      globPatterns: ['**/*.{js,css,html,json,svg,png,ico,woff,woff2}'],
    },
    client: {
      registerPlugin: !process.env.VITEST,
      // Looks for a new version hourly, as the app may stay open for days.
      periodicSyncForUpdates: 60 * 60,
      // Keeps the browser's install prompt for the install nudge on My Trips, which keeps its
      // own dismissal (`InstallNudge`).
      installPrompt: true,
    },
    manifest: {
      name: 'Owe Yeah',
      short_name: 'Owe Yeah',
      // What makes an installed app this app. Left out, a browser takes the start page for it,
      // and a later change to the start page would turn every installed app into another one.
      id: '/',
      description: 'Shared Trip expenses, worked out exactly, even offline.',
      theme_color: '#10b981',
      background_color: '#ffffff',
      display: 'standalone',
      // Cut from `public/icon.svg`; the maskable one is a full-bleed square with the glyph
      // inside the safe zone (`app/assets/icons/app-mark.svg` says how to regenerate them).
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        {
          src: '/maskable-icon-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
  },
  i18n: {
    strategy: 'no_prefix',
    defaultLocale: 'en',
    locales: [
      { code: 'en', language: 'en-US', file: 'en.json' },
      { code: 'pl', language: 'pl-PL', file: 'pl.json' },
    ],
    langDir: '../i18n/locales',
    vueI18n: '../i18n/i18n.config.ts',
    // Follows the browser's language on every visit. Nothing remembers it: with no language
    // switcher, a cookie for it wouldn't be strictly necessary, and would need consent.
    detectBrowserLanguage: {
      useCookie: false,
      alwaysRedirect: false,
    },
  },
  app: {
    head: {
      // `viewport-fit=cover` lets the app draw under notches; headers and the tab bar pad
      // themselves with the safe-area insets.
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
    },
  },
  // Form-layout pages slide in and out; see `main.css`.
  experimental: {
    viewTransition: true,
  },
  css: ['~/assets/css/main.css'],
  // The libraries get a chunk of their own, whose name changes only when one of them does.
  // In the entry chunk they got a new name with every change to the app, and every installed
  // app downloaded them again with each new version. Nuxt's own packages stay out: they
  // import the app's generated modules, so their chunk would change with the app.
  vite: {
    $client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'libraries',
                  test: /node_modules[\\/](?!nuxt[\\/]|@nuxt[\\/]|@nuxtjs[\\/]|@vite-pwa[\\/])[^.]/,
                },
              ],
            },
          },
        },
      },
    },
  },
  // Bundle every Lucide icon referenced in app source, so icons never need a runtime fetch.
  // A missing icon stays blank rather than being fetched from the Iconify API, which would
  // send the visitor's IP to a third party.
  icon: {
    provider: 'none',
    fallbackToApi: false,
    clientBundle: {
      scan: true,
    },
  },
  // Bundled with @nuxt/ui. Follows the OS prefers-color-scheme until the user picks a mode.
  colorMode: {
    preference: 'system',
    fallback: 'light',
  },
  runtimeConfig: {
    // Where exchange rates come from (ADR 0003); `NUXT_FRANKFURTER_URL` points it at a
    // self-hosted Frankfurter, or at a stand-in in tests.
    frankfurterUrl: 'https://api.frankfurter.dev',
    // The VAPID keys Notifications are sent with (`NUXT_VAPID_PUBLIC_KEY`,
    // `NUXT_VAPID_PRIVATE_KEY`; `deploy/osieka-dev/README.md` says how to make a pair) and
    // the contact the push services see (`NUXT_VAPID_SUBJECT`, a `mailto:` or `https:` URL).
    // Without keys, notifications can't be turned on. Read from the server at runtime, not
    // baked into the app: the device asks `/api/vapid-key` for the public one.
    vapidPublicKey: '',
    vapidPrivateKey: '',
    vapidSubject: '',
    // Notifications go only to the browsers' known push services
    // (`server/notifications/push-services.ts`), so a device can't make the server post into
    // the network it runs in. Tests only: `NUXT_NOTIFICATIONS_ANY_ENDPOINT` takes any endpoint,
    // plain http included, for the stand-in push service on 127.0.0.1.
    notificationsAnyEndpoint: false,
    // How many Trips one Account may create an hour (`server/api/trips/[id]/push.post.ts`
    // counts them). Raised in development and in the ui suite (`NUXT_TRIPS_PER_HOUR`), where
    // one Account creates Trips far faster than a person does.
    tripsPerHour: dev ? 1000 : 10,
    // The Git commit the server was built from, which `/healthz` reports. The runtime image
    // bakes it in as `NUXT_COMMIT_SHA` from its `COMMIT_SHA` build arg; the prerendered app
    // can't carry it.
    commitSha: 'dev',
    // Signing in (ADR 0007, `server/accounts`). The app's public origin, which providers return
    // to at `<origin>/auth/<provider>/callback` (`NUXT_ORIGIN`, e.g. `https://example.com`).
    // Each provider's OAuth client (`NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET`,
    // `NUXT_MICROSOFT_CLIENT_ID`, `NUXT_MICROSOFT_CLIENT_SECRET`), and its issuer
    // (`NUXT_GOOGLE_ISSUER`, `NUXT_MICROSOFT_ISSUER`), overridden only to point at a stand-in.
    // A provider without a client isn't offered, and the server refuses to start without any.
    // Microsoft's issuer is the tenant of personal accounts, so work and school accounts can't
    // sign in. Development signs in through the stand-in provider of `vp run dev:oidc`
    // (`test/e2e/harness/oidc-provider.ts`, whose `STAND_IN_CLIENT` this is) for both, as the
    // ui and api suites do through their own settings.
    origin: dev ? 'http://localhost:3000' : '',
    google: {
      clientId: dev ? 'owe-yeah' : '',
      clientSecret: dev ? 'stand-in-secret' : '',
      issuer: dev ? 'http://127.0.0.1:5556' : 'https://accounts.google.com',
    },
    microsoft: {
      clientId: dev ? 'owe-yeah' : '',
      clientSecret: dev ? 'stand-in-secret' : '',
      issuer: dev
        ? 'http://127.0.0.1:5556'
        : 'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0',
    },
    // Tests and development only: `NUXT_INSECURE_ISSUER` lets an issuer answer over plain http,
    // as the stand-in does, and `NUXT_INSECURE_COOKIES` sets cookies without `Secure` (and its
    // `__Host-` prefix), for an app served over plain http.
    insecureIssuer: dev,
    insecureCookies: dev,
    // Whether this server is a test environment, whose data may be wiped: `NUXT_TEST_ENVIRONMENT`
    // turns on the app's banner saying so (#105). The device asks `/api/environment`, as the
    // same image runs on test and production and the prerendered app can't carry it.
    testEnvironment: false,
  },
  // The files that name a version of the app are revalidated on every request, so a new
  // service worker isn't held back by a cache in between: Cloudflare caches `.js` by extension
  // otherwise. The hashed build assets they point to keep Nuxt's year-long immutable cache.
  routeRules: {
    '/sw.js': { headers: { 'cache-control': 'no-cache' } },
    '/': { headers: { 'cache-control': 'no-cache' } },
    '/index.html': { headers: { 'cache-control': 'no-cache' } },
    '/manifest.webmanifest': { headers: { 'cache-control': 'no-cache' } },
  },
  compatibilityDate: '2025-07-15',
  // Nitro defaults to es2019, which lacks the BigInt literals the domain package's exact
  // arithmetic uses; the server runs on Node 26.
  nitro: {
    esbuild: { options: { target: 'es2022' } },
    // The SPA shell as a static `index.html`, which the service worker precaches and serves
    // for every page while offline.
    prerender: { routes: ['/'] },
  },
  hooks: {
    // Error handlers of the app's own come before Nuxt's, which logs an unhandled error and
    // answers every other: one takes a failed query's values out of the error first
    // (`server/error/without-query-values.ts`), and a sign-in the rate limiter stops returns to
    // the page it started from, which says so (`server/error/sign-in-rate-limited.ts`).
    'nitro:config'(config) {
      const own = ['without-query-values', 'sign-in-rate-limited'].map((handler) =>
        fileURLToPath(new URL(`./server/error/${handler}.ts`, import.meta.url)),
      );
      config.errorHandler = [...own, ...[config.errorHandler ?? []].flat()];
    },
  },
  devtools: { enabled: true },
  security: {
    // CSRF tokens aren't needed: state-changing requests must come from the app's own pages
    // and carry its sync schema header (`server/middleware/csrf.ts`), and the session cookie is
    // `SameSite=Strict`.
    csrf: false,
    // Keyed on `CF-Connecting-IP`, which Cloudflare sets to the client's address and a client
    // can't forge, unlike the `X-Forwarded-For` Cloudflare appends to. Without Cloudflare in
    // front the header is missing, and every client shares one limit.
    // Off in development, so Vite's many module requests don't exhaust the shared bucket, and
    // for the e2e suites (`UI_E2E`, and the api suite built under Vitest), whose requests all
    // come from one address. The api suite turns it on with `NUXT_SECURITY_RATE_LIMITER` to
    // stop a sign-in.
    rateLimiter:
      dev || process.env.UI_E2E || process.env.VITEST ? false : { ipHeader: 'cf-connecting-ip' },
    // The app loads and connects to its own origin only: rates come through its own server.
    // Scripts run only by the hash of the prerendered shell or the nonce of a rendered page,
    // and what those load; without `https:` and `'unsafe-inline'` a browser that can't do
    // `'strict-dynamic'` still runs nothing but the app's own scripts. The service worker
    // serves the shell without its headers, so its `<meta>` copy is the policy most pages run
    // under. The other directives keep nuxt-security's defaults, except that the ui e2e suite
    // serves plain `http://localhost`, where WebKit, unlike Chromium, would upgrade every load
    // to an `https:` nothing answers.
    headers: {
      contentSecurityPolicy: {
        'default-src': ["'self'"],
        'connect-src': ["'self'"],
        'script-src': ["'self'", "'strict-dynamic'", "'nonce-{{nonce}}'"],
        'upgrade-insecure-requests': !process.env.UI_E2E,
      },
    },
  },
  typescript: {
    // Disabled: the in-dev checker breaks under Nuxt's `/_nuxt/` base
    // (fi3ework/vite-plugin-checker#661). `type-check` still runs `vue-tsc` in CI.
    typeCheck: false,
    tsConfig: {
      // Adds unit tests to the app tsconfig; `test/nuxt` is already included by Nuxt. The
      // service worker has a tsconfig of its own, for its own global scope.
      include: ['../test/unit/**/*'],
      exclude: ['../app/service-worker/sw.ts'],
    },
  },
});
