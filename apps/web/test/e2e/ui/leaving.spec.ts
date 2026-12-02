import {
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  meResponseSchema,
  type PushRequest,
} from '@osi/owe-yeah-domain';
import type { Browser, Page } from '@playwright/test';
import { v7 as uuidv7 } from 'uuid';
import { expect, signedInAs, test, tripFor, type TestAccounts } from './fixtures';

// Journeys of Accounts going from a Trip: the Owner handing it over and then leaving, an Admin
// removing an Account, and leaving with a change the server rejected still on the phone.

/** The headers of the app's requests, for a journey's own calls to the API. */
const apiHeaders = { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) };

/** The id of the Account signed in on `page`. */
async function accountOf(page: Page): Promise<string> {
  const asked = await page.request.get('/api/me', { headers: apiHeaders });
  return meResponseSchema.parse(await asked.json()).id;
}

/** The address of the page of `name`, a Participant without an Account, in the Trip at `address`. */
async function pageOf(page: Page, address: string, name: string): Promise<string> {
  await page.goto(`${address}/people`);
  const href = await page
    .getByRole('region', { name: 'Without an Account' })
    .getByRole('link', { name: new RegExp(`^${name}`) })
    .getAttribute('href');
  if (!href) throw new Error(`No page of ${name}`);
  return href;
}

/** `name` signed in on a device of their own, joined to the Trip as the Participant at `page`. */
async function joinedAs(
  browser: Browser,
  accounts: TestAccounts,
  name: string,
  page: string,
): Promise<Page> {
  const email = `${name.toLowerCase()}.${uuidv7()}@example.com`;
  const joined = await signedInAs(browser, {
    looksLike: 'google',
    subject: email,
    email,
    emailVerified: true,
    name,
  });
  await accounts.join(await accountOf(joined), page.split('/').at(-1) ?? '');
  return joined;
}

