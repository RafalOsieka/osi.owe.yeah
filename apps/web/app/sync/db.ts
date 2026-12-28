import {
  expenseChangeSchema,
  expenseVersionSchema,
  participantChangeSchema,
  tripChangeSchema,
} from '@osi/owe-yeah-domain';
import type {
  ChangeResult,
  Currency,
  MeResponse,
  Participant,
  ParticipantChange,
  RateEntry,
  ServerTrip,
  SubscriptionRequest,
  TripChange,
  TripCurrency,
} from '@osi/owe-yeah-domain';
import { Dexie } from 'dexie';
import type { EntityTable } from 'dexie';
import { z } from 'zod';
import { migrations } from './migrations';

/**
 * Something sync did to this device's changes that the user should hear about, kept until
 * they dismiss it: a removed Participant an Expense of theirs brought back, a removal the
 * server refused as an Expense references them (`removalRefused`), as they have an Account
 * by now (`participantHasAccount`) or as you're no longer an Admin (`removalNotAdmin`), a
 * change to a Participant an Admin removed meanwhile, which only an Admin brings back
 * (`removedMeanwhile`), a change of the Trip name, the Trip currency or both (`changed`) it refused as you're no longer
 * an Admin, a new Trip currency it refused because the Trip has a Repayment now, a change of
 * the Trip details or of a Participant the server couldn't read and that is lost (`about` says
 * what it changed), or a Participant it refused because the Trip has as many as it can have.
 */
export type Notice = { id: string } & (
  | { kind: 'participantRestored'; participant: Participant; expenseTitle: string }
  | { kind: 'removalRefused'; participant: Participant }
  | { kind: 'participantHasAccount'; participant: Participant }
  | { kind: 'removalNotAdmin'; participant: Participant }
  | { kind: 'removedMeanwhile'; participant: Participant }
  | { kind: 'tripChangeNotAdmin'; changed: 'name' | 'currency' | 'both' }
  | { kind: 'currencyChangeRefused'; currency: TripCurrency }
  | { kind: 'tooManyParticipants'; participant: Participant }
  | {
      kind: 'changeRefused';
      about: Pick<TripChange, 'kind' | 'trip'> | Pick<ParticipantChange, 'kind' | 'participant'>;
    }
);

/**
 * A Notice on My Trips, which belongs to the device rather than to a Trip: the signed-in Account
 * is no longer in the Trip `tripName` (removed, left on another device, or the Trip erased or
 * blocked), so the device deleted it, losing the `unsaved` changes it had queued. It never says
 * why, as the server doesn't either.
 */
export type DeviceNotice = {
  id: string;
  kind: 'noLongerInTrip';
  tripName: string;
  unsaved: number;
};

/**
 * The Account whose data the device holds, as the server last said it (`/api/me`): for the
 * Account page offline, the Sign in again sheet's email, and the check for a different Account
 * signing in. A device holds one Account's data at a time.
 */
export type DeviceAccount = MeResponse;

/** The browser's push subscription: where the server sends to, and the keys it encrypts with. */
export type BrowserSubscription = SubscriptionRequest;

/**
 * Push notifications for one Trip on this device (#41). The server gets the device's
 * subscription on sync while the toggle is on, and loses it once it is off.
 */
export type DeviceNotifications = {
  /** The browser's push subscription while the toggle is on; `null` while it is off. */
  subscription: BrowserSubscription | null;
  /** The endpoint the server last took for this device; `null` when it has none. */
  registered: { endpoint: string } | null;
};

/** Push notifications as a Trip new on this device has them: off. */
export const NOTIFICATIONS_OFF: DeviceNotifications = { subscription: null, registered: null };

/**
 * A Trip on this device: you there, the Trip as the server last answered it, its cached rate
 * entries, the currency of the last Expense saved here, what sync has to tell, its push
 * notifications, and the versions its own Expense changes got.
 */
