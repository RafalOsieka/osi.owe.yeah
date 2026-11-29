// PROTOTYPE, throw away. Captures the sign-in prototype's variants from a running dev app:
// seeds one Trip (Ania, Tomek, Marta, Kasia, Ola, Bartek, four Expenses), claims Ania, then
// walks signing in, the Allowlist's refusal, an Invitation and its read-only view, the Account
// on My Trips and an expired session in each variant, and the screens all variants share.
//
//   node tools/screenshots/src/prototype-sign-in.ts <outDir> [baseUrl=http://localhost:3000]
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  TRIP_TOKEN_HEADER,
  type Split,
  type SyncChange,
} from '@osi/owe-yeah-domain';
import { chromium } from '@playwright/test';
import { v7 as uuidv7 } from 'uuid';

const [out, base = 'http://localhost:3000'] = process.argv.slice(2);
if (!out) throw new Error('Usage: prototype-sign-in <outDir> [baseUrl]');
mkdirSync(out, { recursive: true });

const names = ['Ania', 'Tomek', 'Marta', 'Kasia', 'Ola', 'Bartek'] as const;
const id = uuidv7();
const token = randomBytes(32).toString('base64url');
const deviceId = uuidv7();
const people = Object.fromEntries(names.map((name) => [name, { id: uuidv7(), name }]));
const even: Split = { mode: 'even', participantIds: names.map((name) => people[name]!.id) };
const at = (day: number, hour: number) => ({
  instant: new Date(Date.UTC(2026, 6, day, hour - 2)).toISOString(),
  zone: 'Europe/Zagreb',
});
const expenses = [
  ['Apartment in Split', 'Marta', 48000, 3, 16],
  ['Ferry to Hvar', 'Tomek', 9640, 4, 9],
  ['Konzum groceries', 'Kasia', 6420, 4, 18],
  ['Dinner at Konoba', 'Ania', 21300, 5, 21],
] as const;
const changes: SyncChange[] = [
  { id: uuidv7(), claimId: people.Ania!.id, deviceId, kind: 'trip', trip: { name: 'Croatia 2026', currency: 'EUR' } },
  ...names.map((name) => ({
    id: uuidv7(),
    claimId: null,
    deviceId,
    kind: 'participant' as const,
    participant: people[name]!,
    removed: false,
  })),
  ...expenses.map(([title, payer, amount, day, hour]) => ({
    id: uuidv7(),
    claimId: people[payer]!.id,
    deviceId,
    kind: 'expense' as const,
    baseVersion: null,
    deleted: false,
    expense: {
      id: uuidv7(),
      currency: 'EUR',
      title,
      time: at(day, hour),
      mainPayerId: people[payer]!.id,
      lineItems: [{ name: '', unitPrice: amount, quantity: 1, split: even }],
    },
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

// Devtools go; the prototype bar hides only for the shot, as later steps still use it.
const bar = (shown: boolean) =>
  page.evaluate((v) => {
    document.querySelectorAll('[id^="nuxt-devtools"]').forEach((e) => e.remove());
    document.querySelectorAll<HTMLElement>('[data-prototype-bar]').forEach((e) => (e.style.visibility = v ? '' : 'hidden'));
  }, shown);
async function go(url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  await bar(false);
}
// The scenario, set on the prototype's state (persisted in sessionStorage, so it survives `go`).
async function set(patch: Record<string, unknown>): Promise<void> {
  await page.evaluate((p) => Object.assign((window as unknown as { __accountPrototype: object }).__accountPrototype, p), patch);
  await page.waitForTimeout(250);
}
// The prototype's own switch (kept in memory: a reload is online again).
async function online(value: boolean): Promise<void> {
  await bar(true);
  await page.locator('[data-prototype-bar]').getByRole('button', { name: value ? 'Go online' : 'Go offline' }).click();
  await page.waitForTimeout(250);
  await bar(false);
}
async function shot(name: string, fullPage = false): Promise<void> {
  await page.waitForTimeout(600);
  await bar(false);
  if (fullPage) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: 390, height: Math.max(844, height) });
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: `${out}/${name}.png` });
  if (fullPage) await page.setViewportSize({ width: 390, height: 844 });
  console.log(name);
}
const close = async () => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
};
const reset = {
  auth: 'signedOut',
  refused: null,
  readOnly: false,
  joinedAs: null,
  invitation: null,
  outcome: 'allowed',
  unsent: 3,
  held: 0,
  noLongerIn: false,
  signInSheet: false,
  signOutSheet: false,
  otherAccountSheet: false,
  account: { name: 'Ania Nowak', email: 'ania.nowak@gmail.com', provider: 'google' },
};

// Claim Ania, signed in.
await go(base);
await set({ ...reset, auth: 'signedIn' });
await go(`${tripPage}#${token}`);
await page.getByRole('dialog').getByRole('button', { name: 'Ania', exact: true }).click();
await page.getByRole('button', { name: 'Not now' }).click();
await page.waitForTimeout(500);

