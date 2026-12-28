import { NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import type { JoinResponse } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler, getRouterParam } from 'nuxt/server';
import { invitations } from '../../../trip';
import { requireAccount } from '../../../utils/account-access';
import { invitationToken } from '../../../utils/invitation-access';

/**
 * Joins the signed-in Account to the Trip through the Invitation (`Invitations.join`): the
 * Trip it is in now, or was in already. 401 without a session; 403 when the Invitation doesn't
 * name the Account's email; one 404 for an Invitation that doesn't work.
 */
export default defineEventHandler(async (event): Promise<JoinResponse> => {
  const { accountId } = await requireAccount(event);
  const joined = await invitations().join(
    getRouterParam(event, 'id') ?? '',
    invitationToken(event),
    accountId,
  );
  if (!joined) {
    throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  }
  if ('refused' in joined) {
    throw createError({ status: 403, statusText: 'Not the Invitation email' });
  }
  return joined;
});
