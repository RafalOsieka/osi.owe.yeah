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
  type ReminderStatus,
  type Revision,
  type SubscriptionRequest,
} from '@osi/owe-yeah-domain';
import type { z } from 'zod';
import {
  OfflineError,
  type Reminded,
  type Transport,
  type TripTokens,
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
 * `Transport`, behind a network the test controls. As over HTTP, each call carries the Trip
 * token the device has for it (`connect`), and the server opens the Trip by its Trip link
 * before any other module sees the call. While `offline` nothing gets through; a
 * lost response reaches the server, but its answer never comes back. Calls outside the sync
 * protocol reach the server module behind them too (rate lookups, push subscriptions), or are
 * stubs until they get a module of their own: Reminders. While `failing`, the server answers
 * pushes and pulls with an error instead. The sync schema version is the HTTP adapter's
 * check; an in-process device is always built from the same code as the server.
 */
export class Connection implements Transport {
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

  // The Trip tokens of the device this connects, once it is connected.
  private tokens: TripTokens = async () => undefined;

  constructor(
    private readonly links: TripLinks,
    private readonly sync: TripSync,
    private readonly store: TripStore,
    private readonly rates: Rates,
    private readonly subscriptions: Subscriptions,
  ) {}

  /** Connects a device: `createDevice`'s `connect`, so calls carry the device's Trip tokens. */
  readonly connect = (tokens: TripTokens): Transport => {
    this.tokens = tokens;
    return this;
  };

  /** The Trip the device's token for it opens, as the server's guard finds it; `null` if none. */
  private async opened(tripId: string): Promise<StoredTrip | null> {
    const token = await this.tokens(tripId);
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

  async push(tripId: string, request: PushRequest): Promise<PushResponse> {
    this.throwIfOffline();
    this.throwIfFailing();
    this.pushes.push(request);
    // Only the envelope, as the HTTP adapter: Trip sync reads each change on its own.
    const envelope = overTheWire(pushEnvelopeSchema, request);
    const token = await this.tokens(tripId);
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

  async pull(tripId: string, since?: number): Promise<PullResponse | 'invalidLink'> {
    this.throwIfOffline();
    this.throwIfFailing();
    const trip = await this.opened(tripId);
    const response = trip && (await this.sync.pull(trip.id, since));
    this.throwIfLost('losePullResponses');
    if (!response) return 'invalidLink';
    return overTheWire(pullResponseSchema, response);
  }

  async revisions(tripId: string, expenseId: string): Promise<Revision[]> {
    this.throwIfOffline();
    const trip = await this.opened(tripId);
    if (!trip) throw new Error('The Trip link was refused');
    const revisions = await this.store.revisions(trip.id, expenseId);
    return overTheWire(revisionsResponseSchema, { revisions }).revisions;
  }

  async lookupRate(tripId: string, from: Currency, date: string): Promise<RateLookup> {
    this.throwIfOffline();
    const trip = await this.opened(tripId);
    if (!trip) throw new Error('The Trip link was refused');
    return overTheWire(rateLookupSchema, await this.rates.lookup(date, from, trip.currency));
  }

  async subscribe(tripId: string, deviceId: string, request: SubscriptionRequest): Promise<void> {
    this.throwIfOffline();
    this.subscribeCalls++;
    const trip = await this.opened(tripId);
    if (!trip) throw new Error('The Trip link was refused');
    const registration = await this.subscriptions.register(
      trip.id,
      deviceId,
      overTheWire(subscriptionRequestSchema, request),
    );
    if (registration !== 'registered')
      throw new Error(`The subscription was refused: ${registration}`);
  }

  async unsubscribe(tripId: string, deviceId: string): Promise<void> {
    this.throwIfOffline();
    const trip = await this.opened(tripId);
    if (trip) await this.subscriptions.remove(trip.id, deviceId);
  }

  async reminderStatus(): Promise<ReminderStatus> {
    this.throwIfOffline();
    return { reachable: [], remindedToday: [] };
  }

  async remind(): Promise<Reminded> {
    this.throwIfOffline();
    return 'sent';
  }
}
