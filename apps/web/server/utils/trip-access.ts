import { TRIP_TOKEN_HEADER, type PushEnvelope } from '@osi/owe-yeah-domain';
import { createError, getRequestHeader, getRouterParam, type RequestEvent } from 'nuxt/server';
import { tripLinks } from '../trip';
import type { StoredTrip } from '../trip/store';

/** A sync push that may create the Trip it names: its envelope, and the creation gate. */
type Creating = { envelope: PushEnvelope; mayCreate: () => boolean };

/**
 * The guard of every Trip route: the Trip the request may reach, which the route hands the
 * Trip modules. Today that is the Trip its Trip link opens (`TripLinks.open`): the Trip id in
 * the `id` route param and its token in the `x-trip-token` header. A sync push passes
 * `creating`, so a push that creates the Trip creates it first (`TripLinks.openForPush`).
 * Refused with 401 without a valid Trip link, whether or not the Trip exists, and with 429
 * for a creation the gate refuses.
 */
export async function requireTrip(event: RequestEvent, creating?: Creating): Promise<StoredTrip> {
  const id = getRouterParam(event, 'id');
  const token = getRequestHeader(event, TRIP_TOKEN_HEADER);
  if (!id || !token) throw invalidTripLink();
  const trip = creating
    ? await tripLinks().openForPush(id, token, creating.envelope, creating.mayCreate)
    : await tripLinks().open(id, token);
  if (trip === 'tooManyTrips') throw createError({ status: 429, statusText: 'Too many new Trips' });
  if (!trip || trip === 'invalidLink') throw invalidTripLink();
  return trip;
}

/** The answer to a request without a valid Trip link, whether or not the Trip exists. */
function invalidTripLink() {
  return createError({ status: 401, statusText: 'Invalid Trip link' });
}
