import { SYNC_SCHEMA_HEADER, SYNC_SCHEMA_VERSION } from '@osi/owe-yeah-domain';
import { test as base, expect } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { v7 as uuidv7 } from 'uuid';
import { createDatabaseClient } from '../../../server/db/client';
import { join, removeFromTrip, signedInAccount } from '../../db/database';
import { DEFAULT_PERSON, personCookie, UI_OIDC_PORT } from '../harness/oidc-provider';
import type { Person } from '../harness/oidc-provider';
import { DEFAULT_DATABASE_URL, allow } from '../harness/postgres';
import { startPushService } from '../harness/push-service';
import { SIGNED_IN, SIGNED_OUT } from '../harness/signed-in';
import { change, creation, newTrip, participant, plainExpense } from '../harness/trip-builders';

/** Another person's Account, and what joins it to a Trip or takes it out (`test`'s `accounts`). */
export type TestAccounts = {
  /** A new Account called `name`, signed in: its id, and the cookie its device sends. */
  signedIn(name: string): Promise<{ accountId: string; cookie: string }>;
  /** Makes the Account `accountId` the Participant `participantId` of its Trip. */
  join(accountId: string, participantId: string): Promise<void>;
  /** Takes the Account `accountId` out of the Trip `tripId`, keeping its Participant. */
  removeFromTrip(accountId: string, tripId: string): Promise<void>;
};

/** Where the stand-in OIDC provider of the ui suite serves. */
const OIDC_URL = `http://127.0.0.1:${UI_OIDC_PORT}`;

export { expect };

/** The push-service stand-in a worker's journeys subscribe at (`test/e2e/harness`). */
export type PushService = Awaited<ReturnType<typeof startPushService>>;

declare global {
  interface Window {
    /** What the app last passed to the share sheet, which tests stand in for. */
    shared?: ShareData;
  }
}

/**
 * Playwright's `test` for the ui suite: a test fails when the Content Security Policy blocks
 * anything on its pages, which the browser only reports in the console. It watches the test's
 * own context and every context the test opens with `browser.newContext()`.
 *
 * The share sheet is the OS's: the test's page stands in for it, so each run sees one whatever
 * the host, and keeps what the app shared in `window.shared`.
 *
 * `pushService` is the worker's push-service stand-in. The servers send to any endpoint in this
 * suite, so it needs no port known in advance: a journey subscribes at it with real keys and
 * reads what the server sent each device.
 *
 * `accounts` reaches the servers' database for what a journey needs without its screens:
 * another person's Account, signed in on a device of its own without a browser, joining a Trip
 * as an Invitation does, and taking an Account out of one, as removal does.
 *
 * A journey that starts signed in (`SIGNED_IN`, the projects' default) starts as a person of its
 * own, Alex, signed in through the stand-in provider, which signs this browser in as them again
 * later: My Trips follows the Account, so journeys sharing one would see each other's Trips.
 */
export const test = base.extend<
  { failOnCspViolation: undefined; shareSheet: undefined },
  { pushService: PushService; accounts: TestAccounts }
