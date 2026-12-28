import {
  meResponseSchema,
  pullResponseSchema,
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
} from '@osi/owe-yeah-domain';
import { request as apiRequest } from '@playwright/test';
import type { Page } from '@playwright/test';
import { v7 as uuidv7 } from 'uuid';
import { expect, signedInAs, test, tripFor, tripWithExpenses } from './fixtures';
import type { PushService } from './fixtures';

// Journeys of who sees a Trip and who "you" are in it, both decided by the Account (ADR 0007),
// and the Notifications and Reminders that follow it.

/**
 * Stands in for the browser's notification permission and push subscription: headless Chromium
 * reports notifications blocked, and can't reach a push service. The browser subscribes at
 * `pushService` instead, with keys it can encrypt for. The permission is granted until
 * `setNotificationPermission` changes it, and lasts past a reload.
 */
async function standInForNotifications(page: Page, pushService: PushService): Promise<void> {
  const pushSubscription = pushService.subscription(uuidv7());
  await page.addInitScript((subscriptionJson) => {
    Object.defineProperty(Notification, 'permission', {
      get: () => localStorage.getItem('test-notification-permission') ?? 'granted',
    });
    Notification.requestPermission = async () => Notification.permission;
    const subscription: PushSubscription = {
      endpoint: subscriptionJson.endpoint,
      expirationTime: null,
      options: { applicationServerKey: null, userVisibleOnly: true },
      getKey: () => null,
      toJSON: () => subscriptionJson,
      unsubscribe: async () => true,
    };
    PushManager.prototype.subscribe = async () => subscription;
    PushManager.prototype.getSubscription = async () => null;
  }, pushSubscription);
}

/** Allows or blocks notifications for the app, as the browser's site settings do. */
async function setNotificationPermission(
  page: Page,
  permission: NotificationPermission,
): Promise<void> {
  await page.evaluate(
    (value) => localStorage.setItem('test-notification-permission', value),
    permission,
  );
}

test('a new Trip lands on its empty Expenses tab, you its creator, named as your Account', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'New Trip' }).click();
  await page.getByLabel('Trip name').fill('Croatia 2026');
  // "Your name" comes from the Account, and can be changed for this Trip.
  await expect(page.getByLabel('Your name')).toHaveValue('Alex');
  await page.getByLabel('Your name').fill('Ania');
  await page.getByLabel('Participant 2').fill('Kasia');
  await page.getByRole('button', { name: 'Create Trip' }).click();

  const header = page.getByRole('banner');
  await expect(header.getByRole('heading', { name: 'Croatia 2026' })).toBeVisible();
  await expect(header).toContainText('You are Ania · EUR');
  await expect(page).toHaveURL(/\/trips\/[\w-]+$/);
  // The empty state's Add Expense, not the floating one as well.
  await expect(page.getByRole('link', { name: 'Add Expense' })).toHaveCount(1);
  await expect(page.getByText('No Expenses yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Expenses' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  // Back from the Trip goes to My Trips, not to the finished form.
  await header.getByRole('button', { name: 'Back to My Trips' }).click();
  await expect(page).toHaveURL('/');
  const row = page.getByRole('link', { name: /Croatia 2026/ });
  await expect(row).toContainText('No Expenses yet');
  // Reopened, the Trip still knows who you are: the server says so too, once it has synced.
  await row.click();
  await expect(header).toContainText('You are Ania · EUR');
});

