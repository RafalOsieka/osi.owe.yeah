import {
  joinResponseSchema,
  meResponseSchema,
  myTripsResponseSchema,
  pullResponseSchema,
  pushEnvelopeSchema,
  pushResponseSchema,
  rateLookupSchema,
  revisionsResponseSchema,
  subscriptionRequestSchema,
} from '@osi/owe-yeah-domain';
import type {
  Currency,
  JoinResponse,
  MeResponse,
  MyTripsResponse,
  PullResponse,
  PushRequest,
  PushResponse,
  RateLookup,
  Revision,
  SubscriptionRequest,
} from '@osi/owe-yeah-domain';
import type { z } from 'zod';
import { OfflineError, SignedOutError } from '../../../app/sync/device';
import type { Reminded, Transport } from '../../../app/sync/device';
import type { Accounts, Session } from '../../../server/accounts/accounts';
import { providerOf } from '../../../server/accounts/identity';
import type { Subscriptions } from '../../../server/notifications/subscriptions';
import type { TripAccounts } from '../../../server/trip/accounts';
import type { Invitations } from '../../../server/trip/invitations';
import type { TripMembers } from '../../../server/trip/members';
import type { Rates } from '../../../server/trip/rates';
import type { TripStore } from '../../../server/trip/store';
import type { TripSync } from '../../../server/trip/sync';
import type { TripAccess } from '../../../server/utils/trip-access';

/**
 * `value` as it arrives on the other side of HTTP: through JSON, and checked by the schema
 * that side checks it with.
 */
function overTheWire<T>(schema: z.ZodType<T>, value: T): T {
  return schema.parse(JSON.parse(JSON.stringify(value)));
}

/** The modules of the server a connection reaches, as its composition root builds them. */
export type Server = {
  accounts: Accounts;
  members: TripMembers;
  tripAccounts: TripAccounts;
  invitations: Invitations;
  sync: TripSync;
  store: TripStore;
  rates: Rates;
  subscriptions: Subscriptions;
};

/**
 * A device's connection to the server's real Trip sync, in process (ADR 0004): the device's
 * `Transport`, behind a network the test controls. As over HTTP, each call carries the device's
 * `session`, which the test can end or switch to another Account's, and the server finds the
 * Account's Trip and its Participant there before any other module sees the call: a call without a
 * live session (none, or one ended or expired) is refused as a 401 is, with a `SignedOutError`, and
 * one about a Trip the Account isn't in as the 404 is. While `offline` nothing gets through; a lost
 * response reaches the server, but its answer never comes back. Calls outside the sync protocol
 * reach the server module behind them too (who is signed in, signing out, My Trips, rate lookups,
 * push subscriptions, Invitations to the Account's email, leaving), or are stubs until they get a
 * module of their own: Reminders. While `failing`, the server answers pushes, pulls, My Trips and
 * who is signed in with an error instead; while
 * `refusingNewTrips`, it refuses a push that would create a Trip, as the creation gate does. The
 * sync schema version is the HTTP adapter's check; an in-process device is always built from the
 * same code as the server.
 */
export class Connection implements Transport {
  offline = false;
  /**
   * Whether the server answers pushes, pulls, My Trips and who is signed in with an error, as a
   * 5xx would.
   */
  failing = false;
  /** Whether the server refuses to create a Trip, as the creation gate does past its limit. */
  refusingNewTrips = false;
  /** How many of the next pushes reach the server but lose their answer on the way back. */
  losePushResponses = 0;
  /** How many of the next pulls reach the server but lose their answer on the way back. */
  losePullResponses = 0;
  /** Every push that reached the server, in order, as the device sent it. */
  readonly pushes: Array<PushRequest> = [];
  /** The Trip of every pull that reached the server, in order. */
  readonly pulls: Array<string> = [];
  /** How many registrations of a push subscription reached the server. */
  subscribeCalls = 0;

  constructor(
    private readonly server: Server,
    /** The session's token the device's calls carry, as its cookie; `null` signed out. */
    public session: string | null,
  ) {}

  /** The session, as the server's guard finds it; throws as for a 401. */
  private async liveSession(): Promise<Session> {
    const session = this.session && (await this.server.accounts.session(this.session));
    if (!session) {
      throw new SignedOutError();
    }
    return session;
  }

  /**
   * The Trip the session's Account is in, its Participant there, and the session; `null` as
   * for the 404.
   */
  private async opened(tripId: string): Promise<TripAccess | null> {
    const { id: sessionId, accountId } = await this.liveSession();
    const membership = await this.server.members.open(tripId, accountId);
    return membership && { ...membership, sessionId };
  }

  /** The Trip as `opened` finds it, throwing as for the 404. */
  private async mustOpen(tripId: string): Promise<TripAccess> {
    const membership = await this.opened(tripId);
    if (!membership) {
      throw new Error('No such Trip');
    }
    return membership;
  }

  private throwIfOffline(): void {
    if (this.offline) {
      throw new OfflineError();
    }
  }

  private throwIfFailing(): void {
    if (this.failing) {
      throw new Error('The server failed');
    }
  }

