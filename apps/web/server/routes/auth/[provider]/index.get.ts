import {
  createError,
  defineEventHandler,
  getQuery,
  getRouterParam,
  sendRedirect,
} from 'nuxt/server';
import { z } from 'zod';
import { signIn } from '../../../accounts';
import { returnPath } from '../../../accounts/sign-in';
import { keepPendingSignIn } from '../../../utils/account-access';

/**
 * Starts a sign-in with the provider the path names (`/auth/google?returnTo=/trips/…`): keeps
 * its `state`, nonce and PKCE verifier in a short-lived cookie and sends the browser to the
 * provider, which returns it to the callback. `returnTo` is where the app goes once signed in,
 * a path of the app only. A provider that can't be reached sends the browser back there.
 */
export default defineEventHandler(async (event) => {
  const provider = getRouterParam(event, 'provider');
  if (!signIn().offers(provider)) {
    throw createError({ status: 404 });
  }
  const returnTo = returnPath(z.string().catch('/').parse(getQuery(event).returnTo));
  try {
    const { url, pending } = await signIn().start(provider, returnTo);
    keepPendingSignIn(event, pending);
    return sendRedirect(event, url.href, 302);
  } catch (error) {
    console.warn(`A ${provider} sign-in could not start: ${String(error)}`);
    return sendRedirect(event, returnTo, 302);
  }
});
