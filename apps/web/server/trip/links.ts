import {
  tripChangeSchema,
  tripIdSchema,
  tripTokenSchema,
  type PushEnvelope,
  type TripChange,
} from '@osi/owe-yeah-domain';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { trips } from '../db/schema';
import { hashTripToken } from '../utils/trip-token';
import { storedTripSchema, type StoredTrip } from './store';

/**
 * Why a request is refused the Trip it names: no valid Trip link. It doesn't say whether the
 * Trip exists, except to a push that creates one, which is refused when the id is taken. That
 * is left as it is: Trip ids are UUIDv7s, and guessing one is infeasible.
 */
export type InvalidLink = 'invalidLink';

/** Why a push that would create a Trip is refused, when the creation isn't allowed. */
export type TooManyTrips = 'tooManyTrips';

/**
 * The Trip link, the credential of ADR 0001, and the one server module that sees its token:
 * which Trip a token opens, and creating a Trip under one. Requests reach it through the
 * guard (`server/utils/trip-access.ts`), which hands the other modules the Trip it opens.
 */
export function createTripLinks(db: Database) {
  /**
   * The Trip `tripId` names, if `token` is its Trip link's token. A wrong token, an unknown
   * Trip and an id that is no Trip id all give `null` alike.
   */
  async function open(tripId: string, token: string): Promise<StoredTrip | null> {
    const id = tripIdSchema.safeParse(tripId);
    if (!id.success) return null;
    const [trip] = await db
      .select({ id: trips.id, name: trips.name, currency: trips.currency, version: trips.version })
      .from(trips)
      .where(and(eq(trips.id, id.data), eq(trips.tokenHash, hashTripToken(token))));
    return trip ? storedTripSchema.parse(trip) : null;
  }

  /**
   * Creates the Trip `tripId` under `token`, unless a Trip with that id (or token) exists
   * already. `mayCreate` is asked only when the Trip is missing. Answers why the push is
   * refused, if it is: a token too weak to be a Trip link, or a creation `mayCreate` refused.
   */
  async function createIfMissing(
    tripId: string,
    token: string,
    details: TripChange['trip'],
    mayCreate: () => boolean,
  ): Promise<InvalidLink | TooManyTrips | null> {
    const id = tripIdSchema.safeParse(tripId);
    if (!id.success) return null;
    const [existing] = await db.select({ id: trips.id }).from(trips).where(eq(trips.id, id.data));
    if (existing) return null;
    const strong = tripTokenSchema.safeParse(token);
    if (!strong.success) return 'invalidLink';
    if (!mayCreate()) return 'tooManyTrips';
    await db
      .insert(trips)
      .values({ id: id.data, ...details, tokenHash: hashTripToken(strong.data) })
      .onConflictDoNothing();
    return null;
  }

  return {
    open,

    /**
     * The Trip a sync push under `token` applies its changes to, as `open` finds it. A push
     * carrying a Trip change creates the Trip first, if the server doesn't have it yet and
     * `mayCreate` allows it: how a Trip created on a device, maybe offline, reaches the
     * server. Only the first Trip change's details are read, and whether the push may then
     * use the Trip is still for its Trip link to say. Refused as `InvalidLink`, or as
     * `TooManyTrips` when `mayCreate` refuses the creation.
     */
    async openForPush(
      tripId: string,
      token: string,
      { changes }: PushEnvelope,
      mayCreate: () => boolean = () => true,
    ): Promise<StoredTrip | InvalidLink | TooManyTrips> {
      const creation = changes
        .map((change) => tripChangeSchema.safeParse(change).data)
        .find((change) => change !== undefined);
      const refused = creation && (await createIfMissing(tripId, token, creation.trip, mayCreate));
      if (refused) return refused;
      return (await open(tripId, token)) ?? 'invalidLink';
    },
  };
}

export type TripLinks = ReturnType<typeof createTripLinks>;
