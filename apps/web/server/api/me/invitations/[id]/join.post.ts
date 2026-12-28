import { NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import type { JoinResponse } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler, getRouterParam } from 'nuxt/server';
import { invitations } from '../../../../trip';
import { requireAccount } from '../../../../utils/account-access';

/**
 * Joins the signed-in Account to the Trip through an Invitation to its email, from My Trips
 * (`Invitations.joinPending`): the Trip it is in now, or was in already. 401 without a session;
 * one 404 for an Invitation that doesn't work or no longer names the Account's email.
 */
export default defineEventHandler(async (event): Promise<JoinResponse> => {
  const { accountId } = await requireAccount(event);
  const joined = await invitations().joinPending(getRouterParam(event, 'id') ?? '', accountId);
  if (!joined) {
    throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  }
  return joined;
});
