import {
  pullResponseSchema,
  pushEnvelopeSchema,
  pushResponseSchema,
  rateLookupSchema,
  revisionsResponseSchema,
  subscriptionRequestSchema,
  type Currency,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type RateLookup,
  type Revision,
  type SubscriptionRequest,
} from '@osi/owe-yeah-domain';
import type { z } from 'zod';
import {
  OfflineError,
  type Reminded,
  type Transport,
  type TokenLookup,
} from '../../../app/sync/device';
import type { Subscriptions } from '../../../server/notifications/subscriptions';
import type { TripLinks } from '../../../server/trip/links';
import type { Rates } from '../../../server/trip/rates';
import type { StoredTrip, TripStore } from '../../../server/trip/store';
import type { TripSync } from '../../../server/trip/sync';

/**
 * `value` as it arrives on the other side of HTTP: through JSON, and checked by the schema
 * that side checks it with.
 */
function overTheWire<T>(schema: z.ZodType<T>, value: T): T {
  return schema.parse(JSON.parse(JSON.stringify(value)));
}

/**
 * A device's connection to the server's real Trip sync, in process (ADR 0004): the device's
 * `Transport`s (`connect`), behind a network the test controls. As over HTTP, each call
 * carries the token its transport looks up for the Trip, and the server opens the Trip by its
 * Trip link before any other module sees the call. While `offline` nothing gets through; a
 * lost response reaches the server, but its answer never comes back. Calls outside the sync
 * protocol reach the server module behind them too (rate lookups, push subscriptions), or are
 * stubs until they get a module of their own: Reminders. While `failing`, the server answers
 * pushes and pulls with an error instead. The sync schema version is the HTTP adapter's
 * check; an in-process device is always built from the same code as the server.
 */
export class Connection {
  offline = false;
  /** Whether the server answers pushes and pulls with an error, as a 5xx would. */
  failing = false;
  /** How many of the next pushes reach the server but lose their answer on the way back. */
  losePushResponses = 0;
  /** How many of the next pulls reach the server but lose their answer on the way back. */
  losePullResponses = 0;
  /** Every push that reached the server, in order, as the device sent it. */
  readonly pushes: PushRequest[] = [];
  /** How many registrations of a push subscription reached the server. */
  subscribeCalls = 0;

  constructor(
    private readonly links: TripLinks,
    private readonly sync: TripSync,
    private readonly store: TripStore,
    private readonly rates: Rates,
    private readonly subscriptions: Subscriptions,
  ) {}

  /**
   * `createDevice`'s `connect`: a transport over this connection whose calls carry the token
   * `tokenOf` finds for their Trip.
   */
  readonly connect = (tokenOf: TokenLookup): Transport => ({
    push: (tripId, request) => this.push(tokenOf, tripId, request),
    pull: (tripId, since) => this.pull(tokenOf, tripId, since),
    lookupRate: (tripId, from, date) => this.lookupRate(tokenOf, tripId, from, date),
    revisions: (tripId, expenseId) => this.revisions(tokenOf, tripId, expenseId),
    subscribe: (tripId, deviceId, request) => this.subscribe(tokenOf, tripId, deviceId, request),
    unsubscribe: (tripId, deviceId) => this.unsubscribe(tokenOf, tripId, deviceId),
    reminderStatus: async () => {
      this.throwIfOffline();
      return { reachable: [], remindedToday: [] };
    },
    remind: async (): Promise<Reminded> => {
      this.throwIfOffline();
      return 'sent';
    },
  });

  /** The Trip the token `tokenOf` finds opens, as the server's guard finds it; `null` if none. */
  private async opened(tokenOf: TokenLookup, tripId: string): Promise<StoredTrip | null> {
    const token = await tokenOf(tripId);
    return token === undefined ? null : this.links.open(tripId, token);
  }

  private throwIfOffline(): void {
    if (this.offline) throw new OfflineError();
  }

  private throwIfFailing(): void {
    if (this.failing) throw new Error('The server failed');
  }

  /** Throws for an answer lost on the way back, using up one of `counter`'s. */
  private throwIfLost(counter: 'losePushResponses' | 'losePullResponses'): void {
    if (this[counter] === 0) return;
    this[counter]--;
    throw new OfflineError();
  }

  private async push(
    tokenOf: TokenLookup,
    tripId: string,
    request: PushRequest,
  ): Promise<PushResponse> {
    this.throwIfOffline();
    this.throwIfFailing();
    this.pushes.push(request);
    // Only the envelope, as the HTTP adapter: Trip sync reads each change on its own.
    const envelope = overTheWire(pushEnvelopeSchema, request);
    const token = await tokenOf(tripId);
    const trip =
      token === undefined ? 'invalidLink' : await this.links.openForPush(tripId, token, envelope);
    if (trip === 'invalidLink' || trip === 'tooManyTrips') {
      this.throwIfLost('losePushResponses');
      throw new Error(`The push was refused: ${trip}`);
    }
    const response = await this.sync.push(trip.id, envelope);
    this.throwIfLost('losePushResponses');
    return overTheWire(pushResponseSchema, response);
  }

  private async pull(
    tokenOf: TokenLookup,
    tripId: string,
    since?: number,
  ): Promise<PullResponse | 'invalidLink'> {
    this.throwIfOffline();
    this.throwIfFailing();
    const trip = await this.opened(tokenOf, tripId);
    const response = trip && (await this.sync.pull(trip.id, since));
    this.throwIfLost('losePullResponses');
    if (!response) return 'invalidLink';
    return overTheWire(pullResponseSchema, response);
  }

  private async revisions(
    tokenOf: TokenLookup,
    tripId: string,
    expenseId: string,
  ): Promise<Revision[]> {
    this.throwIfOffline();
    const trip = await this.opened(tokenOf, tripId);
    if (!trip) throw new Error('The Trip link was refused');
    const revisions = await this.store.revisions(trip.id, expenseId);
    return overTheWire(revisionsResponseSchema, { revisions }).revisions;
  }

  private async lookupRate(
    tokenOf: TokenLookup,
    tripId: string,
    from: Currency,
    date: string,
  ): Promise<RateLookup> {
    this.throwIfOffline();
    const trip = await this.opened(tokenOf, tripId);
    if (!trip) throw new Error('The Trip link was refused');
    return overTheWire(rateLookupSchema, await this.rates.lookup(date, from, trip.currency));
  }

  private async subscribe(
    tokenOf: TokenLookup,
    tripId: string,
    deviceId: string,
    request: SubscriptionRequest,
  ): Promise<void> {
    this.throwIfOffline();
    this.subscribeCalls++;
    const trip = await this.opened(tokenOf, tripId);
    if (!trip) throw new Error('The Trip link was refused');
    const registration = await this.subscriptions.register(
      trip.id,
      deviceId,
      overTheWire(subscriptionRequestSchema, request),
    );
    if (registration !== 'registered')
      throw new Error(`The subscription was refused: ${registration}`);
  }

  private async unsubscribe(tokenOf: TokenLookup, tripId: string, deviceId: string): Promise<void> {
    this.throwIfOffline();
    const trip = await this.opened(tokenOf, tripId);
    if (trip) await this.subscriptions.remove(trip.id, deviceId);
  }
}
