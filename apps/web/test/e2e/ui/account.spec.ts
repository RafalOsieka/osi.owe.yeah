import { SYNC_SCHEMA_HEADER, SYNC_SCHEMA_VERSION } from '@osi/owe-yeah-domain';
import type { Page } from '@playwright/test';
import { v7 as uuidv7 } from 'uuid';
import { DEFAULT_PERSON, personCookie, UI_OIDC_PORT } from '../harness/oidc-provider';
import { DEFAULT_DATABASE_URL, allow } from '../harness/postgres';
import { expect, test, tripFor } from './fixtures';

// The Account on a phone (#317 B-11, B-12, S-01, S-02, S-05): the avatar on My Trips opens Your
// Account, and signing out there sends what's left before the phone forgets the Trips; another
// Account signing in over unsent changes is asked first.

/** The headers of the app's requests, for a journey's own calls to the API. */
const apiHeaders = { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) };

/** How many Trips, queued changes and Account copies the device store of `page` holds. */
function deviceStoreOf(page: Page) {
  return page.evaluate(
    () =>
      new Promise<Record<string, number>>((resolve, reject) => {
        const opened = indexedDB.open('owe-yeah');
        opened.onerror = () => reject(opened.error);
        opened.onsuccess = () => {
          const tables = ['trips', 'outbox', 'account'];
          const transaction = opened.result.transaction(tables);
          const counts: Record<string, number> = {};
          for (const table of tables) {
            const counted = transaction.objectStore(table).count();
            counted.onsuccess = () => (counts[table] = counted.result);
          }
          transaction.oncomplete = () => {
            opened.result.close();
            resolve(counts);
          };
        };
      }),
  );
}

test('signing out sends the changes left, then the phone forgets the Trips until signing in again', async ({
  page,
  context,
}) => {
  await page.goto(await tripFor(page, 'Hel 2026', ['Alex', 'Ania']));
  const header = page.getByRole('banner');
  await expect(header.getByRole('button', { name: 'Everything is synced.' })).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  // Offline, an Expense waits on the phone.
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Add Expense' }).click();
  await page.getByLabel('Amount').fill('12');
  await page.getByLabel('Title').fill('Ferry');
  await page.getByRole('button', { name: 'Save Expense' }).click();
  await expect(page.getByRole('link', { name: /Ferry/ })).toContainText('not synced');

  await header.getByRole('button', { name: 'Back to My Trips' }).click();
  await header.getByRole('link', { name: 'Your Account' }).click();
  const main = page.getByRole('main');
  await expect(main).toContainText('Alex');
  await expect(main).toContainText(/alex-.+@example\.com/);
  await expect(main).toContainText('Signed in with Google. Your name and email come from there.');
  await expect(main.getByRole('heading', { name: 'Appearance' })).toBeVisible();

  await main.getByRole('button', { name: 'Sign out' }).click();
  const sheet = page.getByRole('dialog', { name: 'Sign out?' });
  await expect(sheet).toContainText(
    'This phone forgets your Trips and stops getting their Notifications. Your Trips stay in your Account: sign in again to get them back.',
  );
  await expect(sheet.getByRole('note')).toHaveText(
    "Signing out needs a connection: 1 change on this phone hasn't been sent yet.",
  );
  await expect(sheet.getByRole('button', { name: 'Sign out' })).toBeDisabled();

  await context.setOffline(false);
  await expect(sheet).toContainText('1 change on this phone is sent first.');
  await sheet.getByRole('button', { name: 'Sign out' }).click();

  // Signed out: the sign-in screen, the session gone, and nothing of the Account on the phone.
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toBeVisible();
  await expect(page).toHaveURL('/');
  await expect(header.getByRole('button', { name: 'More' })).toBeVisible();
  expect((await page.request.get('/api/me', { headers: apiHeaders })).status()).toBe(401);
  expect(await deviceStoreOf(page)).toEqual({ trips: 0, outbox: 0, account: 0 });

  // Signing in again brings the Trip back, with the Expense sent before signing out.
  await page.getByRole('link', { name: 'Continue with Google' }).click();
  await page.getByRole('link', { name: /Hel 2026/ }).click();
  await expect(page.getByRole('link', { name: /Ferry/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Ferry/ })).not.toContainText('not synced');
});

test('another Account signing in over unsent changes is asked first: Cancel keeps them, Delete and continue drops them', async ({
  page,
  context,
}) => {
  await page.goto(await tripFor(page, 'Rab 2026', ['Alex', 'Ania']));
  const header = page.getByRole('banner');
  await expect(header.getByRole('button', { name: 'Everything is synced.' })).toBeVisible();

  // The session is gone, and an Expense waits on the phone.
  await context.clearCookies({ name: 'owe-yeah-session' });
  await page.getByRole('link', { name: 'Add Expense' }).click();
  await page.getByLabel('Amount').fill('12');
  await page.getByLabel('Title').fill('Ferry');
  await page.getByRole('button', { name: 'Save Expense' }).click();
  await expect(header).toContainText('Not syncing · 1 change waits');

  // Tomek signs in again on the phone.
  const subject = `tomek-${uuidv7()}`;
  const tomek = { ...DEFAULT_PERSON, subject, email: `${subject}@example.com`, name: 'Tomek' };
  allow(DEFAULT_DATABASE_URL, tomek.email);
  await context.addCookies([{ ...personCookie(tomek), url: `http://127.0.0.1:${UI_OIDC_PORT}` }]);
  const signInAgain = async () => {
    await header.getByRole('button', { name: 'Sign in again' }).click();
    await page
      .getByRole('dialog', { name: 'Sign in again to sync' })
      .getByRole('link', { name: 'Continue with Google' })
      .click();
  };
  await signInAgain();

  const asked = page.getByRole('dialog', { name: 'Delete the unsent changes?' });
  await expect(asked).toContainText(
    'This phone has 1 unsent change by Alex. Signing in as Tomek deletes it. Cancel signs out, and it waits for Alex to sign in again.',
  );
  await asked.getByRole('button', { name: 'Cancel' }).click();

  await expect(asked).toBeHidden();
  await expect(header).toContainText('Not syncing · 1 change waits');
  expect((await page.request.get('/api/me', { headers: apiHeaders })).status()).toBe(401);

  await signInAgain();
  await asked.getByRole('button', { name: 'Delete and continue' }).click();

  await expect(asked).toBeHidden();
  await page.goto('/');
  await expect(header.getByRole('link', { name: 'Your Account' })).toContainText('T');
  await expect(header).not.toContainText('Not syncing');
  await expect(page.getByRole('link', { name: /Rab 2026/ })).toBeHidden();
  await expect(page.getByRole('link', { name: 'New Trip' })).toBeVisible();
});