test("a Trip's address, an old Trip link's too, opens it for its Account, and tells anyone else they're not in it", async ({
  page,
  browser,
}) => {
  // With an Expense, so My Trips has a balance to show.
  const address = await tripWithExpenses(
    page,
    'Tatry 2026',
    ['Kasia', 'Ania'],
    [{ title: 'Hut', amount: 2000 }],
  );

  // A device that doesn't have it yet brings it from the server, and keeps it.
  await page.goto(`${address}#an-old-trip-link-token`);
  const header = page.getByRole('banner');
  await expect(header).toContainText('You are Kasia · EUR');
  await header.getByRole('button', { name: 'Back to My Trips' }).click();
  await expect(page.getByRole('link', { name: /Tatry 2026/ })).toContainText("You're owed");

  // Signed in with another Account, the address shows nothing of the Trip.
  const ewas = await signedInAs(browser, {
    looksLike: 'google',
    subject: 'ewa',
    email: 'ewa@example.com',
    emailVerified: true,
    name: 'Ewa',
  });
  await ewas.goto(address);
  await expect(ewas.getByRole('heading', { name: "You're not in this Trip" })).toBeVisible();
  await expect(ewas.getByText('Ask an Admin of the Trip for an Invitation.')).toBeVisible();
  await expect(ewas.getByText('Tatry 2026')).toHaveCount(0);
  await ewas.getByRole('link', { name: 'My Trips' }).click();
  await expect(ewas).toHaveURL('/');
  await ewas.context().close();
});

