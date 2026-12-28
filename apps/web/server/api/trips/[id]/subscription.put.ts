import { subscriptionRequestSchema } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler, readValidatedBody } from 'nuxt/server';
import type { Registration } from '../../../notifications/subscriptions';
import { subscriptions } from '../../../trip';
import { requireTrip } from '../../../utils/trip-access';

// The answer to each refused registration.
const refusals = {
  unknownPushService: { status: 400, statusText: 'Not a known push service' },
  tripFull: { status: 409, statusText: 'Too many subscriptions in the Trip' },
} satisfies Record<Exclude<Registration, 'registered'>, { status: number; statusText: string }>;

/**
 * Registers the session's subscription to Notifications in the Trip (#41), or replaces it
 * (`Subscriptions.register`): it reaches the session's Account, and no other session's can be
 * written here. The device sends it again until it gets through. An endpoint at no known push
 * service gets 400, and a new session in a Trip that is full 409, which the device keeps
 * sending, as it does any refusal.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, sessionId } = await requireTrip(event);
  const request = await readValidatedBody(event, subscriptionRequestSchema);
  const registration = await subscriptions().register(trip.id, sessionId, request);
  if (registration !== 'registered') {
    throw createError(refusals[registration]);
  }
  event.res.status = 204;
});
