import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { tripAccounts } from '../../../../trip';
import { refuseUnlessChanged } from '../../../../utils/account-refusals';
import { requireTrip } from '../../../../utils/trip-access';

/**
 * An Admin makes the Account that is the Trip's Participant `participantId` an Admin
 * (`TripAccounts.makeAdmin`), online only; the device's next pull shows it.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, you } = await requireTrip(event);
  const participantId = getRouterParam(event, 'participantId') ?? '';
  refuseUnlessChanged(await tripAccounts().makeAdmin(trip.id, you, participantId));
  event.res.status = 204;
});