  /** Throws for an answer lost on the way back, using up one of `counter`'s. */
  private throwIfLost(counter: 'losePushResponses' | 'losePullResponses'): void {
    if (this[counter] === 0) {
      return;
    }
    this[counter]--;
    throw new OfflineError();
  }

  async push(tripId: string, request: PushRequest): Promise<PushResponse | 'notInTrip'> {
    this.throwIfOffline();
    this.throwIfFailing();
    this.pushes.push(request);
    // Only the envelope, as the HTTP adapter: Trip sync reads each change on its own.
    const envelope = overTheWire(pushEnvelopeSchema, request);
    const membership = await this.server.members.openForPush(
      tripId,
      (await this.liveSession()).accountId,
      envelope,
      () => !this.refusingNewTrips,
    );
    if (!membership || membership === 'tooManyTrips') {
      this.throwIfLost('losePushResponses');
      if (!membership) {
        return 'notInTrip';
      }
      throw new Error(`The push was refused: ${membership}`);
    }
    const response = await this.server.sync.push(membership.trip.id, membership.you, envelope);
    this.throwIfLost('losePushResponses');
    return overTheWire(pushResponseSchema, response);
  }

  async pull(tripId: string, since?: number): Promise<PullResponse | 'notInTrip'> {
    this.throwIfOffline();
    this.throwIfFailing();
    this.pulls.push(tripId);
    const membership = await this.opened(tripId);
    const response =
      membership && (await this.server.sync.pull(membership.trip.id, membership.you, since));
    this.throwIfLost('losePullResponses');
    if (!response) {
      return 'notInTrip';
    }
    return overTheWire(pullResponseSchema, response);
  }

  async myTrips(): Promise<MyTripsResponse> {
    this.throwIfOffline();
    this.throwIfFailing();
    const { accountId } = await this.liveSession();
    const [trips, invitations] = await Promise.all([
      this.server.members.tripsOf(accountId),
      this.server.invitations.pending(accountId),
    ]);
    return overTheWire(myTripsResponseSchema, { trips, invitations });
  }

  async joinInvitation(invitationId: string): Promise<JoinResponse> {
    this.throwIfOffline();
    const { accountId } = await this.liveSession();
    const joined = await this.server.invitations.joinPending(invitationId, accountId);
    if (!joined) {
      throw new Error('No such Invitation');
    }
    return overTheWire(joinResponseSchema, joined);
  }

  async declineInvitation(invitationId: string): Promise<void> {
    this.throwIfOffline();
    const { accountId } = await this.liveSession();
    if (!(await this.server.invitations.decline(invitationId, accountId))) {
      throw new Error('No such Invitation');
    }
  }

  async revisions(tripId: string, expenseId: string): Promise<Array<Revision>> {
    this.throwIfOffline();
    const { trip } = await this.mustOpen(tripId);
    const revisions = await this.server.store.revisions(trip.id, expenseId);
    return overTheWire(revisionsResponseSchema, { revisions }).revisions;
  }

  async lookupRate(tripId: string, from: Currency, date: string): Promise<RateLookup> {
    this.throwIfOffline();
    const { trip } = await this.mustOpen(tripId);
    return overTheWire(rateLookupSchema, await this.server.rates.lookup(date, from, trip.currency));
  }

  async subscribe(tripId: string, subscription: SubscriptionRequest): Promise<void> {
    this.throwIfOffline();
    this.subscribeCalls++;
    const { trip, sessionId } = await this.mustOpen(tripId);
    const registration = await this.server.subscriptions.register(
      trip.id,
      sessionId,
      overTheWire(subscriptionRequestSchema, subscription),
    );
    if (registration !== 'registered') {
      throw new Error(`The subscription was refused: ${registration}`);
    }
  }

  async unsubscribe(tripId: string): Promise<void> {
    this.throwIfOffline();
    const membership = await this.opened(tripId);
    if (membership) {
      await this.server.subscriptions.remove(membership.trip.id, membership.sessionId);
    }
  }

  async leave(tripId: string, you: string): Promise<void> {
    this.throwIfOffline();
    const { trip, you: acting } = await this.mustOpen(tripId);
    const left = await this.server.tripAccounts.removeAccount(trip.id, acting, you);
    if (!left || 'refused' in left) {
      throw new Error(`Leaving was refused: ${JSON.stringify(left)}`);
    }
  }

  async me(): Promise<MeResponse> {
    this.throwIfOffline();
    this.throwIfFailing();
    const account = await this.server.accounts.account((await this.liveSession()).accountId);
    if (!account) {
      throw new SignedOutError();
    }
    const { issuer, ...shown } = account;
    return overTheWire(meResponseSchema, { ...shown, provider: providerOf(issuer) });
  }

  async signOut(): Promise<void> {
    this.throwIfOffline();
    if (this.session) {
      await this.server.accounts.signOut(this.session);
    }
    this.session = null;
  }

  async reminderStatus() {
    this.throwIfOffline();
    return { reachable: [], remindedToday: [] };
  }

  async remind(): Promise<Reminded> {
    this.throwIfOffline();
    return 'sent';
  }
}
