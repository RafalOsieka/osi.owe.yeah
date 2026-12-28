import { pushEnvelopeSchema } from '@osi/owe-yeah-domain';
import type { PushResponse } from '@osi/owe-yeah-domain';
import { defineEventHandler, readValidatedBody, useRuntimeConfig } from 'nuxt/server';
import { tripSync } from '../../../trip';
import { LruMap } from '../../../utils/lru-map';
import { requireTrip } from '../../../utils/trip-access';

const HOUR_MS = 60 * 60 * 1000;

/**
 * The Trips each Account has created in its current hour, which starts with the first of them,
 * for the 10,000 Accounts seen most recently.
 */
const creations = new LruMap<string, { count: number; since: number }>(10_000);

/**
 * Counts a Trip created by the Account `accountId`, unless it has created `limit` Trips this
 * hour already. Kept in memory, so a restart starts every count again.
 */
function mayCreateTrip(accountId: string, limit: number): boolean {
  const now = Date.now();
  const known = creations.get(accountId);
  const current = known && now - known.since < HOUR_MS ? known : { count: 0, since: now };
  const allowed = current.count < limit;
  creations.set(accountId, allowed ? { ...current, count: current.count + 1 } : current);
  return allowed;
}

/**
 * The sync push over HTTP (`TripSync.push`), for the Trip the request may reach, which a push
 * that creates it creates first (`requireTrip`), its changes made by the Participant acting for
 * the request. Only the envelope is read here: a push whose envelope or change ids are
 * unreadable is refused as a whole with 400. Trip sync reads each change. A push that would
 * create a Trip gets 429 once its Account has created `tripsPerHour` this hour; the device
 * keeps it queued and sends it again later.
 */
export default defineEventHandler(async (event): Promise<PushResponse> => {
  const envelope = await readValidatedBody(event, pushEnvelopeSchema);
  const { tripsPerHour } = useRuntimeConfig();
  const mayCreate = (accountId: string) => mayCreateTrip(accountId, tripsPerHour);
  const { trip, you } = await requireTrip(event, { envelope, mayCreate });
  return tripSync().push(trip.id, you, envelope);
});
