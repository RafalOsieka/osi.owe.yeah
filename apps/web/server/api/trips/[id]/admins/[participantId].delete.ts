import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { tripAdmins } from '../../../../trip';
import { refuseUnlessChanged } from '../../../../utils/admin-access';
import { requireTrip } from '../../../../utils/trip-access';

/**
 * An Admin takes Admin away from the Account that is the Trip's Participant `participantId`, or
 * steps down with their own (`TripAdmins.takeAdmin`), online only; the device's next pull
 * shows it. Never from the Owner.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, you } = await requireTrip(event);
  const participantId = getRouterParam(event, 'participantId') ?? '';
  refuseUnlessChanged(await tripAdmins().takeAdmin(trip.id, you, participantId));
  event.res.status = 204;
});
