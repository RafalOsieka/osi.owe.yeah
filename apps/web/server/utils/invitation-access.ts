import { INVITATION_TOKEN_HEADER, NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import { createError, getRequestHeader, type RequestEvent } from 'nuxt/server';

/**
 * The Invitation token the request carries in its header (`INVITATION_TOKEN_HEADER`): never in
 * the address, so it reaches no server log. Without one, refused with the one 404 an Invitation
 * that doesn't work gets.
 */
export function invitationToken(event: RequestEvent): string {
  const token = getRequestHeader(event, INVITATION_TOKEN_HEADER);
  if (!token) throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  return token;
}
