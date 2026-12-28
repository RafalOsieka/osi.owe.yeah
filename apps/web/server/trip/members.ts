import { tripChangeSchema, tripIdSchema } from '@osi/owe-yeah-domain';
import type { Participant, PushEnvelope, TripChange } from '@osi/owe-yeah-domain';
import { and, asc, eq, isNull, TransactionRollbackError } from 'drizzle-orm';
import type { Database } from '../db/client';
import { participants, trips } from '../db/schema';
import { storedTripSchema } from './store';
import type { StoredTrip } from './store';

/** Why a push that would create a Trip is refused, when the creation isn't allowed. */
export type TooManyTrips = 'tooManyTrips';

/**
 * A Trip an Account is in, as a request reaches it: the Trip, and `you`, the Account's
 * Participant there, the one acting for every change, Conflict and Reminder of the request.
 */
export type Membership = { trip: StoredTrip; you: string };

/** A Trip change that creates its Trip: one naming its creator. */
type Creation = TripChange & { creator: Participant };

/**
 * Who is in which Trip (ADR 0007): the one server module that turns an Account into the Trips
 * it may reach, and that creates a Trip with its Owner. Requests reach it through the guard
 * (`server/utils/trip-access.ts`), which hands the other modules the Trip and the acting
 * Participant it finds.
 */
export function createTripMembers(db: Database) {
  /**
   * The Trip `tripId` names, if the Account is in it and the operator hasn't blocked it. Not
   * in the Trip, no such Trip, a blocked one and an id that is no Trip id all give `null`.
   */
  async function open(tripId: string, accountId: string): Promise<Membership | null> {
    const id = tripIdSchema.safeParse(tripId);
    if (!id.success) {
      return null;
    }
    const [found] = await db
      .select({
        id: trips.id,
        name: trips.name,
        currency: trips.currency,
        version: trips.version,
        you: participants.id,
      })
      .from(participants)
      .innerJoin(trips, eq(trips.id, participants.tripId))
      .where(
        and(
          eq(participants.tripId, id.data),
          eq(participants.accountId, accountId),
          isNull(trips.blockedAt),
        ),
      );
    if (!found) {
      return null;
    }
    const { you, ...trip } = found;
    return { trip: storedTripSchema.parse(trip), you };
  }

  /**
   * Creates the Trip `creation` makes, in one transaction with its creator's Participant, the
   * Account's, as the Trip's Owner; unless a Trip with that id exists, or the creator's
   * Participant id is another Trip's. `mayCreate` is asked only when the Trip is missing.
   */
  async function createIfMissing(
    tripId: string,
    accountId: string,
    { trip: details, creator }: Creation,
    mayCreate: () => boolean,
  ): Promise<TooManyTrips | null> {
    const [existing] = await db.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId));
    if (existing) {
      return null;
    }
    if (!mayCreate()) {
      return 'tooManyTrips';
    }
    try {
      await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(trips)
          .values({ id: tripId, ...details })
          .onConflictDoNothing()
          .returning({ id: trips.id });
        // Created meanwhile, e.g. by a retry of the same push.
        if (!created) {
          return;
        }
        const [owner] = await tx
          .insert(participants)
          .values({ ...creator, tripId, accountId, role: 'owner', joinedAt: new Date() })
          .onConflictDoNothing()
          .returning({ id: participants.id });
        if (!owner) {
          tx.rollback();
        }
      });
    } catch (error) {
      if (!(error instanceof TransactionRollbackError)) {
        throw error;
      }
    }
    return null;
  }

  return {
    open,

    /**
     * The Trips the Account is in, with their Trip versions, for My Trips on every device: the
     * operator's blocked ones left out, as `open` finds none of them.
     */
    async tripsOf(accountId: string): Promise<Array<{ id: string; version: number }>> {
      return db
        .select({ id: trips.id, version: trips.version })
        .from(participants)
        .innerJoin(trips, eq(trips.id, participants.tripId))
        .where(and(eq(participants.accountId, accountId), isNull(trips.blockedAt)))
        .orderBy(asc(trips.id));
    },

    /**
     * The Trip a sync push of the Account applies its changes to, as `open` finds it. A push
     * whose first Trip change names a `creator` creates the Trip first, if the server doesn't
     * have it yet and `mayCreate` allows it: how a Trip created on a device, maybe offline,
     * reaches the server. Any other push to a Trip the Account isn't in finds none (`null`), and
     * so does one whose Trip someone else created under that id. Refused as `TooManyTrips` when
     * `mayCreate` refuses the creation.
     */
    async openForPush(
      tripId: string,
      accountId: string,
      { changes }: PushEnvelope,
      mayCreate: () => boolean = () => true,
    ): Promise<Membership | TooManyTrips | null> {
      const id = tripIdSchema.safeParse(tripId);
      if (!id.success) {
        return null;
      }
      const creation = changes
        .map((change) => tripChangeSchema.safeParse(change).data)
        .find((change) => change !== undefined);
      const creator = creation?.creator;
      const refused =
        creation &&
        creator &&
        (await createIfMissing(id.data, accountId, { ...creation, creator }, mayCreate));
      if (refused) {
        return refused;
      }
      return open(id.data, accountId);
    },
  };
}

export type TripMembers = ReturnType<typeof createTripMembers>;
