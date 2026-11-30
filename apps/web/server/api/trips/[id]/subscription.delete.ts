import { defineEventHandler } from 'nuxt/server';
import { subscriptions } from '../../../trip';
import { requireTrip } from '../../../utils/trip-access';

/**
 * Deletes the session's subscription to Notifications in the Trip (#41): its device turned
 * notifications off or forgot the Trip. Deleting one the server doesn't have is fine, so a
 * retry is too.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, sessionId } = await requireTrip(event);
  await subscriptions().remove(trip.id, sessionId);
  event.res.status = 204;
});
