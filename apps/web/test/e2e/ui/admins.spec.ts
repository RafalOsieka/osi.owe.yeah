import { SYNC_SCHEMA_HEADER, SYNC_SCHEMA_VERSION, meResponseSchema } from '@osi/owe-yeah-domain';
import type { Page } from '@playwright/test';
import { expect, signedInAs, test, tripFor } from './fixtures';

// Journeys of a Trip's Admins: the Owner making someone an Admin, who then manages the Trip and
// steps down, each on the person's page.

/** The headers of the app's requests, for a journey's own calls to the API. */
const apiHeaders = { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) };

/** The id of the Account signed in on `page`. */
async function accountOf(page: Page): Promise<string> {
  const asked = await page.request.get('/api/me', { headers: apiHeaders });
  return meResponseSchema.parse(await asked.json()).id;
}

/** The In the Trip section of a person's page. */
const inTheTrip = (page: Page) => page.getByRole('region', { name: 'In the Trip' });

test('the Owner makes someone an Admin, who then changes the Trip name and steps down', async ({
  page,
  browser,
  accounts,
}) => {
  const address = await tripFor(page, 'Hvar 2026', ['Alex', 'Kasia', 'Ola']);
  await page.goto(`${address}/people`);
  const kasiasPage = await page
    .getByRole('region', { name: 'Without an Account' })
    .getByRole('link', { name: /^Kasia/ })
    .getAttribute('href');
  const kasia = await signedInAs(browser, {
    looksLike: 'google',
    subject: 'kasia.hvar@example.com',
    email: 'kasia.hvar@example.com',
    emailVerified: true,
    name: 'Kasia',
  });
  await accounts.join(await accountOf(kasia), kasiasPage?.split('/').at(-1) ?? '');

  // Kasia, no Admin, sees the Trip name as a plain row and removes no one.
  await kasia.goto(`${address}/settings`);
  await expect(kasia.getByRole('link', { name: /Name and Trip currency/ })).toHaveCount(0);
  await expect(kasia.getByRole('main')).toContainText('Hvar 2026 · EUR · Only Admins change them');
  await kasia.goto(`${address}/people`);
  await kasia.getByRole('link', { name: /^Kasia/ }).click();
  await expect(inTheTrip(kasia)).toContainText(
    "You're in the Trip with an Account, and edit every Expense.",
  );
  await expect(inTheTrip(kasia).getByRole('button')).toHaveCount(0);

  // The Owner makes Kasia an Admin, and sees their own role.
  await page.reload();
  const withAccount = page.getByRole('region', { name: 'With an Account' });
  await withAccount.getByRole('link', { name: /^Alex/ }).click();
  await expect(inTheTrip(page)).toContainText(
    "You're the Owner: no one can remove you or take Admin away.",
  );
  await expect(inTheTrip(page).getByRole('button')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await withAccount.getByRole('link', { name: /^Kasia/ }).click();
  await expect(inTheTrip(page)).toContainText(
    'Kasia is in the Trip with an Account, and edits every Expense.',
  );
  await inTheTrip(page).getByRole('button', { name: 'Make Admin' }).click();
  const make = page.getByRole('dialog', { name: 'Make Kasia an Admin?' });
  await expect(make).toContainText('Kasia can then invite people, remove them, make Admins');
  await make.getByRole('button', { name: 'Make Admin' }).click();
  await expect(page.getByRole('main')).toContainText(/Kasia\s*Admin/);
  await expect(inTheTrip(page)).toContainText('Kasia is an Admin: invites people');
  await expect(inTheTrip(page).getByRole('button', { name: 'Remove Admin' })).toBeVisible();

  // Offline, the Owner can't take it away.
  await page.context().setOffline(true);
  await expect(inTheTrip(page).getByRole('button', { name: /Remove Admin/ })).toBeDisabled();
  await expect(inTheTrip(page)).toContainText('Needs a connection');
  await page.context().setOffline(false);

  // Kasia, an Admin now, renames the Trip, then steps down.
  await kasia.goto(`${address}/settings`);
  await kasia.getByRole('link', { name: /Name and Trip currency/ }).click();
  await kasia.getByLabel('Name').fill('Hvar 2027');
  await kasia.getByRole('button', { name: 'Save' }).click();
  await expect(kasia.getByRole('banner')).toContainText('Hvar 2027');
  await expect(kasia.getByRole('button', { name: 'Everything is synced.' })).toBeVisible();

  await kasia.goto(`${address}/people/${kasiasPage?.split('/').at(-1) ?? ''}`);
  await expect(inTheTrip(kasia)).toContainText("You're an Admin: you invite people");
  await inTheTrip(kasia).getByRole('button', { name: 'Step down as Admin' }).click();
  const stepDown = kasia.getByRole('dialog', { name: 'Step down as Admin?' });
  await expect(stepDown).toContainText('You stay in the Trip and keep editing every Expense.');
  await stepDown.getByRole('button', { name: 'Step down' }).click();
  await expect(inTheTrip(kasia)).toContainText(
    "You're in the Trip with an Account, and edit every Expense.",
  );
  await expect(inTheTrip(kasia).getByRole('button')).toHaveCount(0);
  await expect(kasia.getByRole('main')).not.toContainText(/you\s*Admin/);
  await kasia.context().close();
});
