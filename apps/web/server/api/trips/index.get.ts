import type { MyTripsResponse } from '@osi/owe-yeah-domain';
import { defineEventHandler } from 'nuxt/server';
import { invitations, tripMembers } from '../../trip';
import { requireAccount } from '../../utils/account-access';

/**
 * My Trips for the signed-in Account (`TripMembers.tripsOf`, `Invitations.pending`): each Trip
 * it is in with its Trip version, and the live Invitations to its email. 401 without a session.
 */
export default defineEventHandler(async (event): Promise<MyTripsResponse> => {
  const { accountId } = await requireAccount(event);
  const [trips, pending] = await Promise.all([
    tripMembers().tripsOf(accountId),
    invitations().pending(accountId),
  ]);
  return { trips, invitations: pending };
});
