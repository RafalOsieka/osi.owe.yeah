import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  INVITATION_TOKEN_HEADER,
  myTripsResponseSchema,
  newInvitationSchema,
  pullResponseSchema,
  reminderMessageSchema,
  revisionsResponseSchema,
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  tripInvitationsResponseSchema,
  type ChangeResult,
  type Expense,
  type InvitationEmailRequest,
  type InvitationRequest,
  type Participant,
  type PushKeys,
  type PushResponse,
  type RateLookup,
  type ReminderStatus,
  type ServerTrip,
  type SubscriptionRequest,
  type SyncChange,
  type TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { createTest, fetch, startServer } from '@nuxt/test-utils/e2e';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, inject, it, onTestFinished } from 'vitest';
import { generateVAPIDKeys } from 'web-push';
import { createDatabaseClient, type DatabaseClient } from '../../../server/db/client';
import { accounts, notificationSubscriptions, sessions, trips } from '../../../server/db/schema';
import { join, signedInAccount, signedInAgain } from '../../db/database';
import { startFrankfurter } from '../harness/frankfurter';
import { describeWithDocker } from '../harness/postgres';
import { startPushService } from '../harness/push-service';
import {
  change,
  creation,
  newTrip,
  participant,
  participantChange,
  plainExpense,
  stored,
  tripChange,
} from '../harness/trip-builders';

const describeApi = describeWithDocker();

// The rate provider the server under test fetches from.
const frankfurter = await startFrankfurter();
// The push services devices subscribe with, and the server's VAPID keys.
const pushService = await startPushService();
const vapid = generateVAPIDKeys();

// The commit the server under test is started with, as an image built with `COMMIT_SHA` has it.
const commit = '0123456789abcdef0123456789abcdef01234567';

/** A Content Security Policy's directives by name, each with its sources. */
function directives(policy: string | null | undefined): Map<string, string[]> {
  const parsed = (policy ?? '').split(';').flatMap((directive): [string, string[]][] => {
    const [name, ...sources] = directive.trim().split(/\s+/);
    return name ? [[name, sources]] : [];
  });
  return new Map(parsed);
}

// The server's database, where the tests sign Accounts in: signing in through a provider is
// `sign-in.spec.ts`'s. Opened once the suite runs.
let database: DatabaseClient | undefined;

/** The database the server under test uses. */
function db() {
  if (!database) throw new Error('The database is open only once the tests run');
  return database.db;
}

/**
 * A device signed in with a new Account called `name`: the Account's id, and the cookie its
 * requests carry, as its browser sends the session cookie back.
 */
async function signedIn(name = 'Alex') {
  const { accountId, session } = await signedInAccount(db(), name);
  return { accountId, cookie: `__Host-owe-yeah-session=${session}` };
}

/** Another device of the Account `accountId`, signed in on it: the cookie its requests carry. */
async function signedInAgainOn(accountId: string): Promise<string> {
  return `__Host-owe-yeah-session=${(await signedInAgain(db(), accountId)).session}`;
}

/**
 * The headers a device sends: its session cookie, if signed in, and the sync schema it speaks
 * (`null` for an app from before it said).
 */
function deviceHeaders(cookie?: string, schema: number | null = SYNC_SCHEMA_VERSION): Headers {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (cookie) headers.set('cookie', cookie);
  if (schema !== null) headers.set(SYNC_SCHEMA_HEADER, String(schema));
  return headers;
}

/** A push as a device sends it; its changes may be ones the server refuses as malformed. */
function pushResponse(
  tripId: string,
  changes: unknown[],
  cookie?: string,
  schema?: number | null,
): Promise<Response> {
  return fetch(`/api/trips/${tripId}/push`, {
    method: 'POST',
    headers: deviceHeaders(cookie, schema),
    body: JSON.stringify({ changes }),
  });
}

/** Pushes changes and returns their results, expecting the push itself to succeed. */
async function push(tripId: string, cookie: string, ...changes: SyncChange[]) {
  const response = await pushResponse(tripId, changes, cookie);
  expect(response.status).toBe(200);
  // SAFETY: a 200 from the push endpoint is a PushResponse, checked just above.
  const { results } = (await response.json()) as PushResponse;
  return results;
}

/**
 * Creates a Trip by its first push from a new Account's device, its first Participant the
 * creator, and returns the device's cookie.
 */
async function createdBy(trip: TripWithParticipants): Promise<string> {
  const { cookie } = await signedIn(trip.participants[0]?.name);
  const results = await push(trip.id, cookie, ...creation(trip));
  expect(results.every(({ status }) => status === 'accepted')).toBe(true);
  return cookie;
}

/** A device of `as`'s new Account, which has joined the Trip as `as`: its cookie. */
async function joined(as: Participant): Promise<string> {
  const { accountId, cookie } = await signedIn(as.name);
  await join(db(), accountId, as.id);
  return cookie;
}

function pullTrip(
  id: string,
  cookie?: string,
  since?: number,
  schema?: number | null,
): Promise<Response> {
  return fetch(`/api/trips/${id}${since === undefined ? '' : `?since=${since}`}`, {
    headers: deviceHeaders(cookie, schema),
  });
}

async function pulled(tripId: string, cookie: string): Promise<ServerTrip> {
  // Without `since`, the pull always carries the Trip.
  return pullResponseSchema.parse(await (await pullTrip(tripId, cookie)).json()).trip!;
}

