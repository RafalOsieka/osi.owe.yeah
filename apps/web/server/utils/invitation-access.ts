import { INVITATION_TOKEN_HEADER, NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import { createError, getRequestHeader, type RequestEvent } from 'nuxt/server';
import type { NotAdmin } from '../trip/invitations';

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

/**
 * What an Admin's request about the Trip's Invitations answers: refused with 403 for an Account
 * that isn't the Trip's Owner or an Admin, and with the one 404 for an Invitation the Trip
 * doesn't have, whether it never had it or it died meanwhile.
 */
export function managed<T extends object>(result: T | NotAdmin | null): T {
  if (result === null) throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  if ('refused' in result) throw createError({ status: 403, statusText: 'Not an Admin' });
  return result;
}
