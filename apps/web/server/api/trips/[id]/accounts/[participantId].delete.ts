import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { tripAccounts } from '../../../../trip';
import { refuseUnlessChanged } from '../../../../utils/account-refusals';
import { requireTrip } from '../../../../utils/trip-access';

/**
 * Takes the Account that is the Trip's Participant `participantId` out of the Trip
 * (`TripAccounts.removeAccount`), online only: an Admin removes it, or it leaves, when it is
 * the session's own. Never the Owner's. Its devices find the Trip gone on their next pull.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, you } = await requireTrip(event);
  const participantId = getRouterParam(event, 'participantId') ?? '';
  refuseUnlessChanged(await tripAccounts().removeAccount(trip.id, you, participantId));
  event.res.status = 204;
});
