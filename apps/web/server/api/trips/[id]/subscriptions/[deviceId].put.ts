import { subscriptionRequestSchema } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler, getRouterParam, readValidatedBody } from 'nuxt/server';
import { z } from 'zod';
import type { Registration } from '../../../../notifications/subscriptions';
import { subscriptions } from '../../../../trip';
import { requireTrip } from '../../../../utils/trip-access';

// The answer to each refused registration.
const refusals = {
  unknownPushService: { status: 400, statusText: 'Not a known push service' },
  tripFull: { status: 409, statusText: 'Too many subscriptions in the Trip' },
} satisfies Record<Exclude<Registration, 'registered'>, { status: number; statusText: string }>;

/**
 * Registers a device's subscription to Notifications in the Trip (#41) for the Participant
 * acting for the request, or replaces it (`Subscriptions.register`). The device sends it again
 * until it gets through. The `deviceId` route param is the device's opaque id. An endpoint at
 * no known push service gets 400, and a new device in a Trip that is full 409, which the device
 * keeps sending, as it does any refusal.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, you } = await requireTrip(event);
  const deviceId = z.uuid().safeParse(getRouterParam(event, 'deviceId'));
  if (!deviceId.success) throw createError({ status: 400, statusText: 'Invalid device id' });
  const request = await readValidatedBody(event, subscriptionRequestSchema);
  const registration = await subscriptions().register(trip.id, deviceId.data, you, request);
  if (registration !== 'registered') throw createError(refusals[registration]);
  event.res.status = 204;
});
