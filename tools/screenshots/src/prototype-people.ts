// PROTOTYPE, throw away. Captures the people-screen prototype's variants from a running dev
// app: seeds one Trip, claims Ania, and walks each variant as Owner, Admin and Member.
//
//   node tools/screenshots/src/prototype-people.ts <outDir> [baseUrl=http://localhost:3000]
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  TRIP_TOKEN_HEADER,
  type SyncChange,
} from '@osi/owe-yeah-domain';
import { chromium, type Page } from '@playwright/test';
import { v7 as uuidv7 } from 'uuid';

const [out, base = 'http://localhost:3000'] = process.argv.slice(2);
if (!out) throw new Error('Usage: prototype-people <outDir> [baseUrl]');
mkdirSync(out, { recursive: true });

const names = ['Ania', 'Tomek', 'Marta', 'Kasia', 'Ola', 'Bartek'];
const id = uuidv7();
const token = randomBytes(32).toString('base64url');
const deviceId = uuidv7();
const people = names.map((name) => ({ id: uuidv7(), name }));
const changes: SyncChange[] = [
  { id: uuidv7(), claimId: people[0]!.id, deviceId, kind: 'trip', trip: { name: 'Croatia 2026', currency: 'EUR' } },
  ...people.map((participant) => ({
    id: uuidv7(),
    claimId: null,
    deviceId,
    kind: 'participant' as const,
    participant,
    removed: false,
  })),
];
const response = await fetch(`${base}/api/trips/${id}/push`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    [TRIP_TOKEN_HEADER]: token,
    [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION),
  },
  body: JSON.stringify({ changes }),
});
if (!response.ok) throw new Error(`push ${response.status}: ${await response.text()}`);

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
});
await context.addInitScript(() => {
  Object.defineProperty(Notification, 'permission', { get: () => 'default' });
});
const page = await context.newPage();
const tripPage = `${base}/trips/${id}`;

const hideDevtools = () =>
  page.evaluate(() => document.querySelectorAll('[id^="nuxt-devtools"]').forEach((e) => e.remove()));
async function go(url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await hideDevtools();
}
async function shot(name: string, fullPage = false): Promise<void> {
  await page.waitForTimeout(700);
  await hideDevtools();
  if (fullPage) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: 390, height: Math.max(844, height) });
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: `${out}/${name}.png` });
  if (fullPage) await page.setViewportSize({ width: 390, height: 844 });
  console.log(name);
}
async function role(label: 'Owner' | 'Admin' | 'Member', p: Page = page): Promise<void> {
  await p.locator('.fixed.z-50').getByRole('button', { name: label, exact: true }).click();
  await p.waitForTimeout(200);
}
const close = async () => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
};

// Claim Ania.
await go(`${tripPage}#${token}`);
const whoAreYou = page.getByRole('dialog');
await whoAreYou.getByRole('button', { name: 'Ania', exact: true }).click();
await page.getByRole('button', { name: 'Not now' }).click();
await page.waitForTimeout(500);

for (const variant of ['A', 'B', 'C']) {
  await go(`${tripPage}/settings?variant=${variant}`);
  await role('Owner');
  await shot(`${variant}-01-owner-tab`, true);
  await role('Member');
  await shot(`${variant}-02-member-tab`, true);
  await role('Admin');
  await page.locator('.fixed.z-50').getByRole('button', { name: 'Go offline' }).click();
  await shot(`${variant}-03-admin-offline-tab`, true);
  await page.locator('.fixed.z-50').getByRole('button', { name: 'Go online' }).click();
  await role('Owner');

  if (variant === 'A') {
    await page.getByRole('button', { name: /^Tomek/ }).first().click();
    await shot('A-04-sheet-account');
    await close();
    await page.getByRole('button', { name: /^Kasia/ }).first().click();
    await shot('A-05-sheet-invited');
    await close();
    await page.getByRole('button', { name: /^Bartek/ }).first().click();
    await shot('A-06-sheet-no-invitation');
    await close();
    await page.getByRole('button', { name: /^Ania/ }).first().click();
    await shot('A-07-sheet-you-owner');
    await close();
    await page.getByText('Invite', { exact: true }).click();
    await shot('A-08-invite');
    await page.getByLabel('Email (optional)').fill('ola@gmail.com');
    await page.getByRole('button', { name: 'Create Invitation' }).click();
    await shot('A-09-link-once');
    await close();
    await page.getByRole('button', { name: /^Leave Trip/ }).click();
    await shot('A-10-leave-owner');
    await close();
  }
  if (variant === 'B') {
    await page.getByRole('link', { name: /Participants/ }).click();
    await page.waitForLoadState('networkidle');
    await shot('B-04-people-page', true);
    await page.getByRole('link', { name: /^Kasia/ }).click();
    await page.waitForLoadState('networkidle');
    await shot('B-05-person-invited', true);
    await page.goBack();
    await page.getByRole('link', { name: /^Tomek/ }).click();
    await page.waitForLoadState('networkidle');
    await shot('B-06-person-account', true);
    await page.goBack();
    await page.getByRole('link', { name: /^Ania/ }).click();
    await page.waitForLoadState('networkidle');
    await shot('B-07-person-you-owner', true);
    await page.goBack();
    await page.getByRole('link', { name: 'Invite', exact: true }).first().click();
    await page.waitForLoadState('networkidle');
    await shot('B-08-invite');
  }
  if (variant === 'C') {
    await page.getByRole('button', { name: 'Manage Tomek' }).click();
    await shot('C-04-menu-account');
    await close();
    await page.getByRole('button', { name: 'Manage Kasia' }).click();
    await shot('C-05-menu-invited');
    await close();
    await page.getByRole('button', { name: 'Manage Ania' }).click();
    await shot('C-06-menu-you-owner');
    await close();
    await page.getByRole('button', { name: 'Add someone' }).click();
    await shot('C-07-add-someone');
    await close();
  }
  await go(`${base}/?variant=${variant}`);
  await shot(`${variant}-11-my-trips`);
  if (variant === 'B') {
    await page.getByRole('button', { name: /Lisbon 2027.*Invitation/ }).click();
    await shot('B-12-my-trips-sheet');
  }
}

await browser.close();
