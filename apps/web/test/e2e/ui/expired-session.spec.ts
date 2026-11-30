import type { Page } from '@playwright/test';
import { expect, test, tripFor } from './fixtures';

// The journey of a session that expired, or was lost: the device keeps its Trips and changes,
// which wait until the same Account signs in again (#317 B-13 to B-15).

/** Saves a plain Expense of `amount` called `title` in the Trip open on `page`. */
async function addExpense(page: Page, title: string, amount: string): Promise<void> {
  await page.getByRole('link', { name: 'Add Expense' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Save Expense' }).click();
  await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
}

test('changes made once the session is gone wait on the phone, and send once signed in again @webkit', async ({
  page,
  context,
  browser,
}) => {
  const address = await tripFor(page, 'Hel 2026', ['Kasia', 'Ania']);
  await page.goto(address);
  const header = page.getByRole('banner');
  await expect(header.getByRole('button', { name: 'Everything is synced.' })).toBeVisible();

  // The device loses its session, as when it expires: the server refuses the next sync.
  await context.clearCookies({ name: 'owe-yeah-session' });
  await addExpense(page, 'Ferry', '12');
  await addExpense(page, 'Lunch', '30');

  await expect(header).toContainText('Not syncing · 2 changes wait');
  await header.getByRole('button', { name: "Not syncing: you're signed out" }).click();
  await expect(header).toContainText('Your 2 changes stay on this phone. Sign in again to sync.');
  await page.keyboard.press('Escape');

  // Opened again, the app keeps its Trips rather than the sign-in screen.
  await page.goto('/');
  await expect(header).toContainText('Not syncing · 2 changes wait');
  await expect(page.getByRole('link', { name: /Hel 2026/ })).toContainText('2 not synced');

  await header.getByRole('button', { name: 'Sign in again' }).click();
  const sheet = page.getByRole('dialog', { name: 'Sign in again to sync' });
  await expect(sheet).toContainText(
    /Use the account you signed in with before \(alex-.+@example\.com\)\. Your 2 unsent changes stay on this phone and send once you're back\./,
  );
  await sheet.getByRole('link', { name: 'Continue with Google' }).click();

  // Back on My Trips, signed in: the changes have gone to the server.
  await expect(page.getByRole('link', { name: /Hel 2026/ })).toBeVisible();
  await expect(header).not.toContainText('Not syncing');
  await expect(page.getByRole('link', { name: /Hel 2026/ })).not.toContainText('not synced');

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(address);
  await expect(otherPage.getByRole('link', { name: /Ferry/ })).toBeVisible();
  await expect(otherPage.getByRole('link', { name: /Lunch/ })).toBeVisible();
  await other.close();
});

test('a sign-in again the server refused says why', async ({ page, context }) => {
  await page.goto(await tripFor(page, 'Rab 2026', ['Kasia', 'Ania']));
  const header = page.getByRole('banner');
  await expect(header).toContainText('You are Kasia');
  await context.clearCookies({ name: 'owe-yeah-session' });
  await page.reload();
  await expect(header).toContainText('Not syncing');

  // Each as the sign-in callback returns it. The rate limiter's opens the sheet again.
  await page.goto('/#refused=rateLimited');
  const sheet = page.getByRole('dialog', { name: 'Sign in again to sync' });
  await expect(sheet.getByRole('note')).toHaveText(
    'Too many sign-ins from this network. Try again in a few minutes.',
  );

  await page.goto('/trips/new#refused=emailTaken&email=alex%40example.com&provider=google');
  const main = page.getByRole('main');
  await expect(main).toContainText(
    'alex@example.com already signs in with Google. Sign in with Google instead.',
  );
  await main.getByRole('link', { name: 'Continue with Google' }).click();

  await expect(page.getByLabel('Trip name')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Rab 2026/ })).toBeVisible();
  await expect(page.getByRole('banner')).not.toContainText('Not syncing');
});
