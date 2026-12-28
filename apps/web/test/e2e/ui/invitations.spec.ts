import {
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  meResponseSchema,
  newInvitationSchema,
  pullResponseSchema,
} from '@osi/owe-yeah-domain';
import type { InvitationRequest, Participant } from '@osi/owe-yeah-domain';
import type { Browser, Page } from '@playwright/test';
import { personCookie, UI_OIDC_PORT } from '../harness/oidc-provider';
import type { Person } from '../harness/oidc-provider';
import { allow, DEFAULT_DATABASE_URL } from '../harness/postgres';
import { SIGNED_OUT } from '../harness/signed-in';
import { participant } from '../harness/trip-builders';
import { expect, signedInAs, test, tripFor, tripWithExpenses } from './fixtures';

// Journeys of an Invitation: an Admin inviting someone and managing the Invitation from the People
// page, and that person opening its link on a phone of their own, signing in through the
// stand-in provider.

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

/** The headers of the app's requests, for a journey's own calls to the API. */
const apiHeaders = { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) };

/**
 * The link of a new Invitation to the Trip at `address` for someone new called `name`, made as
 * the Trip's Owner signed in on `page` would make it on the Invite page.
 */
function invitationLink(page: Page, address: string, name: string, email: string | null) {
  return linkOfInvitation(page, address, { kind: 'new', ...participant(name) }, email);
}

/** The link of a new Invitation to the Trip at `address` for `invited`, made as on the Invite page. */
async function linkOfInvitation(
  page: Page,
  address: string,
  invited: InvitationRequest['participant'],
  email: string | null,
) {
  const request: InvitationRequest = { participant: invited, email };
  const created = await page.request.post(`/api${address}/invitations`, {
    headers: apiHeaders,
    data: request,
  });
  expect(created.ok()).toBe(true);
  const { id, token } = newInvitationSchema.parse(await created.json());
  return `/invitations/${id}#${token}`;
}

/** The Participant called `name` of the Trip at `address`, as `page`'s Account pulls it. */
async function participantNamed(page: Page, address: string, name: string): Promise<Participant> {
  const pulled = await page.request.get(`/api${address}`, { headers: apiHeaders });
  const { trip } = pullResponseSchema.parse(await pulled.json());
  const found = trip?.participants.find((named) => named.name === name);
  if (!found) {
    throw new Error(`The Trip has no ${name}`);
  }
  return found;
}

/** How many Trips the device store of the app on `page` holds. */
function tripsOnDevice(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opened = indexedDB.open('owe-yeah');
        opened.onerror = () => reject(opened.error);
        opened.onsuccess = () => {
          const stores = opened.result.objectStoreNames;
          if (!stores.contains('trips')) {
            return resolve(0);
          }
          const counted = opened.result.transaction('trips').objectStore('trips').count();
          counted.onsuccess = () => resolve(counted.result);
        };
      }),
  );
}

