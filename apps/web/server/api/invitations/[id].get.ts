import { NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import type { InvitationResponse } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler, getRouterParam } from 'nuxt/server';
import { invitations } from '../../trip';
import { invitationToken } from '../../utils/invitation-access';

/**
 * An Invitation as its link shows it (`Invitations.open`), to whoever holds its token, signed
 * in or not. One 404 for an Invitation that doesn't work, whatever the reason.
 */
export default defineEventHandler(async (event): Promise<InvitationResponse> => {
  const invitation = await invitations().open(
    getRouterParam(event, 'id') ?? '',
    invitationToken(event),
  );
  if (!invitation) {
    throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  }
  return invitation;
});
