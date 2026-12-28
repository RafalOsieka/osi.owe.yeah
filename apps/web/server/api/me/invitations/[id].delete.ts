import { NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler, getRouterParam } from 'nuxt/server';
import { invitations } from '../../../trip';
import { requireAccount } from '../../../utils/account-access';

/**
 * Declines an Invitation to the signed-in Account's email, from My Trips
 * (`Invitations.decline`): its email goes, and its link stays read-only. 204 once declined; 401
 * without a session; one 404 for an Invitation that doesn't work or no longer names the
 * Account's email.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { accountId } = await requireAccount(event);
  const declined = await invitations().decline(getRouterParam(event, 'id') ?? '', accountId);
  if (!declined) {
    throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  }
  event.res.status = 204;
});
