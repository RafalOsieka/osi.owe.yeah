import { defineConfig, devices } from '@playwright/test';
import { generateVAPIDKeys } from 'web-push';
import { UI_FRANKFURTER_PORT } from './test/e2e/harness/frankfurter';
import { STAND_IN_CLIENT, UI_OIDC_PORT } from './test/e2e/harness/oidc-provider';
import { DEFAULT_DATABASE_URL } from './test/e2e/harness/postgres';
import { SIGNED_IN } from './test/e2e/harness/signed-in';

const PORT = 3100;
const TEST_ENVIRONMENT_PORT = 3101;
// Push notifications need a VAPID key pair on the server; any will do here.
const vapid = generateVAPIDKeys();
const env = {
  DATABASE_URL: DEFAULT_DATABASE_URL,
  UI_E2E: '1',
  // Rates come from the stand-in the global setup starts, never from the real Frankfurter.
  NUXT_FRANKFURTER_URL: `http://127.0.0.1:${UI_FRANKFURTER_PORT}`,
  NUXT_VAPID_PUBLIC_KEY: vapid.publicKey,
  NUXT_VAPID_PRIVATE_KEY: vapid.privateKey,
  NUXT_VAPID_SUBJECT: 'mailto:test@example.com',
  // The journeys subscribe at the push-service stand-in (`fixtures.ts`), no known push service.
  NUXT_NOTIFICATIONS_ANY_ENDPOINT: 'true',
  // Journeys create Trips far faster than a person does, some with one Account.
  NUXT_TRIPS_PER_HOUR: '1000',
  // Signing in goes through the stand-in provider the global setup starts, over plain http.
  NUXT_GOOGLE_CLIENT_ID: STAND_IN_CLIENT.id,
  NUXT_GOOGLE_CLIENT_SECRET: STAND_IN_CLIENT.secret,
  NUXT_GOOGLE_ISSUER: `http://127.0.0.1:${UI_OIDC_PORT}`,
  NUXT_MICROSOFT_CLIENT_ID: STAND_IN_CLIENT.id,
  NUXT_MICROSOFT_CLIENT_SECRET: STAND_IN_CLIENT.secret,
  NUXT_MICROSOFT_ISSUER: `http://127.0.0.1:${UI_OIDC_PORT}`,
  NUXT_INSECURE_ISSUER: 'true',
  NUXT_INSECURE_COOKIES: 'true',
};

// The ui e2e suite: user journeys in a real browser against the built app and a disposable
// Postgres. The server connects lazily, so it may start before the global setup migrates and
// starts the Frankfurter stand-in.
export default defineConfig({
  testDir: 'test/e2e/ui',
  globalSetup: './test/e2e/harness/global-setup-ui.ts',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  // iOS Safari is the riskiest browser, so the offline and sync journeys, tagged `@webkit`,
  // also run in WebKit as an iPhone. Not on Windows, whose WebKit build closes the page once
  // it goes offline; CI runs them on Linux. WebKit is slower, and on CI the Conflict journey
  // can outlast the default 30 s.
  // Every journey starts signed in, as `DEFAULT_PERSON`, from the state `signed-in.setup.ts`
  // stores; a journey of signing in starts signed out instead.
  projects: [
    { name: 'setup', testMatch: /\.setup\.ts$/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], storageState: SIGNED_IN },
      dependencies: ['setup'],
    },
    ...(process.platform === 'win32'
      ? []
      : [
          {
            name: 'webkit',
            use: { ...devices['iPhone 15'], storageState: SIGNED_IN },
            dependencies: ['setup'],
            grep: /@webkit/,
            timeout: 60_000,
          },
        ]),
  ],
  // Two servers of one build, on one database: the first switched off as a test environment,
  // like production, and the second switched on (`test-environment.spec.ts`). Playwright
  // starts them in order, so the second waits for the build.
  webServer: [
    {
      command: 'nuxt build && node .output/server/index.mjs',
      url: `http://localhost:${PORT}`,
      env: { ...env, PORT: String(PORT), NUXT_ORIGIN: `http://localhost:${PORT}` },
      timeout: 300_000,
      reuseExistingServer: false,
    },
    {
      command: 'node .output/server/index.mjs',
      url: `http://localhost:${TEST_ENVIRONMENT_PORT}`,
      env: {
        ...env,
        PORT: String(TEST_ENVIRONMENT_PORT),
        NUXT_ORIGIN: `http://localhost:${TEST_ENVIRONMENT_PORT}`,
        NUXT_TEST_ENVIRONMENT: 'true',
      },
      reuseExistingServer: false,
    },
  ],
});
