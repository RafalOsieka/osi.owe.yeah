import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { tripAdmins } from '../../../../trip';
import { refuseUnlessChanged } from '../../../../utils/admin-access';
import { requireTrip } from '../../../../utils/trip-access';

/**
 * An Admin makes the Account that is the Trip's Participant `participantId` an Admin
 * (`TripAdmins.makeAdmin`), online only; the device's next pull shows it.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, you } = await requireTrip(event);
  const participantId = getRouterParam(event, 'participantId') ?? '';
  refuseUnlessChanged(await tripAdmins().makeAdmin(trip.id, you, participantId));
  event.res.status = 204;
});
