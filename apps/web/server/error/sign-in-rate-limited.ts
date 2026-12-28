import type { SignInRefusal } from '@osi/owe-yeah-domain';
import { getQuery, getRequestURL, sendRedirect } from 'h3';
import { defineNitroErrorHandler } from 'nitropack/runtime';
import { z } from 'zod';
import { returnPath } from '../accounts/sign-in';

// A sign-in's start (`/auth/google`) and its callback (`/auth/google/callback`).
const SIGN_IN_PATH = /^\/auth\/[^/]+(\/callback)?$/;

/**
 * One of the server's error handlers (`nuxt.config.ts`), before Nuxt's: a sign-in the request rate
 * limiter stopped goes back to the sign-in screen, which says so (`rateLimited`), rather than
 * to an error page, as signing in is a full-page navigation. Its start returns to the page it
 * started from, its callback to My Trips. Every other error is left to the next handler.
 * Written against nitropack v2 and h3 v1, as error handlers are theirs: `nuxt/server` has no
 * way to send a response from one.
 */
export default defineNitroErrorHandler((error, event) => {
  const signingIn = SIGN_IN_PATH.exec(getRequestURL(event).pathname);
  if (error.statusCode !== 429 || !signingIn) {
    return;
  }
  const returnTo = signingIn[1]
    ? '/'
    : returnPath(z.string().catch('/').parse(getQuery(event).returnTo));
  const refusal: SignInRefusal = { refused: 'rateLimited' };
  return sendRedirect(event, `${returnTo}#${new URLSearchParams(refusal)}`, 302);
});
