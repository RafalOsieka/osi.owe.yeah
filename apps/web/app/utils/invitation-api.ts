import { INVITATION_TOKEN_HEADER, NO_SUCH_INVITATION } from '@osi/owe-yeah-domain';
import { z } from 'zod';

/** The server's answer about an Invitation, as far as a failure reads it; `null` for none. */
export type InvitationAnswer = { status: number; _data?: unknown } | null;

/** The body of the server's own 404 for an Invitation that doesn't work. */
const noSuchInvitationSchema = z.object({ statusMessage: z.literal(NO_SUCH_INVITATION) });

/**
 * Asks the server about an Invitation at `path`, its token in the header, which reaches no
 * server log: the answer, whatever its status, or `null` when none came back (e.g. no signal).
 */
export function askInvitation(path: string, token: string, method: 'GET' | 'POST' = 'GET') {
  const headers = { [INVITATION_TOKEN_HEADER]: token };
  return syncApi.raw(path, { method, headers, ignoreResponseError: true }).catch(() => null);
}

/**
 * What a failed answer about an Invitation shows: the server's own 404 says the Invitation
 * doesn't work (`dead`); no answer offline says a connection is needed; anything else, such as
 * the rate limiter, can be tried again (`failed`), and never reads as a dead Invitation.
 */
export function invitationFailure(response: InvitationAnswer): 'offline' | 'dead' | 'failed' {
  if (!response) {
    return navigator.onLine ? 'failed' : 'offline';
  }
  const dead = response.status === 404 && noSuchInvitationSchema.safeParse(response._data).success;
  return dead ? 'dead' : 'failed';
}