function revisionsResponse(tripId: string, cookie: string, expenseId: string): Promise<Response> {
  return fetch(`/api/trips/${tripId}/expenses/${expenseId}/revisions`, {
    headers: deviceHeaders(cookie),
  });
}

/** The Expense form's lookup of the automatic rate of `from` on `date`. */
function rateResponse(
  tripId: string,
  cookie: string | undefined,
  from: string,
  date: string,
): Promise<Response> {
  return fetch(`/api/trips/${tripId}/rates?${new URLSearchParams({ from, date })}`, {
    headers: deviceHeaders(cookie),
  });
}

/** An Admin's device (`cookie`) asks for a new Invitation to the Trip. */
function invite(tripId: string, cookie: string | undefined, request: InvitationRequest) {
  return fetch(`/api/trips/${tripId}/invitations`, {
    method: 'POST',
    headers: deviceHeaders(cookie),
    body: JSON.stringify(request),
  });
}

/** The headers of a request about an Invitation: a device's, and the token, if it has one. */
function invitationHeaders(token?: string, cookie?: string): Headers {
  const headers = deviceHeaders(cookie);
  if (token !== undefined) headers.set(INVITATION_TOKEN_HEADER, token);
  return headers;
}

/** Opens the Invitation `id` as its link does, sending `token` in its header. */
function openInvitation(id: string, token?: string): Promise<Response> {
  return fetch(`/api/invitations/${id}`, { headers: invitationHeaders(token) });
}

/** Asks for `path` of the read-only view of the Invitation `id`, signed out, with `token`. */
function seeReadOnly(id: string, path: string, token?: string): Promise<Response> {
  return fetch(`/api/invitations/${id}/${path}`, { headers: invitationHeaders(token) });
}

/** Joins the Trip through the Invitation `id`, as the device signed in with `cookie`. */
function joinThrough(id: string, token: string, cookie?: string): Promise<Response> {
  return fetch(`/api/invitations/${id}/join`, {
    method: 'POST',
    headers: invitationHeaders(token, cookie),
  });
}

/** A Trip with Kasia and Ania, created on the server by Kasia's device (`kasias`). */
async function tripWithKasiaAndAnia() {
  const kasia = participant('Kasia');
  const ania = participant('Ania');
  const trip = newTrip('Croatia 2026', [kasia, ania]);
  const kasias = await createdBy(trip);
  return { trip, kasias, kasia, ania };
}

/**
 * Registers the push subscription to the Trip of the session `cookie` names, as its device
 * `device`: at the stand-in push service with keys it decrypts with, or with the endpoint or
 * keys of `overrides`.
 */
function subscribe(
  tripId: string,
  cookie: string | undefined,
  device: string,
  overrides: Partial<Pick<SubscriptionRequest, 'endpoint' | 'keys'>> = {},
) {
  const subscription = pushService.subscription(device);
  return fetch(`/api/trips/${tripId}/subscription`, {
    method: 'PUT',
    headers: deviceHeaders(cookie),
    body: JSON.stringify({ ...subscription, ...overrides }),
  });
}

function unsubscribe(tripId: string, cookie: string | undefined) {
  return fetch(`/api/trips/${tripId}/subscription`, {
    method: 'DELETE',
    headers: deviceHeaders(cookie),
  });
}

/**
 * A Trip with Kasia, Ania and Ola, created by Kasia's Account, which Ania's and Ola's have
 * joined, with a device of each of them subscribed, named after them.
 */
async function subscribedTrip() {
  const kasia = participant('Kasia');
  const ania = participant('Ania');
  const ola = participant('Ola');
  const trip = newTrip('Croatia 2026', [kasia, ania, ola]);
  const cookies = {
    kasia: await createdBy(trip),
    ania: await joined(ania),
    ola: await joined(ola),
  };
  const devices = { kasia: uuidv7(), ania: uuidv7(), ola: uuidv7() };
  for (const name of ['kasia', 'ania', 'ola'] as const) {
    expect((await subscribe(trip.id, cookies[name], devices[name])).status).toBe(204);
  }
  return { trip, cookies, kasia, ania, ola, devices };
}

/** The device of `cookie` reminds `to` of the Repayment `to` owes its Account's Participant. */
function remind(tripId: string, cookie: string | undefined, to: Participant) {
  return fetch(`/api/trips/${tripId}/reminders`, {
    method: 'POST',
    headers: deviceHeaders(cookie),
    body: JSON.stringify({ to: to.id }),
  });
}

/** How the server refused a Reminder: its status, and the refusal its body names. */
async function refusalOf(sending: Promise<Response>) {
  const response = await sending;
  return { status: response.status, body: await response.json() };
}

/** The Reminders `device` got, in the order they came, leaving out news of changes. */
function remindersOf(device: string): unknown[] {
  return pushService
    .payloadsOf(device)
    .filter((payload) => reminderMessageSchema.safeParse(payload).success);
}

/** Who a Reminder can reach in the Trip and who was reminded today, expecting it to succeed. */
async function reminderStatus(tripId: string, cookie: string): Promise<ReminderStatus> {
  const response = await fetch(`/api/trips/${tripId}/reminders`, {
    headers: deviceHeaders(cookie),
  });
  expect(response.status).toBe(200);
  // SAFETY: a 200 from the Reminders endpoint is a ReminderStatus, checked just above.
  return (await response.json()) as ReminderStatus;
}