>({
  failOnCspViolation: [
    async ({ browser, context }, use) => {
      const violations: Array<string> = [];
      const watch = (watched: BrowserContext) =>
        watched.on('console', (message) => {
          if (/Content.Security.Policy/i.test(message.text())) {
            violations.push(message.text());
          }
        });
      watch(context);
      browser.on('context', watch);
      await use(undefined);
      browser.off('context', watch);
      expect(violations, 'Content Security Policy violations').toEqual([]);
    },
    { auto: true },
  ],
  shareSheet: [
    async ({ page }, use) => {
      await page.addInitScript(() => {
        navigator.share = async (data) => {
          window.shared = data;
        };
      });
      await use(undefined);
    },
    { auto: true },
  ],
  storageState: async ({ storageState, browser, baseURL }, use) => {
    if (storageState !== SIGNED_IN) {
      return use(storageState);
    }
    const subject = `alex-${uuidv7()}`;
    const person = { ...DEFAULT_PERSON, subject, email: `${subject}@example.com` };
    allow(DEFAULT_DATABASE_URL, person.email);
    const context = await browser.newContext({ storageState: SIGNED_OUT, baseURL });
    await context.addCookies([{ ...personCookie(person), url: OIDC_URL }]);
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('link', { name: 'Continue with Google' }).click();
    await expect(page.getByRole('link', { name: 'New Trip' })).toBeVisible();
    const state = await context.storageState();
    await context.close();
    await use(state);
  },
  pushService: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern.
    async ({}, use) => {
      const pushService = await startPushService();
      await use(pushService);
      await pushService.close();
    },
    { scope: 'worker' },
  ],
  accounts: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern.
    async ({}, use) => {
      const { db, sql } = createDatabaseClient(DEFAULT_DATABASE_URL, 1);
      await use({
        async signedIn(name) {
          const { accountId, session } = await signedInAccount(db, name);
          // As the session cookie is called over plain http, as in this suite.
          return { accountId, cookie: `owe-yeah-session=${session}` };
        },
        join: (accountId, participantId) => join(db, accountId, participantId),
        removeFromTrip: (accountId, tripId) => removeFromTrip(db, accountId, tripId),
      });
      await sql.end({ timeout: 5 });
    },
    { scope: 'worker' },
  ],
});

/**
 * Creates a Trip as another device of the Account signed in on `page` would, by its first push,
 * so that Account is its Owner and its first Participant is "you": with `expenses` Expenses of
 * `amount` minor units paid for everyone by the Participant called `paidBy`, or by you, one per
 * day back from 1 July 2026. Returns the Trip's address.
 */
export async function tripWithExpenses(
  page: Page,
  name: string,
  participants: ReadonlyArray<string>,
  expenses: ReadonlyArray<{ title: string; amount: number; paidBy?: string }> = [],
): Promise<string> {
  const trip = newTrip(
    name,
    participants.map((added) => participant(added)),
  );
  const [you] = trip.participants;
  const named = (name?: string) => trip.participants.find((added) => added.name === name);
  const changes = [
    ...creation(trip),
    ...expenses.map(({ title, amount, paidBy }, index) =>
      change({
        ...plainExpense(named(paidBy) ?? you!, trip.participants, { title, unitPrice: amount }),
        time: {
          instant: new Date(Date.UTC(2026, 6, 1 - index, 10)).toISOString(),
          zone: 'Europe/Zagreb',
        },
      }),
    ),
  ];
  const pushed = await page.request.post(`/api/trips/${trip.id}/push`, {
    headers: { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) },
    data: { changes },
  });
  expect(pushed.ok()).toBe(true);
  return `/trips/${trip.id}`;
}

/** Creates a Trip as another device of `page`'s Account would, and returns its address. */
export function tripFor(
  page: Page,
  name: string,
  participants: ReadonlyArray<string>,
): Promise<string> {
  return tripWithExpenses(page, name, participants);
}

/**
 * Signs `person` in on a new device, a browser context of its own, through the stand-in
 * provider: its page, on My Trips.
 */
export async function signedInAs(browser: Browser, person: Person): Promise<Page> {
  allow(DEFAULT_DATABASE_URL, person.email);
  const context = await browser.newContext({ storageState: SIGNED_OUT });
  await context.addCookies([{ ...personCookie(person), url: OIDC_URL }]);
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('link', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('link', { name: 'New Trip' })).toBeVisible();
  return page;
}

/** Creates a Trip through New Trip, as `me`, and lands on it. */
export async function createTrip(
  page: Page,
  name: string,
  me: string,
  others: ReadonlyArray<string>,
): Promise<void> {
  await page.goto('/trips/new');
  await page.getByLabel('Trip name').fill(name);
  await page.getByLabel('Your name').fill(me);
  for (const [index, other] of others.entries()) {
    if (index > 0) {
      await page.getByRole('button', { name: 'Add another Participant' }).click();
    }
    await page.getByLabel(`Participant ${index + 2}`).fill(other);
  }
  await page.getByRole('button', { name: 'Create Trip' }).click();
  await expect(page.getByRole('banner')).toContainText(`You are ${me}`);
}
