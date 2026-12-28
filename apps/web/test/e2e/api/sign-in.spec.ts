import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  providersResponseSchema,
} from '@osi/owe-yeah-domain';
import type { Provider } from '@osi/owe-yeah-domain';
import { createTest, fetch, startServer } from '@nuxt/test-utils/e2e';
import { afterAll, beforeAll, expect, inject, it, onTestFinished } from 'vitest';
import { DEFAULT_PERSON, STAND_IN_CLIENT, startOidcProvider } from '../harness/oidc-provider';
import { allow, describeWithDocker } from '../harness/postgres';

const describeApi = describeWithDocker();

// Signs in through the stand-in provider, never through Google.
const provider = await startOidcProvider();

/** A free port on 127.0.0.1, so the server's public origin is known before it starts. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => {
    server.close(resolve);
  });
  return port;
}

const port = await freePort();
const origin = `http://127.0.0.1:${port}`;

/** The headers the app sends with a sync API request. */
const appHeaders = { [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION) };

/** The cookie a `Set-Cookie` header sets, as a browser would send it back. */
function sentBack(setCookie: string): string {
  return setCookie.split(';')[0] ?? '';
}

/** The `Set-Cookie` header of `response` for the cookie called `name`. */
function setCookieOf(response: Response, name: string): string | undefined {
  return response.headers.getSetCookie().find((header) => header.startsWith(`${name}=`));
}

const SESSION_COOKIE = '__Host-owe-yeah-session';
const SIGN_IN_COOKIE = '__Host-owe-yeah-sign-in';

/**
 * A browser's sign-in with `provider` from its start to its callback, starting with `query` and
 * the callback reached with the stand-in's answer changed by `tamper`, on a browser with the
 * `session` cookie if given: the start's response, and the callback's.
 */
async function signIn(
  query = '',
  {
    provider = 'google',
    tamper = (callback: URL) => callback,
    session,
  }: { provider?: Provider; tamper?: (callback: URL) => URL; session?: string } = {},
) {
  const start = await fetch(`/auth/${provider}${query}`, { redirect: 'manual' });
  const signInCookie = setCookieOf(start, SIGN_IN_COOKIE);
  const authorize = await globalThis.fetch(start.headers.get('location') ?? '', {
    redirect: 'manual',
  });
  const callback = tamper(new URL(authorize.headers.get('location') ?? ''));
  const back = await fetch(`${callback.pathname}${callback.search}`, {
    redirect: 'manual',
    headers: {
      cookie: [signInCookie && sentBack(signInCookie), session].filter(Boolean).join('; '),
    },
  });
  return { start, signInCookie, callback, back };
}

/** Signs in an allowlisted person and returns the session cookie the browser sends back. */
async function sessionCookie(): Promise<string> {
  const { back } = await signIn();
  const session = setCookieOf(back, SESSION_COOKIE);
  if (!session) {
    throw new Error('No session cookie');
  }
  return sentBack(session);
}

function me(cookie?: string): Promise<Response> {
  const headers = new Headers(appHeaders);
  if (cookie) {
    headers.set('cookie', cookie);
  }
  return fetch('/api/me', { headers });
}

// Starting again uses up what is left, until the limiter stops it.
const startAgain = () => fetch('/auth/google?returnTo=/trips/abc', { redirect: 'manual' });

const offered = async () =>
  providersResponseSchema.parse(
    await (await fetch('/api/providers', { headers: appHeaders })).json(),
  );