for (const variant of ['A', 'B', 'C'] as const) {
  // Signing in.
  await set({ ...reset, variant });
  await go(`${base}/?variant=${variant}`);
  await shot(`${variant}-01-sign-in`);
  await online(false);
  await shot(`${variant}-02-sign-in-offline`);
  await online(true);
  await set({ outcome: 'refused' });
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.waitForTimeout(1200);
  await shot(`${variant}-03-refused`);

  // An Invitation, signed out.
  await set({ ...reset, variant });
  await go(`${base}/prototype-invitations/${id}?variant=${variant}`);
  await page.waitForTimeout(800);
  if (variant === 'A') {
    await shot('A-04-invitation', true);
    await page.getByRole('button', { name: 'Continue without an account' }).click();
    await page.waitForLoadState('networkidle');
  }
  if (variant === 'C') {
    await shot('C-04-join-sheet');
    await close();
  }
  await shot(`${variant}-05-read-only-expenses`);
  await page.getByRole('link', { name: 'Balances' }).click();
  await page.waitForLoadState('networkidle');
  await shot(`${variant}-06-read-only-balances`, true);
  await page.getByRole('link', { name: 'Trip', exact: true }).click();
  await page.waitForLoadState('networkidle');
  await shot(`${variant}-07-read-only-trip`, true);
  await page.getByRole('link', { name: 'Expenses' }).click();
  await page.getByText('Dinner at Konoba').first().click();
  await page.waitForLoadState('networkidle');
  await shot(`${variant}-08-read-only-expense`, true);
  await page.goBack();
  await page.waitForLoadState('networkidle');
  // Join from the read-only view.
  const join = { A: 'Join', B: 'Sign in to join', C: 'Join' }[variant];
  await page.getByRole('button', { name: join, exact: true }).click();
  await shot(`${variant}-09-join-sheet`);
  await set({ outcome: 'refused' });
  await page.getByRole('dialog').getByRole('button', { name: 'Continue with Google' }).click();
  await page.waitForTimeout(1200);
  await shot(`${variant}-10-refused-invitation`);

  // Signed in: the Account on My Trips.
  await set({ ...reset, variant, auth: 'signedIn', unsent: 0 });
  await go(`${base}/?variant=${variant}`);
  await shot(`${variant}-11-my-trips`, variant === 'C');
  if (variant === 'A') {
    await page.getByRole('button', { name: 'More' }).click();
    await shot('A-12-account-menu');
    await close();
  }
  if (variant === 'B') {
    await page.getByRole('link', { name: 'Your Account' }).click();
    await page.waitForLoadState('networkidle');
    await shot('B-12-account-page', true);
  }

  // Expired.
  await set({ ...reset, variant, auth: 'expired', unsent: 3 });
  await go(`${base}/?variant=${variant}`);
  await shot(`${variant}-13-expired-my-trips`, variant === 'C');
  await go(`${tripPage}?variant=${variant}`);
  if (variant === 'C') {
    await page.getByRole('button', { name: /unsynced|synced|sync/i }).first().click();
  }
  await shot(`${variant}-14-expired-trip`);
  await page.getByRole('button', { name: 'Sign in again' }).first().click();
  await shot(`${variant}-15-sign-in-again`);
}

// Shared by every variant.
await set({ ...reset, variant: 'A', auth: 'expired', unsent: 3, outcome: 'otherAccount' });
await go(`${base}/?variant=A`);
await set({ otherAccountSheet: true });
await shot('S-01-other-account');
await set({ ...reset, auth: 'signedIn', unsent: 0, signOutSheet: true });
await shot('S-02-sign-out');
await set({ signOutSheet: false });
await set({ unsent: 3, held: 2 });
await set({ signOutSheet: true });
await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
await page.waitForTimeout(300);
await shot('S-03-sign-out-sending');
await page.waitForTimeout(1600);
await shot('S-04-sign-out-held');
await close();
await set({ ...reset, auth: 'signedIn', unsent: 3 });
await go(`${base}/?variant=A`);
await online(false);
await set({ signOutSheet: true });
await shot('S-05-sign-out-offline');
await close();
await online(true);
await set({ noLongerIn: true });
await shot('S-06-no-longer-in');
await go(`${base}/prototype-invitations/dead`);
await shot('S-07-dead-invitation');
await go(`${base}/trips/${uuidv7()}`);
await shot('S-08-not-in-trip');
await set({ ...reset, invitation: null });
await go(`${base}/prototype-invitations/${id}?variant=A`);
await page.getByRole('button', { name: 'Continue without an account' }).click();
await page.waitForLoadState('networkidle');
await online(false);
await shot('S-09-read-only-offline');

await browser.close();