test("a Trip you're no longer in leaves the phone with the changes made on it, and My Trips says so @webkit", async ({
  page,
  context,
  accounts,
}) => {
  const address = await tripFor(page, 'Lisbon 2026', ['Kasia', 'Ania']);
  const asked = await page.request.get('/api/me', {
    headers: { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) },
  });
  const me = meResponseSchema.parse(await asked.json());
  await page.goto(address);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const header = page.getByRole('banner');
  await expect(header.getByRole('button', { name: 'Everything is synced.' })).toBeVisible();

  // Offline, the phone queues two Expenses, while the Account is taken out of the Trip.
  await context.setOffline(true);
  for (const [title, amount] of [
    ['Ferry', '12'],
    ['Lunch', '30'],
  ] as const) {
    await page.getByRole('link', { name: 'Add Expense' }).click();
    await page.getByLabel('Amount').fill(amount);
    await page.getByLabel('Title').fill(title);
    await page.getByRole('button', { name: 'Save Expense' }).click();
    await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
  }
  await accounts.removeFromTrip(me.id, address.replace('/trips/', ''));

  // Back online, the open Trip syncs, leaves the phone and returns to My Trips.
  await context.setOffline(false);
  await expect(page).toHaveURL('/');
  const notice = page.getByRole('listitem').filter({ hasText: "You're no longer in Lisbon 2026." });
  await expect(notice).toHaveText(
    "You're no longer in Lisbon 2026. 2 changes made on this phone weren't saved.",
  );
  await expect(page.getByRole('link', { name: /Lisbon 2026/ })).toHaveCount(0);

  // It stays until dismissed.
  await page.reload();
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Close' }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: 'New Trip' })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('notifications are turned on and off from the Trip tab', async ({ page, pushService }) => {
  await standInForNotifications(page, pushService);
  await page.goto(await tripFor(page, 'Mazury 2026', ['Kasia', 'Ania']));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  // The toggle lives on the Trip tab: off, then turned on from its explanation, and off.
  await page.getByRole('link', { name: 'Trip', exact: true }).click();
  const row = page.getByRole('link', { name: /Notifications/ });
  await expect(row).toContainText('Off');
  await row.click();
  await expect(page.getByRole('main')).toContainText('Get notified when someone else adds');
  await page.getByRole('button', { name: 'Turn on Notifications' }).click();
  await expect(row).toContainText('On');
  await row.click();
  await page.getByRole('button', { name: 'Turn off Notifications' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(row).toContainText('Off');
});

test('notifications turned on say Blocked once the browser blocks them, and On again once allowed and checked', async ({
  page,
  pushService,
}) => {
  await standInForNotifications(page, pushService);
  await page.goto(await tripFor(page, 'Mazury 2026', ['Kasia', 'Ania']));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole('link', { name: 'Trip', exact: true }).click();
  const row = page.getByRole('link', { name: /Notifications/ });
  await row.click();
  await page.getByRole('button', { name: 'Turn on Notifications' }).click();
  await expect(row).toContainText('On');

  // Blocked in the browser's site settings afterwards: the row and the page say so, with the
  // steps to unblock, instead of "On".
  await setNotificationPermission(page, 'denied');
  await page.reload();
  await expect(row).toContainText('Blocked');
  await row.click();
  const main = page.getByRole('main');
  await expect(main).toContainText('Blocked');
  await expect(main).toContainText('To unblock them:');
  await expect(main).not.toContainText("You're notified about changes");

  // Allowed again: "Check again" brings them back, with no need to tap "Turn on".
  await setNotificationPermission(page, 'granted');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(row).toContainText('On');
});

test('Remind shares a message while the debtor cannot be notified, then sends one Reminder a day; a tapped one highlights its suggestion', async ({
  page,
  pushService,
  accounts,
}) => {
  // Kasia paid 24.50 for herself and Ania: Ania pays Kasia 12.25.
  const path = await tripWithExpenses(
    page,
    'Hel 2026',
    ['Kasia', 'Ania'],
    [{ title: 'Lidl', amount: 2450 }],
  );
  // Its Participants' ids, from the Trip as the server has it.
  const headers = { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) };
  const pulled = pullResponseSchema.parse(
    await (await page.request.get(`/api${path}`, { headers })).json(),
  );
  const { trip } = pulled;
  const [kasia, ania] = trip?.participants ?? [];
  if (!trip || !kasia || !ania) {
    throw new Error('The Trip has no Kasia and Ania');
  }
  const tripId = trip.id;

  await page.goto(path);
  await page.getByRole('link', { name: 'Balances' }).click();
  const toSettle = page.getByRole('region', { name: 'To settle' });
  const row = toSettle.getByRole('listitem');
  await expect(row).toContainText(/Ania → you\s*€12.25/);

  // No device of Ania's can be notified: the list says so once, and Remind shares a message
  // with the Trip's address.
  await expect(toSettle).toContainText(
    "Remind lets you share a message with Ania, who can't get Notifications.",
  );
  await row.getByRole('button', { name: 'Remind Ania with a message you share' }).click();
  const shared = await page.evaluate(() => window.shared?.text);
  expect(shared).toBe(
    `Hi Ania, a quick reminder: you owe me €12.25 for Hel 2026.\n${new URL(path, page.url()).href}`,
  );

  // Once Ania has joined and her phone has notifications on, Remind notifies her, once a day.
  const anias = await accounts.signedIn('Ania');
  await accounts.join(anias.accountId, ania.id);
  const aniasPhone = uuidv7();
  const aniasDevice = await apiRequest.newContext({
    baseURL: new URL(page.url()).origin,
    extraHTTPHeaders: { ...headers, cookie: anias.cookie },
  });
  const subscribed = await aniasDevice.put(`/api/trips/${tripId}/subscription`, {
    data: pushService.subscription(aniasPhone),
  });
  expect(subscribed.ok()).toBe(true);
  await aniasDevice.dispose();
  await page.reload();
  await expect(toSettle).not.toContainText("can't get Notifications");
  await row.getByRole('button', { name: 'Remind Ania with a Notification' }).click();
  await expect(page.getByText('Reminder sent to Ania', { exact: true })).toBeVisible();
  await expect
    .poll(() => pushService.payloadsOf(aniasPhone))
    .toEqual([
      {
        kind: 'reminder',
        tripId,
        tripName: 'Hel 2026',
        currency: 'EUR',
        from: { id: kasia.id, name: 'Kasia' },
        to: ania.id,
        amount: '12.25',
      },
    ]);
  await expect(row.getByRole('button', { name: 'Reminded today' })).toBeDisabled();
  await page.reload();
  await expect(row.getByRole('button', { name: 'Reminded today' })).toBeDisabled();

  // A tapped Reminder opens Balances with its suggestion marked, Record one tap away.
  await page.goto(`${path}/balances?payer=${ania.id}&recipient=${kasia.id}`);
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect(row.getByRole('link', { name: /Record Repayment/ })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${path}/balances$`));
});
