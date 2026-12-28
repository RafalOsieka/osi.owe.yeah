import { NO_SUCH_TRIP } from '@osi/owe-yeah-domain';
import type { PushEnvelope } from '@osi/owe-yeah-domain';
import { createError, getRouterParam } from 'nuxt/server';
import type { RequestEvent } from 'nuxt/server';
import { tripMembers } from '../trip';
import type { Membership } from '../trip/members';
import { requireAccount } from './account-access';

/**
 * A sync push that may create the Trip it names: its envelope, and the creation gate, asked
 * with the Account that would create it.
 */
type CreatingPush = { envelope: PushEnvelope; mayCreate: (accountId: string) => boolean };

/** A request's way into a Trip: the Account's membership, and the session it came with. */
export type TripAccess = Membership & { sessionId: string };

/**
 * The guard of every Trip route: the Trip in the `id` route param, if the session's Account is
 * in it (`TripMembers.open`), the Participant acting for the request, which the route hands
 * the Trip modules, and the session, which holds the device's subscription. A sync push passes
 * `creating`, so a push that creates the Trip creates it first (`TripMembers.openForPush`).
 * Refused with 401 without a session (`requireAccount`); with one 404 for a Trip the Account
 * isn't in, one that doesn't exist and one the operator blocked alike; and with 429 for a
 * creation the gate refuses.
 */
export async function requireTrip(
  event: RequestEvent,
  creating?: CreatingPush,
): Promise<TripAccess> {
  const { accountId, sessionId } = await requireAccount(event);
  const id = getRouterParam(event, 'id') ?? '';
  const membership = creating
    ? await tripMembers().openForPush(id, accountId, creating.envelope, () =>
        creating.mayCreate(accountId),
      )
    : await tripMembers().open(id, accountId);
  if (membership === 'tooManyTrips') {
    throw createError({ status: 429, statusText: 'Too many new Trips' });
  }
  if (!membership) {
    throw createError({ status: 404, statusText: NO_SUCH_TRIP });
  }
  return { ...membership, sessionId };
}

/**
 * The 403 a Trip route answers to an Account that isn't the Trip's Owner or an Admin, for a
 * change only they make (`NotAdmin`).
 */
export function notAdminError() {
  return createError({ status: 403, statusText: 'Not an Admin' });
}