describeApi('Signing in', () => {
  const server = createTest({
    rootDir: fileURLToPath(new URL('../../..', import.meta.url)),
    server: true,
    port,
    env: {
      DATABASE_URL: inject('databaseUrl'),
      NUXT_ORIGIN: origin,
      NUXT_GOOGLE_CLIENT_ID: STAND_IN_CLIENT.id,
      NUXT_GOOGLE_CLIENT_SECRET: STAND_IN_CLIENT.secret,
      NUXT_GOOGLE_ISSUER: provider.issuer,
      NUXT_MICROSOFT_CLIENT_ID: STAND_IN_CLIENT.id,
      NUXT_MICROSOFT_CLIENT_SECRET: STAND_IN_CLIENT.secret,
      NUXT_MICROSOFT_ISSUER: provider.issuer,
      NUXT_INSECURE_ISSUER: 'true',
    },
  });
  beforeAll(server.beforeAll, server.ctx.options.setupTimeout);
  afterAll(server.afterAll, server.ctx.options.teardownTimeout);
  afterAll(provider.close);
  beforeAll(() => {
    allow(inject('databaseUrl')!, DEFAULT_PERSON.email);
  });

  it('starts at the provider, with state, nonce and PKCE in a short-lived Lax cookie', async () => {
    const { start, signInCookie } = await signIn();

    const authorize = new URL(start.headers.get('location') ?? '');
    expect(start.status).toBe(302);
    expect(`${authorize.origin}${authorize.pathname}`).toBe(`${provider.issuer}/authorize`);
    expect(authorize.searchParams.get('redirect_uri')).toBe(`${origin}/auth/google/callback`);
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    for (const param of ['state', 'nonce', 'code_challenge']) {
      expect(authorize.searchParams.get(param), param).toBeTruthy();
    }
    expect(signInCookie).toMatch(/; Max-Age=600;/);
    expect(signInCookie).toMatch(/; HttpOnly/);
    expect(signInCookie).toMatch(/; Secure/);
    expect(signInCookie).toMatch(/; SameSite=Lax/);
  });

  it('signs an allowlisted person in with a Strict session cookie for 180 days, back where they started', async () => {
    const { back } = await signIn(`?returnTo=${encodeURIComponent('/trips/abc?tab=1')}`);

    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/trips/abc?tab=1');
    const session = setCookieOf(back, SESSION_COOKIE);
    expect(session).toMatch(/; Max-Age=15552000;/);
    expect(session).toMatch(/; Path=\//);
    expect(session).toMatch(/; HttpOnly/);
    expect(session).toMatch(/; Secure/);
    expect(session).toMatch(/; SameSite=Strict/);
    // The sign-in's own cookie is spent.
    expect(setCookieOf(back, SIGN_IN_COOKIE)).toMatch(/Max-Age=0/);
    const account = await me(sentBack(session!));
    expect(account.status).toBe(200);
    expect(await account.json()).toMatchObject({
      email: DEFAULT_PERSON.email,
      name: DEFAULT_PERSON.name,
      provider: 'google',
    });
  });

  it.each(['https://evil.example/', '//evil.example/trips', String.raw`/\evil.example`, 'trips'])(
    'returns to the app, never to %s',
    async (returnTo) => {
      const { back } = await signIn(`?returnTo=${encodeURIComponent(returnTo)}`);

      expect(back.headers.get('location')).toBe('/');
      expect(setCookieOf(back, SESSION_COOKIE)).toBeDefined();
    },
  );

  it('refuses an email not on the Allowlist at the callback, naming it only in the fragment', async () => {
    provider.signInAs({
      looksLike: 'google',
      subject: 'kasia',
      email: 'Kasia.Nowak@o2.pl',
      emailVerified: true,
      name: 'Kasia',
    });
    onTestFinished(() => provider.signInAs(DEFAULT_PERSON));

    const { back } = await signIn('?returnTo=/trips/abc');

    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe(
      '/trips/abc#refused=notAllowed&email=kasia.nowak%40o2.pl',
    );
    expect(setCookieOf(back, SESSION_COOKIE)).toBeUndefined();
  });

  it('refuses a sign-in whose email the provider has not verified', async () => {
    provider.signInAs({ ...DEFAULT_PERSON, subject: 'unverified', emailVerified: false });
    onTestFinished(() => provider.signInAs(DEFAULT_PERSON));

    const { back } = await signIn();

    expect(back.headers.get('location')).toBe('/#refused=noVerifiedEmail');
    expect(setCookieOf(back, SESSION_COOKIE)).toBeUndefined();
  });

  it('signs no one in at a callback the browser did not start, or whose state is not its own', async () => {
    const forged = await signIn('?returnTo=/trips/abc', {
      tamper: (callback) => {
        callback.searchParams.set('state', 'forged');
        return callback;
      },
    });
    const callback = (await signIn()).callback;
    const withoutCookie = await fetch(`${callback.pathname}${callback.search}`, {
      redirect: 'manual',
    });

    expect(forged.back.headers.get('location')).toBe('/trips/abc');
    expect(setCookieOf(forged.back, SESSION_COOKIE)).toBeUndefined();
    expect(withoutCookie.headers.get('location')).toBe('/');
    expect(setCookieOf(withoutCookie, SESSION_COOKIE)).toBeUndefined();
  });

  it('signs a personal Microsoft account in, back where it started', async () => {
    allow(inject('databaseUrl')!, 'ola.nowak@outlook.com');
    provider.signInAs({
      looksLike: 'microsoft',
      subject: 'ola-oid',
      email: 'Ola.Nowak@Outlook.com',
      emailVerified: true,
      name: 'Ola',
    });
    onTestFinished(() => provider.signInAs(DEFAULT_PERSON));

    const { start, back } = await signIn('?returnTo=/trips/abc', { provider: 'microsoft' });

    const authorize = new URL(start.headers.get('location') ?? '');
    expect(authorize.searchParams.get('redirect_uri')).toBe(`${origin}/auth/microsoft/callback`);
    expect(back.headers.get('location')).toBe('/trips/abc');
    const session = setCookieOf(back, SESSION_COOKIE);
    expect(session).toMatch(/; SameSite=Strict/);
    expect(await (await me(sentBack(session!))).json()).toMatchObject({
      email: 'ola.nowak@outlook.com',
      name: 'Ola',
      provider: 'microsoft',
    });
  });

  it('refuses a Microsoft sign-in with no email, as unverified', async () => {
    provider.signInAs({
      looksLike: 'microsoft',
      subject: 'no-email-oid',
      email: 'unverified@outlook.com',
      emailVerified: false,
      name: 'Unverified',
    });
    onTestFinished(() => provider.signInAs(DEFAULT_PERSON));

    const { back } = await signIn('', { provider: 'microsoft' });

    expect(back.headers.get('location')).toBe('/#refused=noVerifiedEmail');
    expect(setCookieOf(back, SESSION_COOKIE)).toBeUndefined();
  });

  it('refuses a sign-in whose email another Account has, naming the provider it signs in with', async () => {
    await sessionCookie();
    provider.signInAs({ ...DEFAULT_PERSON, looksLike: 'microsoft', subject: 'alex-oid' });
    onTestFinished(() => provider.signInAs(DEFAULT_PERSON));

    const { back } = await signIn('?returnTo=/trips/abc', { provider: 'microsoft' });

    expect(back.headers.get('location')).toBe(
      '/trips/abc#refused=emailTaken&email=alex%40example.com&provider=google',
    );
    expect(setCookieOf(back, SESSION_COOKIE)).toBeUndefined();
  });

  it('offers each provider it is configured with, and no other', async () => {
    expect(await offered()).toEqual({ providers: ['google', 'microsoft'] });

    onTestFinished(() => startServer());
    await startServer({ env: { NUXT_MICROSOFT_CLIENT_ID: '' } });

    expect(await offered()).toEqual({ providers: ['google'] });
    expect((await fetch('/auth/microsoft', { redirect: 'manual' })).status).toBe(404);
  });

  it('sends a sign-in the rate limiter stops back where it started, saying so', async () => {
    onTestFinished(() => startServer());
    // The limiter is off in the suite: on, every address gets 3 requests a minute.
    await startServer({
      env: {
        NUXT_SECURITY_RATE_LIMITER: JSON.stringify({ tokensPerInterval: 3, interval: 60_000 }),
      },
    });
    const start = await fetch('/auth/google?returnTo=/trips/abc', { redirect: 'manual' });
    const signInCookie = sentBack(setCookieOf(start, SIGN_IN_COOKIE)!);
    const authorize = await globalThis.fetch(start.headers.get('location') ?? '', {
      redirect: 'manual',
    });
    const callback = new URL(authorize.headers.get('location') ?? '');
    let stopped = await startAgain();
    for (
      let tries = 1;
      tries < 5 && stopped.headers.get('location')?.startsWith(provider.issuer);
      tries++
    ) {
      stopped = await startAgain();
    }
    expect(stopped.status).toBe(302);
    expect(stopped.headers.get('location')).toBe('/trips/abc#refused=rateLimited');

    const back = await fetch(`${callback.pathname}${callback.search}`, {
      redirect: 'manual',
      headers: { cookie: signInCookie },
    });

    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/#refused=rateLimited');
    expect(setCookieOf(back, SESSION_COOKIE)).toBeUndefined();
    // Anything else it stops is an error, as before.
    expect((await fetch('/api/me', { headers: appHeaders })).status).toBe(429);
  });

  it('says who is signed in only with a live session', async () => {
    expect((await me()).status).toBe(401);
    expect((await me(`${SESSION_COOKIE}=not-a-session`)).status).toBe(401);
  });

  it('signing in again on a device ends the session it had', async () => {
    const before = await sessionCookie();

    const { back } = await signIn('', { session: before });

    expect((await me(before)).status).toBe(401);
    expect((await me(sentBack(setCookieOf(back, SESSION_COOKIE)!))).status).toBe(200);
  });

  it('signs out: ends the session and deletes its cookie', async () => {
    const cookie = await sessionCookie();

    const signedOut = await fetch('/api/session', {
      method: 'DELETE',
      headers: { ...appHeaders, cookie },
    });

    expect(signedOut.status).toBe(204);
    expect(setCookieOf(signedOut, SESSION_COOKIE)).toMatch(/Max-Age=0/);
    expect((await me(cookie)).status).toBe(401);
  });

  it('refuses a state-changing request from another site, or without the app header', async () => {
    const cookie = await sessionCookie();
    const signOut = (headers: Record<string, string>) =>
      fetch('/api/session', { method: 'DELETE', headers: { cookie, ...headers } });

    const refused = [
      await signOut({ ...appHeaders, 'sec-fetch-site': 'cross-site' }),
      await signOut({ ...appHeaders, 'sec-fetch-site': 'same-site' }),
      await signOut({ ...appHeaders, origin: 'https://evil.example' }),
      await fetch('/auth/google', { method: 'POST', headers: { cookie } }),
    ];

    expect(refused.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
    expect((await me(cookie)).status).toBe(200);
    const fromTheApp = await signOut({ ...appHeaders, 'sec-fetch-site': 'same-origin', origin });
    expect(fromTheApp.status).toBe(204);
    expect((await me(cookie)).status).toBe(401);
  });

  it('refuses to start without a sign-in provider', async () => {
    onTestFinished(() => startServer());

    const noProvider = { NUXT_GOOGLE_CLIENT_ID: '', NUXT_MICROSOFT_CLIENT_ID: '' };
    await expect(startServer({ env: noProvider })).rejects.toThrow(
      /No sign-in provider is configured/,
    );
  });
});