export type DeviceTrip = {
  id: string;
  /**
   * Your Participant's id in the Trip, the one of the signed-in Account (ADR 0007): as the last
   * pull said, or, for a Trip created here before its first sync, its creator's.
   */
  you: string;
  /**
   * ISO time of the last open on this device, for My Trips' order: the epoch for a Trip that
   * only came with My Trips.
   */
  openedAt: string;
  /**
   * The `ServerTrip`: the Trip as last pulled, with the changes the server has accepted since
   * applied on top; `null` until the first pull, or the first push of a Trip created on this
   * device. The field keeps its older name: renaming a stored field needs a store migration.
   */
  snapshot: ServerTrip | null;
  /**
   * Every rate entry pulled for the Trip, the newest of each (ADR 0003): this device's cached
   * rates, which convert the Trip's Expenses into the Trip currency, offline too.
   */
  rates: Array<RateEntry>;
  /** The currency of the Expense last saved on this device, which a new Expense starts in. */
  lastCurrency: Currency | null;
  notices: Array<Notice>;
  notifications: DeviceNotifications;
  /**
   * The last change of each Expense this device had accepted, by Expense id, with the version
   * it got. An edit started while that change was in the outbox, in any window of the app,
   * goes on that version; one started on an older change has no version to go on.
   */
  acceptedVersions: Record<string, AcceptedVersion>;
};

/** A change of an Expense made on this device, and the version the server gave it. */
export type AcceptedVersion = { changeId: string; version: number };

/**
 * What an Expense change is based on: a version the server gave the Expense (`null` for a
 * new Expense), or an earlier change of the same Expense still in the outbox, whose version
 * it takes once the server accepts that one.
 */
const expenseBaseSchema = z.union([
  z.object({ version: expenseVersionSchema.nullable() }),
  z.object({ after: z.uuid() }),
]);

export type ExpenseBase = z.infer<typeof expenseBaseSchema>;

/**
 * A change as the outbox keeps it: a sync change (`syncChangeSchema`), except that an Expense
 * change's base may still be waiting. A change is parsed with it as it is queued, so the
 * outbox keeps only changes the server can read, as the schema outputs them (names trimmed).
 */
export const queuedChangeSchema = z.discriminatedUnion('kind', [
  tripChangeSchema,
  participantChangeSchema,
  expenseChangeSchema.omit({ baseVersion: true }).extend({ base: expenseBaseSchema }),
]);

export type QueuedChange = z.infer<typeof queuedChangeSchema>;

/** Why the server would not take an Expense change: it waits until someone deals with it. */
export type Held = Exclude<ChangeResult, { status: 'accepted' }>;

/** A change made on this device that the server has not accepted yet. */
export type OutboxEntry = {
  /** Order of the outbox, given by IndexedDB: changes are sent in it. */
  seq: number;
  tripId: string;
  change: QueuedChange;
  /** Set when the server answered a Conflict or a rejection; the change is not sent again. */
  held: Held | null;
};

/**
 * The device store (Dexie on IndexedDB). Version 1 is the first; each link of the migration
 * chain (`migrations`) is a version after it. A link that maps rows adds the tables it names,
 * and its `upgrade()` runs it on every Trip and outbox entry; one that clears empties the tables
 * it names. A device coming back after any number of releases runs every link it missed, in
 * order, and then sends its migrated outbox (ADR 0002).
 */
export class DeviceDb extends Dexie {
  trips!: EntityTable<DeviceTrip, 'id'>;
  outbox!: EntityTable<OutboxEntry, 'seq'>;
  /** The Notices on My Trips, oldest first by their UUIDv7 ids. */
  notices!: EntityTable<DeviceNotice, 'id'>;
  /** The Account whose data the device holds: one row at most. */
  account!: EntityTable<DeviceAccount, 'id'>;

  constructor(name = 'owe-yeah') {
    super(name);
    this.version(1).stores({ trips: 'id', outbox: '++seq, tripId' });
    for (const [index, link] of migrations.entries()) {
      const version = this.version(index + 2);
      if ('clears' in link) {
        version.stores({}).upgrade(async (tx) => {
          for (const table of link.clears) {
            await tx.table(table).clear();
          }
        });
        continue;
      }
      const { trip, entry, tables = {} } = link;
      version.stores(tables).upgrade(async (tx) => {
        await tx
          .table<DeviceTrip, string>('trips')
          .toCollection()
          .modify((kept, ref) => {
            ref.value = trip(kept);
          });
        await tx
          .table<OutboxEntry, number>('outbox')
          .toCollection()
          .modify((kept, ref) => {
            ref.value = entry(kept);
          });
      });
    }
  }
}
