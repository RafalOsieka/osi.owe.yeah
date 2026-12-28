import {
  createError,
  defineEventHandler,
  getRequestURL,
  getRouterParam,
  sendRedirect,
} from 'nuxt/server';
import { accounts, signIn } from '../../../accounts';
import { providerOf } from '../../../accounts/identity';
import { refuseSignIn, startSession, takePendingSignIn } from '../../../utils/account-access';

/**
 * Where the provider returns the browser to. Validates the ID token against the sign-in the
 * browser started, then signs the Account in with a session cookie, creating it when the
 * Allowlist has its email, and sends the browser to the path the sign-in returns to. A refusal
 * stores nothing and is said in the fragment (`SignInRefusal`); a sign-in that failed or was
 * cancelled returns there without a session. Logs what failed, never whose sign-in it was.
 */
export default defineEventHandler(async (event) => {
  const provider = getRouterParam(event, 'provider');
  if (!signIn().offers(provider)) {
    throw createError({ status: 404 });
  }
  const pending = takePendingSignIn(event);
  if (!pending) {
    return sendRedirect(event, '/', 302);
  }
  const { returnTo } = pending;

  let identity;
  try {
    identity = await signIn().complete(provider, getRequestURL(event).search, pending);
  } catch (error) {
    console.warn(`A ${provider} sign-in failed: ${String(error)}`);
    return sendRedirect(event, returnTo, 302);
  }
  if (identity === 'noVerifiedEmail' || identity === 'workAccount') {
    return refuseSignIn(event, returnTo, { refused: identity });
  }
  const { email } = identity;
  const session = await accounts().signIn(identity);
  if (session === 'notAllowed') {
    return refuseSignIn(event, returnTo, { refused: session, email });
  }
  if ('emailTakenBy' in session) {
    const holder = providerOf(session.emailTakenBy);
    return refuseSignIn(event, returnTo, { refused: 'emailTaken', email, provider: holder });
  }
  await startSession(event, session);
  return sendRedirect(event, returnTo, 302);
});
