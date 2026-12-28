import type { SignInRefusal } from '@osi/owe-yeah-domain';
import {
  createError,
  deleteCookie,
  getCookie,
  sendRedirect,
  setCookie,
  useRuntimeConfig,
} from 'nuxt/server';
import type { RequestEvent } from 'nuxt/server';
import { accounts } from '../accounts';
import type { NewSession } from '../accounts/accounts';
import { pendingSignInSchema } from '../accounts/sign-in';
import type { PendingSignIn } from '../accounts/sign-in';

// The session cookie, and the one that holds a sign-in between its start and its callback.
const SESSION_COOKIE = 'owe-yeah-session';
const SIGN_IN_COOKIE = 'owe-yeah-sign-in';
// How long a started sign-in may take at the provider.
const SIGN_IN_MAX_AGE_S = 10 * 60;

/**
 * A cookie's name and attributes: HttpOnly, `Secure` and `__Host-` prefixed, so no other host
 * of the domain can set it; neither over plain http, in development and the ui suite
 * (`insecureCookies`).
 * `sameSite`: `strict` for the session, so no other site's request carries it (with the CSRF
 * check, `server/middleware/csrf.ts`); `lax` for a sign-in, as the provider's redirect back is
 * a navigation from another site.
 */
function cookie(name: string, sameSite: 'strict' | 'lax') {
  const secure = !useRuntimeConfig().insecureCookies;
  const options = { httpOnly: true, secure, sameSite, path: '/' };
  return { name: secure ? `__Host-${name}` : name, options };
}

/** Gives the device a session's cookie, which lasts as long as the session. */
function setSessionCookie(event: RequestEvent, { token, expiresAt }: NewSession): void {
  const { name, options } = cookie(SESSION_COOKIE, 'strict');
  const maxAge = Math.round((expiresAt.getTime() - Date.now()) / 1000);
  setCookie(event, name, token, { ...options, maxAge });
}

/** Signs the device in with a new session, ending the one its cookie named before, if any. */
export async function startSession(event: RequestEvent, session: NewSession): Promise<void> {
  const previous = getCookie(event, cookie(SESSION_COOKIE, 'strict').name);
  if (previous) {
    await accounts().signOut(previous);
  }
  setSessionCookie(event, session);
}

/**
 * The guard of every route for a signed-in Account: the session the cookie names and its
 * Account, refused with 401 without a live session. A session it slides gets its cookie again,
 * with the new expiry.
 */
export async function requireAccount(
  event: RequestEvent,
): Promise<{ accountId: string; sessionId: string }> {
  const token = getCookie(event, cookie(SESSION_COOKIE, 'strict').name);
  const session = token ? await accounts().session(token) : null;
  if (!token || !session) {
    throw createError({ status: 401, statusText: 'Not signed in' });
  }
  if (session.slid) {
    setSessionCookie(event, { token, expiresAt: session.expiresAt });
  }
  return { accountId: session.accountId, sessionId: session.id };
}

/** Signs the device out: ends the session its cookie names, if any, and deletes the cookie. */
export async function endSession(event: RequestEvent): Promise<void> {
  const { name, options } = cookie(SESSION_COOKIE, 'strict');
  const token = getCookie(event, name);
  if (token) {
    await accounts().signOut(token);
  }
  deleteCookie(event, name, options);
}

/** Keeps a started sign-in on the device until its callback (`takePendingSignIn`). */
export function keepPendingSignIn(event: RequestEvent, pending: PendingSignIn): void {
  const { name, options } = cookie(SIGN_IN_COOKIE, 'lax');
  setCookie(event, name, JSON.stringify(pending), { ...options, maxAge: SIGN_IN_MAX_AGE_S });
}

/** The sign-in the device started, read once: its cookie is deleted. `null` without one. */
export function takePendingSignIn(event: RequestEvent): PendingSignIn | null {
  const { name, options } = cookie(SIGN_IN_COOKIE, 'lax');
  const value = getCookie(event, name);
  if (value === undefined) {
    return null;
  }
  deleteCookie(event, name, options);
  try {
    return pendingSignInSchema.parse(JSON.parse(value));
  } catch {
    return null;
  }
}

/**
 * Sends the browser back to `returnTo`, a path of the app, saying why its sign-in was refused
 * in the fragment, which reaches no server log.
 */
export function refuseSignIn(event: RequestEvent, returnTo: string, refusal: SignInRefusal) {
  return sendRedirect(event, `${returnTo}#${new URLSearchParams(refusal)}`, 302);
}
