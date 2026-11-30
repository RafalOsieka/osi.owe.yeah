import { useRuntimeConfig } from 'nuxt/server';
import { getDb } from '../db';
import { lazy } from '../utils/lazy';
import { createAccounts } from './accounts';
import { createSignIn } from './sign-in';

// The composition root of Accounts and signing in: the one place that reaches for the shared
// database and the runtime config for them. Each module is built on first use (`lazy`).

export const accounts = lazy(() => createAccounts(getDb()));

export const signIn = lazy(() => {
  const { origin, google, microsoft, insecureIssuer } = useRuntimeConfig();
  return createSignIn({ origin, providers: { google, microsoft }, insecureIssuer });
});