test('an Admin invites someone new, who joins as them by signing in with its email', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Hel 2026', ['Alex', 'Ania']);
  await page.goto(`${address}/settings`);
  await page.getByRole('link', { name: 'Invite to Trip' }).click();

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
  await expect(page.getByRole('link', { name: /Participants/ })).toContainText(
    /3 Participants\s*1 with an Account · 1 invited/,
  );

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

test('an Invitation to your email waits on My Trips, where you join it, or decline another', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Madeira 2027', ['Alex', 'Ola', 'Kasia']);
  const kasia = await participantNamed(page, address, 'Kasia');
  // Of this journey only, so a retry starts with no Invitations.
  const email = `kasia.${crypto.randomUUID().slice(0, 8)}@example.com`;
  await linkOfInvitation(page, address, { kind: 'existing', id: kasia.id }, email);
  await invitationLink(page, await tripFor(page, 'Tatry 2027', ['Alex']), 'Kasia', email);

  // Kasia signs in on her phone, with no link: both wait on My Trips.
  const phone = await signedInAs(browser, invited('Kasia', email));
  const madeira = phone.getByRole('button', { name: /Madeira 2027/ });
  await expect(madeira).toHaveAccessibleName('Madeira 2027 Invitation New');
  const tatry = phone.getByRole('button', { name: /Tatry 2027/ });
  await tatry.click();
  await phone
    .getByRole('dialog', { name: 'Join Tatry 2027?' })
    .getByRole('button', { name: 'Decline' })
    .click();
  await expect(tatry).toHaveCount(0);

  await madeira.click();
  const sheet = phone.getByRole('dialog', { name: 'Join Madeira 2027?' });
  await expect(sheet).toContainText(
    "You're invited as Kasia. Joining shows you every Expense entered for Kasia, and lets you add your own.",
  );
  await expect(sheet.getByRole('listitem')).toHaveText([/Alex$/, /Ola$/, /Kasia\s*you$/]);
  await sheet.getByRole('button', { name: 'Join as Kasia' }).click();

  // Joined: the Trip opens, as Kasia, and is on My Trips in place of its Invitation.
  await expect(phone.getByRole('banner')).toContainText('You are Kasia · EUR');
  await expect(phone).toHaveURL(address);
  await phone.getByRole('button', { name: 'Back to My Trips' }).click();
  await expect(phone.getByRole('link', { name: /Madeira 2027/ })).toBeVisible();
  await expect(madeira).toHaveCount(0);
  await expect(tatry).toHaveCount(0);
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
  await main.getByRole('button', { name: 'Sign in with another email' }).click();
  await expect(main.getByRole('heading', { name: 'Join as Ola' })).toBeVisible();

  // Refused again, the Trip can still be seen read-only, first.
  await main.getByRole('link', { name: 'Continue with Google' }).click();
  await expect(main).toContainText('You can still see Rügen 2026 as Ola, read-only.');
  await main.getByRole('button', { name: 'Continue without an Account' }).click();
  await expect(phone).toHaveURL(address);
  await expect(phone.getByRole('banner')).toContainText('You are Ola · EUR');

  // Refused from the read-only view's Join, another account is a Join away again.
  await main.getByRole('button', { name: 'Join' }).click();
  await phone.getByRole('dialog').getByRole('link', { name: 'Continue with Google' }).click();
  await expect(main).toContainText('You can still see Rügen 2026 as Ola, read-only.');
  await main.getByRole('button', { name: 'Sign in with another email' }).click();
  await expect(phone.getByRole('dialog', { name: 'Join Rügen 2026 as Ola' })).toBeVisible();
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

test('an Admin manages Invitations from the People page: invites, changes the email, replaces the link and revokes', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Gdańsk 2026', ['Alex', 'Kasia', 'Ola']);
  await page.goto(`${address}/settings`);
  const card = page.getByRole('region', { name: 'People' });
  await expect(card.getByRole('link', { name: /Participants/ })).toContainText(
    /3 Participants\s*1 with an Account/,
  );
  await card.getByRole('link', { name: /Participants/ }).click();

  await expect(page.getByRole('region', { name: 'With an Account' })).toContainText(
    /Alex\s*you\s*Owner/,
  );
  const without = page.getByRole('region', { name: 'Without an Account' });
  await expect(without).toContainText('An Invitation lets one of them join with their Expenses.');

  // Kasia, from her row: only her email is asked.
  await without.getByRole('link', { name: 'Invite Kasia' }).click();
  await expect(page.getByRole('heading', { name: 'Invite Kasia' })).toBeVisible();
  await expect(page.getByLabel('Their name in this Trip')).toHaveCount(0);
  await page.getByLabel('Email (optional)').fill('kasia@example.com');
  await page.getByRole('button', { name: 'Create Invitation' }).click();
  const sheet = page.getByRole('dialog', { name: 'Invitation for Kasia' });
  await sheet.getByRole('button', { name: 'Share link' }).click();
  const first = await page.evaluate(() => window.shared?.url ?? '');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(page).toHaveURL(`${address}/people`);
  const kasiasRow = without.getByRole('link', { name: /^Kasia/ });
  await expect(kasiasRow).toContainText('Invited · kasia@example.com');

  // Ola, without an email: a link that only shows the Trip.
  await without.getByRole('link', { name: 'Invite Ola' }).click();
  await page.getByRole('button', { name: 'Create Invitation' }).click();
  await page
    .getByRole('dialog', { name: 'Invitation for Ola' })
    .getByRole('button', { name: 'Done' })
    .click();
  await expect(without.getByRole('link', { name: /^Ola/ })).toContainText(
    'Invited · read-only link',
  );
  await without.getByRole('link', { name: /^Ola/ }).click();
  const invitation = page.getByRole('region', { name: 'Invitation' });
  await expect(invitation).toContainText(
    'No email: the link only shows the Trip read-only, as Ola. Add an email to let them join.',
  );
  await expect(invitation.getByRole('button', { name: 'Add email' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();

  // Changing Kasia's email keeps her link.
  await kasiasRow.click();
  await expect(page.getByRole('main')).toContainText(/Kasia\s*Without an Account/);
  await expect(invitation).toContainText(
    'Signing in as kasia@example.com joins as Kasia. Anyone else with the link sees the Trip read-only.',
  );
  await invitation.getByRole('button', { name: 'Change email' }).click();
  const emailSheet = page.getByRole('dialog', { name: 'Change email' });
  await expect(emailSheet).toContainText('The link stays the same');
  await emailSheet.getByLabel('Email (optional)').fill('Katarzyna@example.com');
  await emailSheet.getByRole('button', { name: 'Save email' }).click();
  await expect(invitation).toContainText('Signing in as katarzyna@example.com joins as Kasia.');
  const phone = await phoneOf(browser, invited('Kasia', 'katarzyna@example.com'));
  const phoneMain = phone.getByRole('main');
  await phone.goto(first);
  await expect(phoneMain).toContainText('Sign in with katarzyna@example.com.');

  // Replacing it makes a new link, shown once, and the old one dead.
  await invitation.getByRole('button', { name: 'Replace link' }).click();
  const replacing = page.getByRole('dialog', { name: 'Replace the link?' });
  await expect(replacing).toContainText(
    "The current link to Kasia's Invitation stops working, and you get a new one to send.",
  );
  await replacing.getByRole('button', { name: 'Replace link' }).click();
  await expect(sheet).toContainText('Signing in as katarzyna@example.com joins the Trip');
  await sheet.getByRole('button', { name: 'Share link' }).click();
  const second = await page.evaluate(() => window.shared?.url ?? '');
  expect(second).not.toBe(first);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await phone.goto(second);
  await expect(phoneMain.getByRole('heading', { name: 'Join as Kasia' })).toBeVisible();
  await phone.goto(first);
  await expect(phoneMain.getByText('This Invitation no longer works')).toBeVisible();

  // Revoking it kills the link, and Kasia can be invited again.
  await invitation.getByRole('button', { name: 'Revoke Invitation' }).click();
  const revoking = page.getByRole('dialog', { name: "Revoke Kasia's Invitation?" });
  await expect(revoking).toContainText(
    'The link stops working: no one can join as Kasia or see the Trip through it.',
  );
  await revoking.getByRole('button', { name: 'Revoke Invitation' }).click();
  await expect(invitation).toContainText('No Invitation yet.');
  await expect(invitation.getByRole('link', { name: 'Invite' })).toBeVisible();
  await phone.goto(second);
  await expect(phoneMain.getByText('This Invitation no longer works')).toBeVisible();
  await phone.context().close();

  await page.getByRole('button', { name: 'Back' }).click();
  await expect(kasiasRow).not.toContainText('Invited');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(card.getByRole('link', { name: /Participants/ })).toContainText(
    '1 with an Account · 1 invited',
  );
});

test('offline, Invitation details need a connection, while Participants are still added, renamed and removed', async ({
  page,
  context,
}) => {
  const address = await tripFor(page, 'Hel 2026', ['Alex', 'Kasia']);
  await page.goto(`${address}/people`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const without = page.getByRole('region', { name: 'Without an Account' });
  await expect(without.getByRole('link', { name: 'Invite Kasia' })).toBeVisible();

  await context.setOffline(true);
  await expect(without.getByRole('link', { name: 'Invite Kasia' })).toHaveCount(0);
  await expect(without).toContainText('Invitation details need a connection');
  await expect(page.getByRole('button', { name: 'Invite to Trip' })).toBeDisabled();
  await expect(page.getByText('Needs a connection')).toBeVisible();

  await page.getByRole('button', { name: 'Add Participant' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Ola');
  await page.getByRole('dialog').getByRole('button', { name: 'Add Participant' }).click();
  await expect(without.getByRole('link', { name: 'Ola' })).toBeVisible();

  await without.getByRole('link', { name: 'Kasia' }).click();
  const invitation = page.getByRole('region', { name: 'Invitation' });
  await expect(invitation).toContainText('Invitation details need a connection');
  await expect(invitation.getByRole('button')).toHaveCount(0);
  await page.getByLabel('Name in this Trip').fill('Katarzyna');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('main')).toContainText(/Katarzyna\s*Without an Account/);
  await page.getByRole('button', { name: 'Back' }).click();

  await without.getByRole('link', { name: 'Ola' }).click();
  await page.getByRole('button', { name: 'Remove from Trip' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove from Trip' }).click();
  await expect(page).toHaveURL(`${address}/people`);
  await expect(without.getByRole('listitem')).toHaveText([/Katarzyna$/]);

  // Back online, the queued changes sync.
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'Everything is synced.' })).toBeVisible();
});

test('someone who is not an Admin sees no Invitations, no Invite on the People page or the empty Expenses tab, and removes no one', async ({
  page,
  browser,
  accounts,
}) => {
  const address = await tripFor(page, 'Rewa 2026', ['Alex', 'Kasia', 'Ola']);
  // An Admin's empty Expenses tab offers Invite.
  await page.goto(address);
  await expect(page.getByRole('main').getByRole('link', { name: 'Invite to Trip' })).toBeVisible();
  await page.goto(`${address}/people`);
  const kasiasPage = await page
    .getByRole('region', { name: 'Without an Account' })
    .getByRole('link', { name: /^Kasia/ })
    .getAttribute('href');
  await invitationLink(page, address, 'Bartek', 'bartek@example.com');

  // Kasia joins with her own Account, which is no Admin.
  const kasia = await signedInAs(browser, invited('Kasia', 'kasia.rewa@example.com'));
  const asked = await kasia.request.get('/api/me', {
    headers: { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) },
  });
  await accounts.join(
    meResponseSchema.parse(await asked.json()).id,
    kasiasPage?.split('/').at(-1) ?? '',
  );

  await kasia.goto(address);
  await expect(kasia.getByRole('banner')).toContainText('You are Kasia');
  await expect(kasia.getByRole('main')).toContainText('No Expenses yet');
  await expect(kasia.getByRole('main').getByRole('link', { name: 'Invite' })).toHaveCount(0);

  await kasia.getByRole('link', { name: 'Trip', exact: true }).click();
  const card = kasia.getByRole('region', { name: 'People' });
  await expect(card.getByRole('link', { name: /Participants/ })).toContainText(
    /4 Participants\s*2 with an Account/,
  );
  await expect(card.getByRole('link', { name: 'Invite' })).toHaveCount(0);

  await card.getByRole('link', { name: /Participants/ }).click();
  const withAccount = kasia.getByRole('region', { name: 'With an Account' });
  await expect(withAccount.getByRole('listitem')).toHaveText([/Alex\s*Owner$/, /Kasia\s*you$/]);
  const without = kasia.getByRole('region', { name: 'Without an Account' });
  await expect(without.getByRole('listitem')).toHaveText([/Ola$/, /Bartek$/]);
  await expect(without).toContainText('Others enter Expenses for them.');
  await expect(kasia.getByRole('link', { name: /Invite/ })).toHaveCount(0);
  await expect(kasia.getByRole('button', { name: 'Add Participant' })).toBeVisible();

  await without.getByRole('link', { name: 'Bartek' }).click();
  await expect(kasia.getByRole('region', { name: 'Invitation' })).toHaveCount(0);
  await expect(kasia.getByRole('button', { name: 'Remove from Trip' })).toHaveCount(0);
  await kasia.context().close();
});

test("someone without an Account sees the Trip read-only as the Invitation's Participant, and joins from its card", async ({
  page,
  browser,
}) => {
  const address = await tripWithExpenses(
    page,
    'Hvar 2026',
    ['Alex', 'Kasia'],
    [{ title: 'Ferry', amount: 4000, paidBy: 'Kasia' }],
  );
  const kasia = await participantNamed(page, address, 'Kasia');
  // Of this journey only: the Account's other Trips would come to the phone with My Trips.
  const email = `kasia.${crypto.randomUUID().slice(0, 8)}@example.com`;
  const link = await linkOfInvitation(page, address, { kind: 'existing', id: kasia.id }, email);
  const phone = await phoneOf(browser, invited('Kasia', email));
  await phone.goto(link);

  const main = phone.getByRole('main');
  await expect(main).toContainText(
    'See the Trip read-only, as Kasia. Nothing is kept on this phone.',
  );
  await main.getByRole('button', { name: 'Continue without an Account' }).click();

  // The Trip's own tabs, as Kasia, with nothing that changes it.
  await expect(phone).toHaveURL(address);
  const header = phone.getByRole('banner');
  await expect(header).toContainText('You are Kasia · EUR');
  await expect(header.getByRole('button', { name: /synced/ })).toHaveCount(0);
  const card = main.getByRole('region', { name: 'Read-only, as Kasia' });
  await expect(card).toContainText(`Sign in as ${email} to add and edit`);
  await expect(main.getByRole('link', { name: /Ferry/ })).toBeVisible();
  await expect(phone.getByRole('link', { name: 'Add Expense' })).toHaveCount(0);

  await main.getByRole('link', { name: /Ferry/ }).click();
  await expect(phone.getByRole('link', { name: 'Edit Expense' })).toHaveCount(0);
  await expect(phone.getByRole('button', { name: 'Delete Expense' })).toHaveCount(0);
  await main.getByRole('link', { name: /History/ }).click();
  await expect(main.getByRole('link').first()).toContainText('Alex');
  await phone.getByRole('button', { name: 'Back' }).click();
  await phone.getByRole('button', { name: 'Back' }).click();

  await phone.getByRole('link', { name: 'Balances', exact: true }).click();
  await expect(main).toContainText("You're owed");
  await expect(main.getByRole('link', { name: /Record/ })).toHaveCount(0);

  await phone.getByRole('link', { name: 'Trip', exact: true }).click();
  await expect(main.getByRole('region', { name: 'Read-only, as Kasia' })).toBeVisible();
  await expect(main).not.toContainText('On this device');
  await expect(main.getByRole('link', { name: /Name and Trip currency/ })).toHaveCount(0);
  await main.getByRole('link', { name: /Participants/ }).click();
  await expect(phone.getByRole('button', { name: 'Add Participant' })).toHaveCount(0);
  await phone.getByRole('button', { name: 'Back' }).click();

  // A page that changes something isn't shown, also after a reload: the Expenses open.
  await phone.goto(`${address}/expenses/new`);
  await expect(phone).toHaveURL(address);
  await expect(card).toBeVisible();
  // Nothing of it went into the device store.
  expect(await tripsOnDevice(phone)).toBe(0);

  // Back returns to the Invitation's page.
  await header.getByRole('button', { name: 'Back to the Invitation' }).click();
  await expect(main.getByRole('heading', { name: 'Join as Kasia' })).toBeVisible();
  await main.getByRole('button', { name: 'Continue without an Account' }).click();

  // Joining from the card: signing in with the Invitation's email joins as Kasia.
  allow(DEFAULT_DATABASE_URL, email);
  await card.getByRole('button', { name: 'Join' }).click();
  const sheet = phone.getByRole('dialog', { name: 'Join Hvar 2026 as Kasia' });
  await expect(sheet).toContainText(`Sign in with ${email} to join.`);
  await sheet.getByRole('link', { name: 'Continue with Google' }).click();
  await expect(header.getByRole('button', { name: 'Everything is synced.' })).toBeVisible();
  await expect(header).toContainText('You are Kasia · EUR');
  await expect(card).toHaveCount(0);
  await expect(phone).toHaveURL(address);
  expect(await tripsOnDevice(phone)).toBe(1);
  await phone.context().close();
});

test('signed in with another email, the read-only view stays and says so; a link without an email offers no Join', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Krk 2026', ['Alex']);
  const link = await invitationLink(page, address, 'Ola', 'ola.krk@example.com');
  const tomek = invited('Tomek', 'tomek.krk@example.com');
  allow(DEFAULT_DATABASE_URL, tomek.email);
  const phone = await phoneOf(browser, tomek);
  await phone.goto(link);
  const main = phone.getByRole('main');
  await main.getByRole('button', { name: 'Continue without an Account' }).click();

  const card = main.getByRole('region', { name: 'Read-only, as Ola' });
  await card.getByRole('button', { name: 'Join' }).click();
  await phone.getByRole('dialog').getByRole('link', { name: 'Continue with Google' }).click();
  await expect(card).toContainText(
    "You're signed in as tomek.krk@example.com, and this Invitation is for another email.",
  );
  await expect(card.getByRole('button', { name: 'Join' })).toHaveCount(0);
  await expect(phone.getByRole('banner')).toContainText('You are Ola · EUR');

  // Signed in, a link without an email only says to ask for one.
  const linkOnly = await invitationLink(page, address, 'Ewa', null);
  await phone.goto(linkOnly);
  await main.getByRole('button', { name: 'Continue read-only' }).click();
  const ewasCard = main.getByRole('region', { name: 'Read-only, as Ewa' });
  await expect(ewasCard).toContainText(
    'This link only shows the Trip. To join, ask an Admin to add your email to the Invitation.',
  );
  await expect(ewasCard.getByRole('button', { name: 'Join' })).toHaveCount(0);
  await phone.context().close();
});

test('the read-only view needs a connection: nothing of it is kept on the phone @webkit', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Vis 2026', ['Alex']);
  const link = await invitationLink(page, address, 'Ola', null);
  const phone = await phoneOf(browser, invited('Ola', 'ola.vis@example.com'));
  await phone.goto(link);
  const main = phone.getByRole('main');
  await main.getByRole('button', { name: 'Continue without an Account' }).click();
  await expect(phone.getByRole('banner')).toContainText('You are Ola · EUR');
  await phone.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await phone.context().setOffline(true);
  await expect(main.getByText('Seeing this Trip needs a connection')).toBeVisible();
  await expect(main).toContainText("Read-only access isn't kept on this phone.");
  await phone.context().setOffline(false);
  await expect(phone.getByRole('banner')).toContainText('You are Ola · EUR');
  await phone.context().close();
});

test('a read-only view the rate limiter stopped can be tried again, never saying the Invitation is dead', async ({
  page,
  browser,
}) => {
  const address = await tripFor(page, 'Lastovo 2026', ['Alex']);
  const link = await invitationLink(page, address, 'Ola', null);
  const phone = await phoneOf(browser, invited('Ola', 'ola.lastovo@example.com'));
  await phone.route('**/api/invitations/*/trip', (route) =>
    route.fulfill({ status: 429, json: { statusCode: 429, statusMessage: 'Too Many Requests' } }),
  );
  await phone.goto(link);
  const main = phone.getByRole('main');
  await main.getByRole('button', { name: 'Continue without an Account' }).click();

  await expect(main.getByText("The Trip couldn't load")).toBeVisible();
  await expect(main).not.toContainText('This Invitation no longer works');
  await phone.unrouteAll();
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(phone.getByRole('banner')).toContainText('You are Ola · EUR');
  await phone.context().close();
});
