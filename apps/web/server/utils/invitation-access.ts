import { INVITATION_TOKEN_HEADER, NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import { createError, getRequestHeader, getRouterParam } from 'nuxt/server';
import type { RequestEvent } from 'nuxt/server';
import { invitations } from '../trip';
import type { SeenReadOnly } from '../trip/invitations';
import type { NotAdmin } from '../trip/people-changes';
import { notAdminError } from './trip-access';

/**
 * The Invitation token the request carries in its header (`INVITATION_TOKEN_HEADER`): never in
 * the address, so it reaches no server log. Without one, refused with the one 404 an Invitation
 * that doesn't work gets.
 */
export function invitationToken(event: RequestEvent): string {
  const token = getRequestHeader(event, INVITATION_TOKEN_HEADER);
  if (!token) {
    throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  }
  return token;
}

/**
 * What an Admin's request about the Trip's Invitations answers: refused with 403 for an Account
 * that isn't the Trip's Owner or an Admin, and with the one 404 for an Invitation the Trip
 * doesn't have, whether it never had it or it died meanwhile.
 */
export function managed<T extends object>(result: T | NotAdmin | null): T {
  if (result === null) {
    throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  }
  if ('refused' in result) {
    throw notAdminError();
  }
  return result;
}

/**
 * The guard of the read-only routes: the Trip the Invitation in the `id` route param shows to
 * whoever holds its token (`Invitations.readOnly`), and its Participant, "you" there. They need
 * no session. Refused with the one 404 for an Invitation that doesn't work, whatever the reason.
 */
export async function requireReadOnly(event: RequestEvent): Promise<SeenReadOnly> {
  const access = await invitations().readOnly(
    getRouterParam(event, 'id') ?? '',
    invitationToken(event),
  );
  if (!access) {
    throw createError({ status: 404, statusText: NO_SUCH_INVITATION });
  }
  return access;
}
