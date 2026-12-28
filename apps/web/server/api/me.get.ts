import type { MeResponse } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler } from 'nuxt/server';
import { accounts } from '../accounts';
import { providerOf } from '../accounts/identity';
import { requireAccount } from '../utils/account-access';

/**
 * The signed-in Account: its id, name and email, and the provider it signs in with. 401 when
 * the device isn't signed in, which is how the app knows to show the sign-in screen. Like every
 * signed-in request, it slides the session.
 */
export default defineEventHandler(async (event): Promise<MeResponse> => {
  const { accountId } = await requireAccount(event);
  const account = await accounts().account(accountId);
  if (!account) {
    throw createError({ status: 401, statusText: 'Not signed in' });
  }
  const { issuer, ...shown } = account;
  return { ...shown, provider: providerOf(issuer) };
});
