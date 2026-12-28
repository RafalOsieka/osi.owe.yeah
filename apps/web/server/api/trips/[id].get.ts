import { pullQuerySchema } from '@osi/owe-yeah-domain';
import type { PullResponse } from '@osi/owe-yeah-domain';
import { defineEventHandler, getValidatedQuery } from 'nuxt/server';
import { tripSync } from '../../trip';
import { requireTrip } from '../../utils/trip-access';

/**
 * The whole-Trip pull over HTTP (`TripSync.pull`), for the Trip the request may reach
 * (`requireTrip`) and `since`, the Trip version the device has.
 */
export default defineEventHandler(async (event): Promise<PullResponse> => {
  const { since } = await getValidatedQuery(event, pullQuerySchema);
  const { trip, you } = await requireTrip(event);
  return tripSync().pull(trip.id, you, since);
});