/** What a device is sent about one change, as the only one or the latest of `count`. */
function activity(
  trip: TripWithParticipants,
  expense: Expense,
  latest: { author: string | null; action: string; paid: string; share: string },
  count = 1,
) {
  return {
    kind: 'activity',
    tripId: trip.id,
    tripName: trip.name,
    currency: trip.currency,
    count,
    latest: { expenseId: expense.id, title: expense.title, ...latest },
  };
}

describeApi('Trip API', () => {
  // Builds and serves the app. The hooks are registered here rather than through `setup()`,
  // whose own `import('vitest')` misses the running suite when started from the repo root.
  const server = createTest({
    rootDir: fileURLToPath(new URL('../../..', import.meta.url)),
    server: true,
    env: {
      DATABASE_URL: inject('databaseUrl'),
      NUXT_FRANKFURTER_URL: frankfurter.url,
      NUXT_VAPID_PUBLIC_KEY: vapid.publicKey,
      NUXT_VAPID_PRIVATE_KEY: vapid.privateKey,
      NUXT_VAPID_SUBJECT: 'mailto:test@example.com',
      // The stand-in push service is plain http on 127.0.0.1, no known push service.
      NUXT_NOTIFICATIONS_ANY_ENDPOINT: 'true',
      NUXT_COMMIT_SHA: commit,
      // The server refuses to start without a sign-in provider; nothing here signs in through
      // one.
      NUXT_ORIGIN: 'http://127.0.0.1',
      NUXT_GOOGLE_CLIENT_ID: 'unused',
      NUXT_GOOGLE_CLIENT_SECRET: 'unused',
    },
    // The PWA is off under Vitest for the nuxt suite's sake; this suite builds the real one,
    // to check how its files are cached.
    nuxtConfig: { pwa: { disable: false } },
  });
  beforeAll(server.beforeAll, server.ctx.options.setupTimeout);
  afterAll(server.afterAll, server.ctx.options.teardownTimeout);
  afterAll(frankfurter.close);
  afterAll(pushService.close);
  beforeAll(() => {
    const url = inject('databaseUrl');
    if (!url) throw new Error('No database for the server under test');
    database = createDatabaseClient(url, 2);
  });
  afterAll(() => database?.sql.end({ timeout: 5 }));

  it('reports its health and the commit it runs, outside the sync schema', async () => {
    const response = await fetch('/healthz');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ commit });
  });

  it('has caches revalidate the service worker and the app shell, and keep hashed assets', async () => {
    const shell = await fetch('/');
    const script = /src="(\/_nuxt\/[^"]+\.js)"/.exec(await shell.text())?.[1];

    for (const path of ['/sw.js', '/', '/index.html', '/manifest.webmanifest']) {
      const response = await fetch(path);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('cache-control'), path).toBe('no-cache');
    }
    expect(script).toBeDefined();
    expect((await fetch(script!)).headers.get('cache-control')).toContain('immutable');
  });

  it("allows only its own origin by default, upgrades http: loads, and scripts neither by 'unsafe-inline' nor from any https: site", async () => {
    const shell = await fetch('/');
    // The service worker serves the shell's `index.html` for every page, without the headers.
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(
      await shell.text(),
    )?.[1];
    const policies = {
      shell: shell.headers.get('content-security-policy'),
      'shell meta': meta,
      page: (await fetch('/trips/new')).headers.get('content-security-policy'),
    };

    for (const [served, policy] of Object.entries(policies)) {
      const csp = directives(policy);
      expect(csp.get('default-src'), served).toEqual(["'self'"]);
      expect(csp.get('connect-src'), served).toEqual(["'self'"]);
      expect(csp.get('script-src'), served).not.toContain("'unsafe-inline'");
      expect(csp.get('script-src'), served).not.toContain('https:');
      expect(csp.has('upgrade-insecure-requests'), served).toBe(true);
    }
  });

  it('says it is no test environment unless switched on', async () => {
    const response = await fetch('/api/environment', { headers: deviceHeaders() });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ testEnvironment: false });
  });

  it('says it is a test environment when switched on', async () => {
    await startServer({ env: { NUXT_TEST_ENVIRONMENT: 'true' } });
    onTestFinished(() => startServer());

    const response = await fetch('/api/environment', { headers: deviceHeaders() });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ testEnvironment: true });
  });

  it('serves the licenses of the dependencies bundled into the app', async () => {
    const response = await fetch('/licenses.txt');

    expect(response.status).toBe(200);
    // Dexie runs only in the browser, under Apache-2.0, whose text it carries.
    expect(await response.text()).toMatch(/## dexie - [\d.]+ \(Apache-2\.0\)\n\n\s*Apache License/);
  });

  it('accepts a Trip created offline on its first push, with Expenses in the same push, and pulls it', async () => {
    const kasia = participant('Kasia');
    const trip = newTrip('Croatia 2026', [kasia, participant('Ania')]);
    const { cookie } = await signedIn('Kasia');
    const expense = plainExpense(kasia);

    const results = await push(trip.id, cookie, ...creation(trip), change(expense));

    expect(results.map(({ status }) => status)).toEqual(['accepted', 'accepted', 'accepted']);
    const response = await pullTrip(trip.id, cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      trip: {
        ...trip,
        accounts: [{ participantId: kasia.id, role: 'owner' }],
        expenses: [stored(expense, 1, kasia.id)],
      },
      you: kasia.id,
    });
  });

  it("refuses only the changes it can't read, applying the rest of the push", async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const blank = participantChange(participant('  '));
    const untitled = change({ ...plainExpense(kasia), title: ' ' });
    const lidl = change(plainExpense(kasia));

    expect(await push(trip.id, kasias, blank, untitled, lidl)).toEqual<ChangeResult[]>([
      { changeId: blank.id, status: 'rejected', problems: ['malformed'] },
      { changeId: untitled.id, status: 'rejected', problems: ['malformed'] },
      { changeId: lidl.id, status: 'accepted', version: 1 },
    ]);
    // A Trip whose creation can't be read isn't created.
    const zagreb = newTrip('Zagreb', [participant('Kasia')]);
    const [created] = creation(zagreb);
    const hrk = { ...created, trip: { name: 'Zagreb', currency: 'HRK' } };
    expect((await pushResponse(zagreb.id, [hrk], kasias)).status).toBe(404);
  });

  it('refuses a push whose envelope or change ids it cannot read as a whole', async () => {
    const { trip, kasias } = await tripWithKasiaAndAnia();
    const ola = participantChange(participant('Ola'));

    expect((await pushResponse(trip.id, [], kasias)).status).toBe(400);
    expect((await pushResponse(trip.id, [{ ...ola, id: 'not-a-uuid' }], kasias)).status).toBe(400);
    expect((await pushResponse(trip.id, [{ ...ola, id: uuidv7() }, 'ola'], kasias)).status).toBe(
      400,
    );
  });

  it('refuses every Trip route without a session, whatever Trip it names', async () => {
    const { trip, kasias } = await tripWithKasiaAndAnia();
    const signedOut = await signedIn();
    await fetch('/api/session', { method: 'DELETE', headers: deviceHeaders(signedOut.cookie) });
    const ola = participantChange(participant('Ola'));
    const created = newTrip('Tatry', [participant('Ola')]);

    for (const cookie of [undefined, signedOut.cookie]) {
      expect((await pullTrip(trip.id, cookie)).status).toBe(401);
      expect((await pullTrip(uuidv7(), cookie)).status).toBe(401);
      expect((await pushResponse(trip.id, [ola], cookie)).status).toBe(401);
      expect((await pushResponse(created.id, creation(created), cookie)).status).toBe(401);
      expect((await rateResponse(trip.id, cookie, 'HUF', '2026-07-14')).status).toBe(401);
      expect((await subscribe(trip.id, cookie, uuidv7())).status).toBe(401);
      expect((await remind(trip.id, cookie, participant('Ola'))).status).toBe(401);
    }
    // The Trip was neither changed nor created.
    expect((await pulled(trip.id, kasias)).participants.map(({ name }) => name)).toEqual([
      'Kasia',
      'Ania',
    ]);
    expect((await pullTrip(created.id, kasias)).status).toBe(404);
  });

  it("answers one 404 for a Trip the Account isn't in, one that doesn't exist and a blocked one", async () => {
    const { trip, kasias } = await tripWithKasiaAndAnia();
    const blocked = await tripWithKasiaAndAnia();
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, blocked.trip.id));
    const { cookie: stranger } = await signedIn('Ewa');
    // The answer, but for the address it names.
    const answers = async (tripId: string, cookie: string) => {
      const response = await pullTrip(tripId, cookie);
      const { url: _, ...body } = await response.json();
      return { status: response.status, body };
    };

    const notInIt = await answers(trip.id, stranger);
    expect(notInIt.status).toBe(404);
    expect(await answers(uuidv7(), kasias)).toEqual(notInIt);
    expect(await answers(blocked.trip.id, blocked.kasias)).toEqual(notInIt);
    expect(await answers('not-a-uuid', kasias)).toEqual(notInIt);
    // Every route of the Trip, a push that names a creator included: it takes no Trip over.
    const takeover = creation({ ...trip, participants: [participant('Ewa')] });
    expect((await pushResponse(trip.id, takeover, stranger)).status).toBe(404);
    expect((await revisionsResponse(trip.id, stranger, uuidv7())).status).toBe(404);
    expect((await rateResponse(trip.id, stranger, 'HUF', '2026-07-14')).status).toBe(404);
    expect((await subscribe(trip.id, stranger, uuidv7())).status).toBe(404);
    expect((await unsubscribe(trip.id, stranger)).status).toBe(404);
    expect((await remind(trip.id, stranger, participant('Ola'))).status).toBe(404);
    expect((await pulled(trip.id, kasias)).participants).toHaveLength(2);
  });

  it("takes an Invitation's token only in its header, and joins the Account with its email", async () => {
    const { trip, kasias, ania } = await tripWithKasiaAndAnia();
    const anias = await signedIn('Ania');
    const [account] = await db().select().from(accounts).where(eq(accounts.id, anias.accountId));
    const created = await invite(trip.id, kasias, {
      participant: { kind: 'existing', id: ania.id },
      email: account!.email.toUpperCase(),
    });
    expect(created.status).toBe(200);
    const { id, token } = newInvitationSchema.parse(await created.json());

    const opened = await openInvitation(id, token);
    expect(opened.status).toBe(200);
    expect(await opened.json()).toMatchObject({
      trip: { id: trip.id, name: 'Croatia 2026' },
      you: ania,
      email: account!.email,
    });
    // Signed out, nothing is joined.
    expect((await joinThrough(id, token)).status).toBe(401);

    const joined = await joinThrough(id, token, anias.cookie);
    expect(joined.status).toBe(200);
    expect(await joined.json()).toEqual({ tripId: trip.id });
    const pull = pullResponseSchema.parse(await (await pullTrip(trip.id, anias.cookie)).json());
    expect(pull.you).toBe(ania.id);
  });

  it('gives My Trips with the session, and joins or declines an Invitation to its email by its id', async () => {
    const { trip, kasias, ania } = await tripWithKasiaAndAnia();
    const anias = await signedIn('Ania');
    const [account] = await db().select().from(accounts).where(eq(accounts.id, anias.accountId));
    const invited = async (participant: InvitationRequest['participant']) =>
      newInvitationSchema.parse(
        await (await invite(trip.id, kasias, { participant, email: account!.email })).json(),
      );
    const toAnia = await invited({ kind: 'existing', id: ania.id });
    const toOla = await invited({ kind: 'new', ...participant('Ola') });
    const myTrips = (cookie?: string) => fetch('/api/trips', { headers: deviceHeaders(cookie) });
    const answer = (id: string, cookie: string | undefined, method: 'POST' | 'DELETE') =>
      fetch(`/api/me/invitations/${id}${method === 'POST' ? '/join' : ''}`, {
        method,
        headers: deviceHeaders(cookie),
      });

    expect((await myTrips()).status).toBe(401);
    const listed = myTripsResponseSchema.parse(await (await myTrips(anias.cookie)).json());
    expect(listed).toMatchObject({
      trips: [],
      invitations: [
        { id: toAnia.id, you: ania },
        { id: toOla.id, you: { name: 'Ola' } },
      ],
    });
    expect((await answer(toOla.id, undefined, 'DELETE')).status).toBe(401);
    expect((await answer(toOla.id, kasias, 'DELETE')).status).toBe(404);
    expect((await answer(toOla.id, anias.cookie, 'DELETE')).status).toBe(204);
    expect((await answer(toOla.id, anias.cookie, 'POST')).status).toBe(404);

    const joined = await answer(toAnia.id, anias.cookie, 'POST');
    expect(await joined.json()).toEqual({ tripId: trip.id });
    const version = (await pulled(trip.id, anias.cookie)).version;
    expect(myTripsResponseSchema.parse(await (await myTrips(anias.cookie)).json())).toEqual({
      trips: [{ id: trip.id, version }],
      invitations: [],
    });
  });

  it('answers one 404 for an Invitation that does not work, whatever the reason', async () => {
    const { trip, kasias, ania } = await tripWithKasiaAndAnia();
    const created = await invite(trip.id, kasias, {
      participant: { kind: 'existing', id: ania.id },
      email: null,
    });
    const { id, token } = newInvitationSchema.parse(await created.json());
    const blocked = await tripWithKasiaAndAnia();
    const blockedInvitation = newInvitationSchema.parse(
      await (
        await invite(blocked.trip.id, blocked.kasias, {
          participant: { kind: 'existing', id: blocked.ania.id },
          email: null,
        })
      ).json(),
    );
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, blocked.trip.id));
    // The answer, but for the address it names.
    const answers = async (response: Promise<Response>) => {
      const answer = await response;
      const { url: _, ...body } = await answer.json();
      return { status: answer.status, body };
    };

    const wrongToken = await answers(openInvitation(id, 'a'.repeat(43)));
    expect(wrongToken.status).toBe(404);
    expect(await answers(openInvitation(id))).toEqual(wrongToken);
    // In the address, the token counts for nothing.
    expect(
      await answers(fetch(`/api/invitations/${id}?token=${token}`, { headers: deviceHeaders() })),
    ).toEqual(wrongToken);
    expect(await answers(openInvitation(uuidv7(), token))).toEqual(wrongToken);
    expect(await answers(openInvitation('not-a-uuid', token))).toEqual(wrongToken);
    expect(await answers(openInvitation(blockedInvitation.id, blockedInvitation.token))).toEqual(
      wrongToken,
    );
    // Replaced, the old link is dead too.
    await invite(trip.id, kasias, { participant: { kind: 'existing', id: ania.id }, email: null });
    expect(await answers(openInvitation(id, token))).toEqual(wrongToken);
  });

  it("shows the Trip read-only to whoever holds an Invitation's token, as its Participant, without emails", async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    const ferry = plainExpense(kasia, [kasia, ania], { title: 'Ferry' });
    await push(trip.id, kasias, change(ferry));
    const created = await invite(trip.id, kasias, {
      participant: { kind: 'existing', id: ania.id },
      email: 'ania@example.com',
    });
    const { id, token } = newInvitationSchema.parse(await created.json());

    const seen = await seeReadOnly(id, 'trip', token);
    expect(seen.status).toBe(200);
    const body = await seen.text();
    expect(body).not.toContain('@');
    const pull = pullResponseSchema.parse(JSON.parse(body));
    expect(pull.you).toBe(ania.id);
    expect(pull.trip).toEqual(await pulled(trip.id, kasias));

    const history = await seeReadOnly(id, `expenses/${ferry.id}/revisions`, token);
    expect(history.status).toBe(200);
    const { revisions } = revisionsResponseSchema.parse(await history.json());
    expect(revisions).toMatchObject([{ version: 1, expense: { title: 'Ferry' } }]);
  });

  it('answers the read-only routes with the one 404 of an Invitation that does not work', async () => {
    const { trip, kasias, ania } = await tripWithKasiaAndAnia();
    const created = await invite(trip.id, kasias, {
      participant: { kind: 'existing', id: ania.id },
      email: null,
    });
    const { id, token } = newInvitationSchema.parse(await created.json());
    const answers = async (response: Promise<Response>) => {
      const answer = await response;
      const { url: _, ...body } = await answer.json();
      return { status: answer.status, body };
    };
    const dead = await answers(openInvitation(id, 'a'.repeat(43)));
    expect(dead.status).toBe(404);

    for (const path of ['trip', `expenses/${uuidv7()}/revisions`]) {
      expect(await answers(seeReadOnly(id, path, 'a'.repeat(43)))).toEqual(dead);
      expect(await answers(seeReadOnly(id, path))).toEqual(dead);
      expect(await answers(seeReadOnly(uuidv7(), path, token))).toEqual(dead);
      // In the address, the token counts for nothing.
      expect(
        await answers(
          fetch(`/api/invitations/${id}/${path}?token=${token}`, { headers: deviceHeaders() }),
        ),
      ).toEqual(dead);
    }
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, trip.id));
    expect(await answers(seeReadOnly(id, 'trip', token))).toEqual(dead);
  });

  it('lets only an Admin of the Trip create an Invitation, online', async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    const anias = await joined(ania);
    const bartek = { kind: 'new', ...participant('Bartek') } as const;

    expect((await invite(trip.id, anias, { participant: bartek, email: null })).status).toBe(403);
    expect((await invite(trip.id, undefined, { participant: bartek, email: null })).status).toBe(
      401,
    );
    const refused = await invite(trip.id, kasias, {
      participant: { kind: 'existing', id: kasia.id },
      email: null,
    });
    expect(refused.status).toBe(409);
    expect((await pulled(trip.id, kasias)).participants).toHaveLength(2);
  });

  it('lets only an Admin of the Trip list, replace, change and revoke its Invitations', async () => {
    const { trip, kasias, ania } = await tripWithKasiaAndAnia();
    const bartek = participant('Bartek');
    const created = newInvitationSchema.parse(
      await (
        await invite(trip.id, kasias, { participant: { kind: 'new', ...bartek }, email: null })
      ).json(),
    );
    const anias = await joined(ania);
    const listed = (cookie: string) =>
      fetch(`/api/trips/${trip.id}/invitations`, { headers: deviceHeaders(cookie) });
    const manage = (cookie: string, path: string, method: string, body?: InvitationEmailRequest) =>
      fetch(`/api/trips/${trip.id}/invitations/${path}`, {
        method,
        headers: deviceHeaders(cookie),
        body: body && JSON.stringify(body),
      });

    expect(tripInvitationsResponseSchema.parse(await (await listed(kasias)).json())).toEqual({
      invitations: [{ id: created.id, participantId: bartek.id, email: null }],
    });
    expect((await listed(anias)).status).toBe(403);
    expect((await manage(anias, created.id, 'DELETE')).status).toBe(403);

    const changed = await manage(kasias, created.id, 'PATCH', { email: 'Bartek@Example.com' });
    expect(await changed.json()).toEqual({
      id: created.id,
      participantId: bartek.id,
      email: 'bartek@example.com',
    });
    const replaced = await manage(kasias, `${created.id}/replace`, 'POST');
    const { id } = newInvitationSchema.parse(await replaced.json());
    expect((await manage(kasias, id, 'DELETE')).status).toBe(204);
    // Gone, never made, or no id at all: the one 404.
    for (const gone of [id, uuidv7(), 'not-a-uuid']) {
      expect((await manage(kasias, gone, 'DELETE')).status).toBe(404);
    }
  });

  it('lets the Owner hand the Trip over and an Account leave, answering each refusal by its status', async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    const anias = await joined(ania);
    const change = (cookie: string | undefined, path: string, method: 'PUT' | 'DELETE') =>
      fetch(`/api/trips/${trip.id}/${path}`, { method, headers: deviceHeaders(cookie) });

    expect((await change(undefined, `owner/${ania.id}`, 'PUT')).status).toBe(401);
    expect((await change(anias, `owner/${ania.id}`, 'PUT')).status).toBe(403);
    expect((await change(anias, `accounts/${kasia.id}`, 'DELETE')).status).toBe(403);
    expect((await change(kasias, `accounts/${kasia.id}`, 'DELETE')).status).toBe(409);
    expect((await change(kasias, `owner/${uuidv7()}`, 'PUT')).status).toBe(404);

    expect((await change(kasias, `owner/${ania.id}`, 'PUT')).status).toBe(204);
    expect((await change(kasias, `accounts/${kasia.id}`, 'DELETE')).status).toBe(204);
    // Kasia left: her Trip answers her the one 404, and she stays without an Account.
    expect((await pullTrip(trip.id, kasias)).status).toBe(404);
    expect(await pulled(trip.id, anias)).toMatchObject({
      participants: [kasia, ania],
      accounts: [{ participantId: ania.id, role: 'owner' }],
    });
  });

  it("looks up the rate of a currency in the Trip's own on a date, before any Expense needs it", async () => {
    frankfurter.set('2026-07-14', 'BAM', 'EUR', 0.5113);
    const { trip, kasias } = await tripWithKasiaAndAnia();

    const response = await rateResponse(trip.id, kasias, 'BAM', '2026-07-14');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual<RateLookup>({
      status: 'found',
      entry: { date: '2026-07-14', from: 'BAM', to: 'EUR', rate: '0.5113', fixed: true },
    });
    expect((await rateResponse(trip.id, kasias, 'EUR', '2026-07-14')).status).toBe(400);
    expect((await rateResponse(trip.id, kasias, 'BAM', '14.07.2026')).status).toBe(400);
  });

  it('answers a push or pull in an older sync schema "update needed", applying nothing', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const before = await pulled(trip.id, kasias);
    const lidl = change(plainExpense(kasia));

    // `null`: an app from before the sync schema was sent.
    for (const schema of [SYNC_SCHEMA_VERSION - 1, null]) {
      const pushed = await pushResponse(trip.id, [lidl], kasias, schema);
      const pulledOlder = await pullTrip(trip.id, kasias, undefined, schema);

      expect([pushed.status, pulledOlder.status]).toEqual([426, 426]);
    }
    expect(await pulled(trip.id, kasias)).toEqual(before);
  });

  it('refuses an app newer than the server without telling it to update', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const newer = SYNC_SCHEMA_VERSION + 1;

    const pushed = await pushResponse(trip.id, [change(plainExpense(kasia))], kasias, newer);

    expect(pushed.status).toBe(409);
    expect((await pulled(trip.id, kasias)).expenses).toEqual([]);
  });

  it('creates at most 10 Trips an hour per Account, and still takes pushes to the Trips it has', async () => {
    const { cookie } = await signedIn('Kasia');
    const created: TripWithParticipants[] = [];
    for (let count = 0; count < 10; count++) {
      const trip = newTrip(`Trip ${count + 1}`, [participant('Kasia')]);
      expect((await pushResponse(trip.id, creation(trip), cookie)).status).toBe(200);
      created.push(trip);
    }
    const eleventh = newTrip('Trip 11', [participant('Kasia')]);

    const tooMany = await pushResponse(eleventh.id, creation(eleventh), cookie);

    expect(tooMany.status).toBe(429);
    // A rename is a Trip change too, to a Trip the server has.
    const [trip] = created;
    const [kasia] = trip!.participants;
    const changes = [tripChange({ ...trip!, name: 'Croatia 2026' }), change(plainExpense(kasia!))];
    expect((await pushResponse(trip!.id, changes, cookie)).status).toBe(200);
    expect(await pulled(trip!.id, cookie)).toMatchObject({ name: 'Croatia 2026', expenses: [{}] });
    // Another Account creates it.
    const { cookie: another } = await signedIn('Ola');
    expect((await pushResponse(eleventh.id, creation(eleventh), another)).status).toBe(200);
  });

  it("registers and removes the session's own push subscription, for its Account in the Trip", async () => {
    const { trip, ania } = await tripWithKasiaAndAnia();
    const anias = await signedIn('Ania');
    await join(db(), anias.accountId, ania.id);
    const aniasLaptop = await signedInAgainOn(anias.accountId);

    expect((await subscribe(trip.id, anias.cookie, uuidv7())).status).toBe(204);
    expect((await subscribe(trip.id, aniasLaptop, uuidv7())).status).toBe(204);
    expect(await reminderStatus(trip.id, anias.cookie)).toMatchObject({ reachable: [ania.id] });
    // The phone's removal leaves the laptop's.
    expect((await unsubscribe(trip.id, anias.cookie)).status).toBe(204);
    expect(await reminderStatus(trip.id, anias.cookie)).toMatchObject({ reachable: [ania.id] });
    expect((await unsubscribe(trip.id, aniasLaptop)).status).toBe(204);
    expect(await reminderStatus(trip.id, anias.cookie)).toMatchObject({ reachable: [] });
  });

  it('purges the sessions that have expired once it starts, and their push subscriptions', async () => {
    const { trip, kasias, ania } = await tripWithKasiaAndAnia();
    const anias = await signedIn('Ania');
    await join(db(), anias.accountId, ania.id);
    expect((await subscribe(trip.id, anias.cookie, uuidv7())).status).toBe(204);
    await db()
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.accountId, anias.accountId));

    // Expired, it reaches no one already; the purge deletes it.
    expect(await reminderStatus(trip.id, kasias)).toMatchObject({ reachable: [] });
    expect(
      await db().$count(notificationSubscriptions, eq(notificationSubscriptions.tripId, trip.id)),
    ).toBe(1);

    await startServer();

    await expect.poll(() => db().$count(sessions, eq(sessions.accountId, anias.accountId))).toBe(0);
    expect(
      await db().$count(notificationSubscriptions, eq(notificationSubscriptions.tripId, trip.id)),
    ).toBe(0);
  });

  it('takes a push subscription only at a known push service, as in production', async () => {
    await startServer({ env: { NUXT_NOTIFICATIONS_ANY_ENDPOINT: 'false' } });
    onTestFinished(() => startServer());
    const { trip, kasias } = await tripWithKasiaAndAnia();
    const device = uuidv7();

    expect((await subscribe(trip.id, kasias, device)).status).toBe(400);
    const fcm = `https://fcm.googleapis.com/fcm/send/${device}`;
    expect((await subscribe(trip.id, kasias, device, { endpoint: fcm })).status).toBe(204);
  });

  it('refuses a push subscription whose keys are too short to encrypt with', async () => {
    const { trip, kasias } = await tripWithKasiaAndAnia();
    const device = uuidv7();
    const valid = pushService.subscription(device).keys;
    // A browser's public key is 65 bytes and its auth secret 16: these are a byte short.
    const p256dh = randomBytes(64).toString('base64url');
    const auth = randomBytes(15).toString('base64url');
    const subscribeWith = (keys: PushKeys) => subscribe(trip.id, kasias, device, { keys });

    expect((await subscribeWith({ ...valid, p256dh })).status).toBe(400);
    expect((await subscribeWith({ ...valid, auth })).status).toBe(400);
    expect((await subscribeWith(valid)).status).toBe(204);
  });

  it("notifies the devices of the Participants a change affects, but not the author's", async () => {
    const { trip, cookies, kasia, ania, devices } = await subscribedTrip();
    // 30.00 EUR paid by Kasia for herself and Ania; Ola is not in it.
    const expense = plainExpense(kasia, [kasia, ania]);
    const lidl = { ...expense, lineItems: [{ ...expense.lineItems[0]!, unitPrice: 3000 }] };

    await push(trip.id, cookies.kasia, change(lidl));

    const added = { author: 'Kasia', action: 'added', paid: '0.00', share: '15.00' };
    await expect
      .poll(() => pushService.payloadsOf(devices.ania))
      .toEqual([activity(trip, lidl, added)]);
    expect(pushService.payloadsOf(devices.ola)).toEqual([]);
    expect(pushService.payloadsOf(devices.kasia)).toEqual([]);
  });

  it("lets only the creditor of a current suggestion remind, from the session's Participant, sending it to the debtor", async () => {
    const { trip, cookies, kasia, ania, ola, devices } = await subscribedTrip();
    // 24.50 EUR paid by Kasia for herself and Ania: Ania pays Kasia 12.25.
    await push(trip.id, cookies.kasia, change(plainExpense(kasia, [kasia, ania])));

    // Ania owes, Ola is not in it, and nobody owes Ola.
    const notSuggested = { status: 403, body: { refused: 'notSuggested' } };
    expect(await refusalOf(remind(trip.id, cookies.ania, kasia))).toEqual(notSuggested);
    expect(await refusalOf(remind(trip.id, cookies.ola, ania))).toEqual(notSuggested);
    expect(await refusalOf(remind(trip.id, cookies.kasia, ola))).toEqual(notSuggested);
    expect((await remind(trip.id, cookies.kasia, ania)).status).toBe(204);

    await expect
      .poll(() => remindersOf(devices.ania))
      .toEqual([
        {
          kind: 'reminder',
          tripId: trip.id,
          tripName: trip.name,
          currency: trip.currency,
          from: { id: kasia.id, name: 'Kasia' },
          to: ania.id,
          amount: '12.25',
        },
      ]);
    expect(remindersOf(devices.kasia)).toEqual([]);
    expect(remindersOf(devices.ola)).toEqual([]);
  });

  it('refuses a second Reminder for the same pair on the same day, and says so in the status', async () => {
    const { trip, cookies, kasia, ania, ola, devices } = await subscribedTrip();
    // Kasia paid 36.75 EUR for all three: Ania and Ola each pay her 12.25.
    const expense = plainExpense(kasia, [kasia, ania, ola]);
    const lidl = { ...expense, lineItems: [{ ...expense.lineItems[0]!, unitPrice: 3675 }] };
    await push(trip.id, cookies.kasia, change(lidl));

    expect((await remind(trip.id, cookies.kasia, ania)).status).toBe(204);
    expect(await refusalOf(remind(trip.id, cookies.kasia, ania))).toEqual({
      status: 429,
      body: { refused: 'remindedToday' },
    });
    // Another pair is not held back.
    expect((await remind(trip.id, cookies.kasia, ola)).status).toBe(204);

    await expect.poll(() => remindersOf(devices.ola)).toHaveLength(1);
    expect(remindersOf(devices.ania)).toHaveLength(1);
    expect(await reminderStatus(trip.id, cookies.ania)).toEqual({
      reachable: expect.arrayContaining([kasia.id, ania.id, ola.id]),
      remindedToday: expect.arrayContaining([
        { from: kasia.id, to: ania.id },
        { from: kasia.id, to: ola.id },
      ]),
    });
  });

  it('refuses a Reminder to a debtor no device of whom can be notified, so the creditor shares it instead', async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    await push(trip.id, kasias, change(plainExpense(kasia, [kasia, ania])));

    expect(await reminderStatus(trip.id, kasias)).toEqual({ reachable: [], remindedToday: [] });
    expect(await refusalOf(remind(trip.id, kasias, ania))).toEqual({
      status: 409,
      body: { refused: 'unreachable' },
    });
    // Refused, it holds nothing back for later that day.
    await subscribe(trip.id, await joined(ania), uuidv7());
    expect((await remind(trip.id, kasias, ania)).status).toBe(204);
  });
});
