import {
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  newInvitationSchema,
  type InvitationRequest,
} from '@osi/owe-yeah-domain';
import type { Browser, Page } from '@playwright/test';
import { personCookie, UI_OIDC_PORT, type Person } from '../harness/oidc-provider';
import { allow, DEFAULT_DATABASE_URL } from '../harness/postgres';
import { SIGNED_OUT } from '../harness/signed-in';
import { participant } from '../harness/trip-builders';
import { expect, test, tripFor } from './fixtures';

// Journeys of an Invitation: an Admin inviting someone, and that person opening its link on a
// phone of their own, signing in through the stand-in provider.

/** A person who opens an Invitation: their own Google account, under `email`. */
function invited(name: string, email: string): Person {
  return { looksLike: 'google', subject: email, email, emailVerified: true, name };
}

/** A phone that never signed in, which signs in as `person` at the stand-in: its page. */
async function phoneOf(browser: Browser, person: Person): Promise<Page> {
  const context = await browser.newContext({ storageState: SIGNED_OUT });
  await context.addCookies([{ ...personCookie(person), url: `http://127.0.0.1:${UI_OIDC_PORT}` }]);
  return context.newPage();
}

/**
 * The link of a new Invitation to the Trip at `address` for someone new called `name`, made as
 * the Trip's Owner signed in on `page` would make it on the Invite page.
 */
async function invitationLink(page: Page, address: string, name: string, email: string) {
  const request: InvitationRequest = { participant: { kind: 'new', ...participant(name) }, email };
  const created = await page.request.post(`/api${address}/invitations`, {
    headers: { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) },
    data: request,
  });
  expect(created.ok()).toBe(true);
  const { id, token } = newInvitationSchema.parse(await created.json());
  return `/invitations/${id}#${token}`;
}

test('an Admin invites someone new, who joins as them by signing in with its email', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Hel 2026', ['Alex', 'Ania']);
  await page.goto(`${address}/settings`);
  await page.getByRole('link', { name: 'Invite' }).click();

  await page.getByLabel('Their name in this Trip').fill('Bartek');
  await expect(page.getByRole('main')).toContainText(
    'Without an email the link only shows the Trip read-only.',
  );
  await page.getByLabel('Email (optional)').fill('Bartek.Nowak@example.com');
  await expect(page.getByRole('main')).toContainText(
    'Signing in with this email joins the Trip. Anyone else who opens the link sees it read-only.',
  );
  await page.getByRole('button', { name: 'Create Invitation' }).click();

  const sheet = page.getByRole('dialog', { name: 'Invitation for Bartek' });
  await expect(sheet).toContainText(
    'Send this link to Bartek. Signing in as bartek.nowak@example.com joins the Trip',
  );
  await expect(sheet.getByRole('img', { name: "QR code of the Invitation's link" })).toBeVisible();
  await expect(sheet.getByRole('note')).toHaveText(
    'This link shows only now. To send it again later, use Replace link, which also stops this one.',
  );
  await sheet.getByRole('button', { name: 'Share link' }).click();
  const link = await page.evaluate(() => window.shared?.url ?? '');
  expect(link).toMatch(/\/invitations\/[\da-f-]{36}#[\w-]{43}$/);
  await sheet.getByRole('button', { name: 'Done' }).click();
  // Back on the Trip tab, which has Bartek already: Expenses can be entered for him.
  await expect(page).toHaveURL(`${address}/settings`);
  await expect(page.getByRole('button', { name: 'Bartek' })).toBeVisible();

  // Bartek's phone, which never signed in. Invitations ignore the Allowlist, which only lets
  // him create an Account.
  const bartek = invited('Bartek Nowak', 'bartek.nowak@example.com');
  allow(DEFAULT_DATABASE_URL, bartek.email);
  const phone = await phoneOf(browser, bartek);
  await phone.goto(link);

  const main = phone.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Hel 2026' })).toBeVisible();
  await expect(main).toContainText("You're invited as Bartek");
  await expect(main.getByRole('heading', { name: 'Join as Bartek' })).toBeVisible();
  await expect(main).toContainText(
    'Sign in with bartek.nowak@example.com. The Expenses entered for Bartek stay theirs, and you can add and edit too.',
  );
  await expect(main).toContainText('An Admin of the Trip added your email to this Invitation.');
  await main.getByRole('link', { name: 'Continue with Google' }).click();

  // Joined: the Trip opens, as Bartek.
  await expect(phone.getByRole('banner')).toContainText('You are Bartek · EUR');
  await expect(phone).toHaveURL(address);

  // Joined, the link no longer works, and says so without naming the Trip.
  await phone.goto(link);
  await expect(main.getByText('This Invitation no longer works')).toBeVisible();
  await expect(main).toContainText('Ask someone in the Trip for a new one.');
  await expect(main).not.toContainText('Hel 2026');
  await expect(main.getByRole('link', { name: 'My Trips' })).toBeVisible();
  await phone.context().close();
});

test('a sign-in through an Invitation the Allowlist refuses keeps the way back to the Invitation', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Rügen 2026', ['Alex']);
  const link = await invitationLink(page, address, 'Ola', 'ola@o2.pl');
  const phone = await phoneOf(browser, invited('Ola', 'ola@o2.pl'));
  await phone.goto(link);

  const main = phone.getByRole('main');
  await main.getByRole('link', { name: 'Continue with Google' }).click();

  await expect(
    main.getByRole('heading', { name: "This email can't create an Account yet" }),
  ).toBeVisible();
  // The address holds the Invitation's token again, not the refusal.
  await expect(phone).toHaveURL(link);
  await main.getByRole('button', { name: 'Sign in with another account' }).click();
  await expect(main.getByRole('heading', { name: 'Join as Ola' })).toBeVisible();
  await phone.context().close();
});

test('an Invitation that no longer works offers signing in, and offline the link needs a connection', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Sopot 2026', ['Alex']);
  const link = await invitationLink(page, address, 'Ewa', 'ewa@example.com');
  const phone = await phoneOf(browser, invited('Ewa', 'ewa@example.com'));
  const [path] = link.split('#');

  await phone.goto(`${path}#${'a'.repeat(43)}`);
  const main = phone.getByRole('main');
  await expect(main.getByText('This Invitation no longer works')).toBeVisible();
  await expect(main.getByRole('link', { name: 'Sign in' })).toBeVisible();

  await phone.goto(link);
  await expect(main.getByRole('heading', { name: 'Join as Ewa' })).toBeVisible();
  await phone.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await phone.context().setOffline(true);
  await phone.reload();
  await expect(main.getByText('Opening an Invitation needs a connection')).toBeVisible();
  await phone.context().close();
});