test('the Owner hands the Trip over, the new Owner removes an Account, and the old one leaves', async ({
  page,
  browser,
  accounts,
}) => {
  const address = await tripFor(page, 'Vis 2026', ['Alex', 'Kasia', 'Ola']);
  const kasiasPage = await pageOf(page, address, 'Kasia');
  const olasPage = await pageOf(page, address, 'Ola');
  const kasia = await joinedAs(browser, accounts, 'Kasia', kasiasPage);
  const { accountId: olas } = await accounts.signedIn('Ola');
  await accounts.join(olas, olasPage.split('/').at(-1) ?? '');

  // The Owner can't leave before handing over.
  await page.goto(`${address}/people`);
  await page
    .getByRole('region', { name: 'With an Account' })
    .getByRole('link', { name: /^Alex/ })
    .click();
  await expect(page.getByRole('region', { name: 'In the Trip' })).toContainText(
    'You can hand the Trip over.',
  );
  await page.getByRole('button', { name: 'Leave Trip' }).click();
  const blocked = page.getByRole('dialog', { name: 'Leave Vis 2026?' });
  await expect(blocked).toContainText(
    "You're the Owner. Hand over ownership to someone first, then you can leave.",
  );
  await blocked.getByRole('button', { name: 'Done' }).click();

  // Alex hands it over to Kasia, at once, and stays an Admin.
  const handOver = page.getByRole('region', { name: 'Hand over ownership' });
  await expect(handOver).toContainText('The new Owner takes over at once');
  await handOver.getByRole('button', { name: /Kasia/ }).click();
  const make = page.getByRole('dialog', { name: 'Make Kasia the Owner?' });
  await expect(make).toContainText("Kasia doesn't have to accept. You stay an Admin");
  await make.getByRole('button', { name: 'Hand over ownership' }).click();
  await expect(page.getByRole('main')).toContainText(/you\s*Admin/);
  await expect(handOver).toHaveCount(0);

  // Kasia, the Owner now, removes Ola's Account: Ola stays, without one.
  await kasia.goto(olasPage);
  await expect(kasia.getByRole('region', { name: 'In the Trip' })).toContainText(
    'Ola is in the Trip with an Account',
  );
  await kasia.getByRole('button', { name: 'Remove from Trip' }).click();
  const remove = kasia.getByRole('dialog', { name: "Remove Ola's Account?" });
  await expect(remove).toContainText(
    'Ola stays in the Trip with their Expenses and Balance, as a Participant without an Account.',
  );
  await remove.getByRole('button', { name: 'Remove' }).click();
  await expect(kasia.getByRole('main')).toContainText('Without an Account');
  await expect(kasia.getByRole('region', { name: 'In the Trip' })).toHaveCount(0);
  await kasia.goto(`${address}/people`);
  await expect(kasia.getByRole('region', { name: 'Without an Account' })).toContainText('Ola');
  await expect(kasia.getByRole('region', { name: 'With an Account' })).toContainText(
    /Kasia\s*you\s*Owner/,
  );

  // Alex leaves: the Trip leaves the phone, with no Notice.
  await page.getByRole('button', { name: 'Leave Trip' }).click();
  const leave = page.getByRole('dialog', { name: 'Leave Vis 2026?' });
  await expect(leave).toContainText(
    'You stay in the Trip as Alex, with your Expenses and Balance, but without your Account.',
  );
  await leave.getByRole('button', { name: 'Leave Trip' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByText('You left Vis 2026', { exact: true })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('Vis 2026');

  await kasia.reload();
  await expect(kasia.getByRole('region', { name: 'Without an Account' })).toContainText(
    /Alex[\s\S]*Ola/,
  );
  await kasia.context().close();
});

test('leaving lists a change the server rejected first, and leaves once it is discarded', async ({
  page,
  browser,
  accounts,
}) => {
  const address = await tripFor(page, 'Brač 2026', ['Alex', 'Kasia']);
  const kasiasPage = await pageOf(page, address, 'Kasia');
  const kasia = await joinedAs(browser, accounts, 'Kasia', kasiasPage);
  await kasia.goto(address);
  // Stands in for the Main payer leaving the Trip on another device before this one syncs:
  // the server gets a Main payer the Trip doesn't have.
  await kasia.route('**/api/trips/*/push', async (route) => {
    // SAFETY: the app only pushes requests `pushRequestSchema` accepts.
    const { changes } = route.request().postDataJSON() as PushRequest;
    const unknownPayer = changes.map((change) =>
      change.kind === 'expense'
        ? { ...change, expense: { ...change.expense, mainPayerId: uuidv7() } }
        : change,
    );
    await route.continue({ postData: JSON.stringify({ changes: unknownPayer }) });
  });
  await kasia.getByRole('link', { name: 'Add Expense' }).click();
  await kasia.getByLabel('Amount').fill('12');
  await kasia.getByLabel('Title').fill('Taxi');
  await kasia.getByRole('button', { name: 'Save Expense' }).click();
  await expect(kasia.getByRole('link').filter({ hasText: 'Taxi' })).toContainText('not synced');

  await kasia.goto(kasiasPage);
  await kasia.getByRole('button', { name: 'Leave Trip' }).click();
  await kasia
    .getByRole('dialog', { name: 'Leave Brač 2026?' })
    .getByRole('button', { name: 'Leave Trip' })
    .click();
  const held = kasia.getByRole('dialog', { name: '1 change needs your attention' });
  await expect(held).toContainText(/Taxi\s*Rejected/);

  // Resolve opens the Expense, where the change can be fixed or discarded.
  await held.getByRole('button', { name: 'Resolve' }).click();
  await expect(kasia.getByRole('heading', { name: 'Taxi' })).toBeVisible();
  await expect(kasia.getByRole('main')).toContainText('Edit it to fix it, or discard your change.');

  await kasia.goto(kasiasPage);
  await kasia.getByRole('button', { name: 'Leave Trip' }).click();
  await kasia
    .getByRole('dialog', { name: 'Leave Brač 2026?' })
    .getByRole('button', { name: 'Leave Trip' })
    .click();
  await held.getByRole('button', { name: 'Discard and leave' }).click();
  await expect(kasia).toHaveURL('/');
  await expect(kasia.getByRole('main')).not.toContainText('Brač 2026');

  // Kasia stays in the Trip, without an Account, and her Taxi never reached it.
  await page.goto(`${address}/people`);
  await expect(page.getByRole('region', { name: 'Without an Account' })).toContainText('Kasia');
  await page.goto(address);
  await expect(page.getByRole('main')).not.toContainText('Taxi');
  await kasia.context().close();
});
