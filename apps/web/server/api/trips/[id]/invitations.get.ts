import type { TripInvitationsResponse } from '@osi/owe-yeah-domain';
import { defineEventHandler } from 'nuxt/server';
import { invitations } from '../../../trip';
import { managed } from '../../../utils/invitation-access';
import { requireTrip } from '../../../utils/trip-access';

/**
 * The Trip's live Invitations with their emails (`Invitations.list`), for the People page of an
 * Admin online. Refused with 403 for an Account that isn't the Trip's Owner or an Admin.
 */
export default defineEventHandler(async (event): Promise<TripInvitationsResponse> => {
  const { trip, you } = await requireTrip(event);
  return { invitations: managed(await invitations().list(trip.id, you)) };
});
