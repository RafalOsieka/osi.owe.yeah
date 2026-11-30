import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { tripAccounts } from '../../../../trip';
import { refuseUnlessChanged } from '../../../../utils/account-refusals';
import { requireTrip } from '../../../../utils/trip-access';

/**
 * The Owner hands the Trip over to the Account that is its Participant `participantId`
 * (`TripAccounts.handOver`), online only, at once; the device's next pull shows it.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, you } = await requireTrip(event);
  const participantId = getRouterParam(event, 'participantId') ?? '';
  refuseUnlessChanged(await tripAccounts().handOver(trip.id, you, participantId));
  event.res.status = 204;
});
