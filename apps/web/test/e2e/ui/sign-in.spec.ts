import type { BrowserContext } from '@playwright/test';
import { DEFAULT_PERSON, personCookie, UI_OIDC_PORT, type Person } from '../harness/oidc-provider';
import { SIGNED_IN, SIGNED_OUT } from '../harness/signed-in';
import { expect, test, tripFor } from './fixtures';

// Journeys of signing in through the stand-in provider, on a device that never has.

test.use({ storageState: SIGNED_OUT });

/** Makes this browser sign in as `person` at the stand-in provider. */
async function signInAs(context: BrowserContext, person: Person): Promise<void> {
  await context.addCookies([{ ...personCookie(person), url: `http://127.0.0.1:${UI_OIDC_PORT}` }]);
}

test("a Trip's address opened signed out shows the sign-in screen, and signing in lands on the Trip @webkit", async ({
  page,
  browser,
}) => {
  // A Trip of the person who signs in, made on their other device.
  const phone = await browser.newContext({ storageState: SIGNED_IN });
  const address = await tripFor(await phone.newPage(), 'Hel 2026', ['Ania', 'Kasia']);
  await phone.close();
  // As an old Trip link has it, the address keeps its fragment.
  const link = `${address}#an-old-trip-link-token`;

  await page.goto(link);

  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: "Split a Trip's Expenses among its Participants" }),
  ).toBeVisible();
  await expect(main).toContainText(
    'No password: sign in with an account you already have. Your Trips follow you to every device.',
  );
  await expect(page).toHaveURL(link);
  await expect(main.getByRole('link', { name: 'Continue with Microsoft' })).toBeVisible();
  await main.getByRole('link', { name: 'Continue with Google' }).click();

  // Back on the Trip, which the device brings from the server.
  await expect(page.getByRole('banner')).toContainText('You are Ania · EUR');
  await expect(page).toHaveURL(link);
  const cookies = await page.context().cookies();
  expect(cookies.map(({ name, httpOnly, sameSite }) => ({ name, httpOnly, sameSite }))).toEqual([
    { name: 'owe-yeah-session', httpOnly: true, sameSite: 'Strict' },
  ]);

  // Signed in, the device stays so on its next open.
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'New Trip' })).toBeVisible();
});

test('offline, signing in is disabled and says it needs a connection @webkit', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();

  for (const name of ['Continue with Google', 'Continue with Microsoft']) {
    await expect(page.getByRole('button', { name })).toBeDisabled();
  }
  await expect(page.getByRole('note')).toHaveText(
    "Signing in needs a connection. Once you're signed in, Owe Yeah works offline.",
  );

  await context.setOffline(false);
  for (const name of ['Continue with Google', 'Continue with Microsoft']) {
    await expect(page.getByRole('link', { name })).toBeEnabled();
  }
  await expect(page.getByRole('note')).toBeHidden();
});

test("an email not on the Allowlist can't create an Account, and another account can sign in", async ({
  page,
  context,
}) => {
  await signInAs(context, {
    looksLike: 'google',
    subject: 'kasia-nowak',
    email: 'Kasia.Nowak@o2.pl',
    emailVerified: true,
    name: 'Kasia',
  });
  await page.goto('/trips/new');

  await page.getByRole('link', { name: 'Continue with Google' }).click();

  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: "This email can't create an Account yet" }),
  ).toBeVisible();
  await expect(main).toContainText(
    "Owe Yeah is open to a few people while it's being tested. You signed in as kasia.nowak@o2.pl, and nothing was saved.",
  );
  await expect(main.getByRole('link', { name: 'owe-yeah@osieka.dev' })).toHaveAttribute(
    'href',
    'mailto:owe-yeah@osieka.dev',
  );
  await expect(main.getByRole('link', { name: 'How we use your email' })).toHaveAttribute(
    'href',
    '/privacy',
  );
  // The email went no further than the address's fragment, which the app has dropped.
  await expect(page).toHaveURL('/trips/new');
  expect(await context.cookies('http://localhost:3100')).toEqual([]);

  // The default person is on the Allowlist.
  await context.clearCookies({ domain: '127.0.0.1' });
  await main.getByRole('button', { name: 'Sign in with another account' }).click();
  await main.getByRole('link', { name: 'Continue with Google' }).click();
  await expect(page.getByLabel('Trip name')).toBeVisible();
});

test('a sign-in whose email another Account has names the provider to sign in with instead', async ({
  page,
  context,
}) => {
  // The default person's email, which their Google Account has, at Microsoft.
  await signInAs(context, { ...DEFAULT_PERSON, looksLike: 'microsoft', subject: 'alex-oid' });
  await page.goto('/trips/new');

  await page.getByRole('link', { name: 'Continue with Microsoft' }).click();

  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'This email already has an Account' }),
  ).toBeVisible();
  await expect(main).toContainText(
    'alex@example.com already signs in with Google. Sign in with Google instead.',
  );
  await expect(main.getByRole('link', { name: 'Continue with Microsoft' })).toBeHidden();
  await expect(page).toHaveURL('/trips/new');
  expect(await context.cookies('http://localhost:3100')).toEqual([]);

  await context.clearCookies({ domain: '127.0.0.1' });
  await main.getByRole('link', { name: 'Continue with Google' }).click();
  await expect(page.getByLabel('Trip name')).toBeVisible();
});

test('a sign-in the rate limiter stopped lands back on the sign-in screen, saying so', async ({
  page,
}) => {
  // As the server's error handler returns it: the limiter is off in this suite.
  await page.goto('/trips/new#refused=rateLimited');

  const main = page.getByRole('main');
  await expect(main.getByRole('note')).toHaveText(
    'Too many sign-ins from this network. Try again in a few minutes.',
  );
  await expect(main.getByRole('link', { name: 'Continue with Google' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Continue with Microsoft' })).toBeVisible();
  await expect(page).toHaveURL('/trips/new');
});

test('the privacy notice and the terms open without signing in', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy notice', level: 1 })).toBeVisible();

  await page.goto('/terms');
  await expect(page.getByRole('heading', { name: 'Terms of service', level: 1 })).toBeVisible();
});
