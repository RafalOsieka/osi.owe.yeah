import type { SubscriptionRequest } from '@osi/owe-yeah-domain';
import { and, eq, getTableColumns, gt, inArray, ne, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../db/client';
import { notificationSubscriptions, participants, sessions } from '../db/schema';
import { lockTrip } from '../trip/store';
import { isKnownPushService } from './push-services';

// How many sessions' subscriptions a Trip keeps at most, so a Notification reaches a bounded
// number of push services.
const SUBSCRIPTION_LIMIT = 200;

/**
 * The subscriptions `where` picks, each with the Participant it reaches: the one its session's
 * Account is in its Trip. One whose Account is no longer in the Trip reaches no one, nor does
 * one whose session expired and waits for the purge.
 */
function subscribed(db: Database, where: SQL | undefined) {
  return db
    .select({ ...getTableColumns(notificationSubscriptions), participantId: participants.id })
    .from(notificationSubscriptions)
    .innerJoin(
      sessions,
      and(eq(sessions.id, notificationSubscriptions.sessionId), gt(sessions.expiresAt, new Date())),
    )
    .innerJoin(
      participants,
      and(
        eq(participants.tripId, notificationSubscriptions.tripId),
        eq(participants.accountId, sessions.accountId),
      ),
    )
    .where(where);
}

/**
 * A session's subscription to Notifications in one Trip, as the server keeps it, with the
 * Participant it reaches.
 */
export type NotificationSubscription = Awaited<ReturnType<typeof subscribed>>[number];

/**
 * How a registration went: `registered`, refused as `unknownPushService` (its endpoint is no
 * known push service) or as `tripFull` (the Trip has `SUBSCRIPTION_LIMIT` other sessions').
 */
export type Registration = 'registered' | 'unknownPushService' | 'tripFull';

/**
 * Notification subscriptions (#41), kept in `db`: the only reader and writer of their table,
 * but for an Account taken out of a Trip, whose subscriptions there go in the same transaction
 * (`TripAccounts.removeAccount`). Each is a session's, so a device writes only its own, and it
 * goes when the session ends.
 * Unless `anyEndpoint` (in tests only), the server takes and sends to known push services
 * only (`isKnownPushService`).
 */
export function createSubscriptions(db: Database, { anyEndpoint }: { anyEndpoint: boolean }) {
  const sendsTo = (endpoint: string) => anyEndpoint || isKnownPushService(endpoint);

  return {
    /**
     * Whether the server sends to `endpoint`: subscriptions stored before registration
     * checked endpoints may be at one it doesn't.
     */
    sendsTo,

    /**
     * Registers the session's subscription to the Trip's Notifications, replacing the one it
     * had. The session's Account must be in the Trip, as the route's guard checks. A refused
     * endpoint logs its host, so a push service missing from the list shows up. The Trip is
     * locked while its other sessions' subscriptions are counted, so devices registering at
     * once can't pass the limit together.
     */
    async register(
      tripId: string,
      sessionId: string,
      { endpoint, keys }: SubscriptionRequest,
    ): Promise<Registration> {
      if (!sendsTo(endpoint)) {
        console.warn(`A push endpoint at an unknown host was refused: ${new URL(endpoint).host}`);
        return 'unknownPushService';
      }
      const subscription = { endpoint, p256dh: keys.p256dh, auth: keys.auth };
      return db.transaction(async (tx) => {
        await lockTrip(tx, tripId);
        const others = await tx.$count(
          notificationSubscriptions,
          and(
            eq(notificationSubscriptions.tripId, tripId),
            ne(notificationSubscriptions.sessionId, sessionId),
          ),
        );
        if (others >= SUBSCRIPTION_LIMIT) {
          return 'tripFull';
        }
        await tx
          .insert(notificationSubscriptions)
          .values({ tripId, sessionId, ...subscription })
          .onConflictDoUpdate({
            target: [notificationSubscriptions.tripId, notificationSubscriptions.sessionId],
            set: subscription,
          });
        return 'registered';
      });
    },

    /** Removes the session's subscription to the Trip's Notifications, if it has one. */
    async remove(tripId: string, sessionId: string): Promise<void> {
      await db
        .delete(notificationSubscriptions)
        .where(
          and(
            eq(notificationSubscriptions.tripId, tripId),
            eq(notificationSubscriptions.sessionId, sessionId),
          ),
        );
    },

    /** The Trip's subscriptions that reach a Participant. */
    async ofTrip(tripId: string): Promise<Array<NotificationSubscription>> {
      return subscribed(db, eq(notificationSubscriptions.tripId, tripId));
    },

    /** The Trip's subscriptions that reach `participantId`: every session of its Account's. */
    async ofParticipant(
      tripId: string,
      participantId: string,
    ): Promise<Array<NotificationSubscription>> {
      return subscribed(
        db,
        and(eq(notificationSubscriptions.tripId, tripId), eq(participants.id, participantId)),
      );
    },

    /** The Participants of the Trip some subscription reaches, each once. */
    async reachable(tripId: string): Promise<Array<string>> {
      const reached = await subscribed(db, eq(notificationSubscriptions.tripId, tripId));
      return [...new Set(reached.map(({ participantId }) => participantId))];
    },

    /**
     * Deletes the subscriptions at the `gone` endpoints, in every Trip, and the `unencryptable`
     * ones as they were read, so a device that registers valid keys meanwhile keeps them.
     */
    async prune({
      gone,
      unencryptable,
    }: {
      gone: ReadonlyArray<string>;
      unencryptable: ReadonlyArray<NotificationSubscription>;
    }): Promise<void> {
      const pruned = [
        ...(gone.length > 0 ? [inArray(notificationSubscriptions.endpoint, [...gone])] : []),
        ...unencryptable.map(({ tripId, sessionId, p256dh, auth }) =>
          and(
            eq(notificationSubscriptions.tripId, tripId),
            eq(notificationSubscriptions.sessionId, sessionId),
            eq(notificationSubscriptions.p256dh, p256dh),
            eq(notificationSubscriptions.auth, auth),
          ),
        ),
      ];
      if (pruned.length === 0) {
        return;
      }
      await db.delete(notificationSubscriptions).where(or(...pruned));
    },
  };
}

/** The server's Notification subscriptions (`createSubscriptions`). */
export type Subscriptions = ReturnType<typeof createSubscriptions>;
