import {
  expenseChangeProblems,
  isRepayment,
  expensesReferencing,
  PUSH_LIMIT,
  tripCurrencyLocked,
} from '@osi/owe-yeah-domain';
import type {
  ChangeResult,
  Currency,
  Expense,
  ExpenseProblem,
  JoinResponse,
  MyTripsResponse,
  Participant,
  PendingInvitation,
  PullResponse,
  PushRequest,
  PushResponse,
  RateEntry,
  RateLookup,
  ReminderRefusal,
  ReminderRequest,
  ReminderStatus,
  Revision,
  ServerTrip,
  SyncChange,
  Trip,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';
import { computed, readonly, ref, shallowReactive, shallowRef } from 'vue';
import { NOTIFICATIONS_OFF, queuedChangeSchema } from './db';
import type {
  AcceptedVersion,
  BrowserSubscription,
  DeviceAccount,
  DeviceDb,
  DeviceNotice,
  DeviceNotifications,
  DeviceTrip,
  ExpenseBase,
  Held,
  Notice,
  OutboxEntry,
  QueuedChange,
} from './db';
import { findExpense, localTrip, withAccepted, withExpense } from './local-trip';
import type { LocalExpense, LocalTrip } from './local-trip';
import { createNotifications } from './notifications';

/** A sync API call that got no answer back, e.g. with no signal. */
export class OfflineError extends Error {
  constructor() {
    super('No answer from the server');
  }
}

/**
 * A sync API call the server refused for want of a live session (a 401): it expired, or the
 * device lost it. Signing in again with the same Account brings it back.
 */
export class SignedOutError extends Error {
  constructor() {
    super('The server refused the session');
  }
}

/**
 * How the device reaches the sync API, as the signed-in Account: the session is the
 * transport's to carry (ADR 0007), so no call takes a credential. Every call rejects when no
 * answer comes back (e.g. no signal), `push` and `pull` with an `OfflineError`; `push` and
 * `pull` reject with a `SignedOutError` when the server refuses the session, and every call
 * with another error for an answer it can't take, such as a 5xx; `push` and `pull` answer
 * `notInTrip` when the Account is in no such Trip.
 */
export type Transport = {
  push(tripId: string, request: PushRequest): Promise<PushResponse | 'notInTrip'>;
  pull(tripId: string, since?: number): Promise<PullResponse | 'notInTrip'>;
  /**
   * The Account's Trips with their Trip versions, and the Invitations to its email. Rejects
   * like `pull`: with an `OfflineError` or a `SignedOutError`.
   */
  myTrips(): Promise<MyTripsResponse>;
  /**
   * Joins the Trip of an Invitation to the Account's email, never through the outbox. Rejects
   * on any answer but joined, e.g. offline, or for an Invitation that no longer works.
   */
  joinInvitation(invitationId: string): Promise<JoinResponse>;
  /** Declines an Invitation to the Account's email; rejects like `joinInvitation`. */
  declineInvitation(invitationId: string): Promise<void>;
  /** The automatic rate of `from` in the Trip currency on a local `date`, ahead of the pull. */
  lookupRate(tripId: string, from: Currency, date: string): Promise<RateLookup>;
  /** An Expense's Revisions, newest first. */
  revisions(tripId: string, expenseId: string): Promise<Array<Revision>>;
  /** Registers, or replaces, the session's push subscription to a Trip. */
  subscribe(tripId: string, subscription: BrowserSubscription): Promise<void>;
  /**
   * Removes the session's push subscription to a Trip; also resolves when the Account is not
   * in the Trip, as then there is nothing to remove.
   */
  unsubscribe(tripId: string): Promise<void>;
  /** Whom a Reminder can reach in the Trip, and the pairs reminded today. */
  reminderStatus(tripId: string): Promise<ReminderStatus>;
  /**
   * Sends a Reminder, never through the outbox, resolving to how the server answered. Rejects
   * on any other answer, such as a proxy's block or rate limit, as it does offline.
   */
  remind(tripId: string, request: ReminderRequest): Promise<Reminded>;
  /**
   * Takes the Account out of the Trip, as its Participant `you` there: it leaves. Rejects on
   * any answer but done, e.g. offline, or for the Trip's Owner.
   */
  leave(tripId: string, you: string): Promise<void>;
  /**
   * The Account the session is, as `/api/me` gives it. Rejects like `pull`: with an
   * `OfflineError` or a `SignedOutError`.
   */
  me(): Promise<DeviceAccount>;
  /** Ends the session, and with it its push subscriptions. Rejects when not done, e.g. offline. */
  signOut(): Promise<void>;
};

/**
 * A different Account signed in over the changes the device holds unsent for the Account whose
 * data it holds (`previous`): sync waits until the person says what to do with them.
 */
export type OtherAccount = { previous: DeviceAccount; next: DeviceAccount; unsent: number };

/**
 * How the session's Account checked out against the one whose data the device holds
 * (`Device.checkAccount`): `signedIn` as that Account, or as another over nothing unsent, whose
 * data the device then cleared; `otherAccount` while asking about another's unsent changes;
 * `signedOut` as the server refused the session; `unreachable` with no answer it could take.
 */
export type AccountCheck =
  | { status: 'signedIn' | 'otherAccount'; account: DeviceAccount }
  | 'signedOut'
  | 'unreachable';

/**
 * How the server answered a Reminder: sent, or refused, as it doesn't suggest that
 * Repayment now, no device of the debtor's can be notified, or the pair was reminded today.
 */
export type Reminded = 'sent' | ReminderRefusal['refused'];

/** A Trip opened on this device, as a screen shows it. */
export type DeviceTripView = {
  /** The Trip's id. */
  id: string;
  /** The Trip with this device's changes on top; `null` before there is anything to show. */
  trip: LocalTrip | null;
  /** How many of this device's changes the server has not accepted yet. */
  unsynced: number;
  /** You in the Trip, under your Participant's current name; `null` before there is a Trip. */
  you: Participant | null;
  /** What sync has to tell about this device's changes, until dismissed. */
  notices: Array<Notice>;
  /** The Trip's push notifications on this device. */
  notifications: DeviceNotifications;
  /** The currency of the Expense last saved on this device, which a new Expense starts in. */
  lastCurrency: Currency | null;
};

/**
 * The Trip as a screen shows it, from what the device keeps of it and its outbox: the one place
 * that turns the Participant the server says is you into "you".
 */
function viewOf(stored: DeviceTrip, entries: ReadonlyArray<OutboxEntry>): DeviceTripView {
  const trip = localTrip(stored.snapshot, entries, stored.rates, stored.you);
  const everyone = [...(trip?.participants ?? []), ...(trip?.removedParticipants ?? [])];
  return {
    id: stored.id,
    trip,
    unsynced: entries.length,
    you: everyone.find(({ id }) => id === stored.you) ?? null,
    notices: stored.notices,
    notifications: stored.notifications,
    lastCurrency: stored.lastCurrency,
  };
}

/**
 * Why a Trip's last sync didn't get through: no answer came back (`offline`), or the server
 * answered with an error (`server`), such as a 5xx or a rate limit.
 */
export type SyncFailure = 'offline' | 'server';

/** A change about to be queued, before the device gives it its id. */
type NewChange = {
  [K in QueuedChange['kind']]: Omit<Extract<QueuedChange, { kind: K }>, 'id'>;
}[QueuedChange['kind']];

/** A Notice about to be kept, before it gets its id. */
type NewNotice = Notice extends infer N ? (N extends Notice ? Omit<N, 'id'> : never) : never;

/** How a push round went (`pushRound`). */
type PushRound = 'accepted' | 'none' | 'notInTrip';

/** An outbox entry holding an Expense change. */
type ExpenseEntry = OutboxEntry & { change: Extract<QueuedChange, { kind: 'expense' }> };

const refusedNothing = (problems: Array<ExpenseProblem>) => problems.length === 0;

/**
 * The base a new change of an Expense goes on. Behind the Expense's last change still in
 * the outbox, if there is one. An edit started on a change accepted meanwhile, in any window
 * of the app, takes the version it got, if `accepted` (the Expense's last) is still that change.
 * Otherwise (a later change of it was accepted, or it was dropped) the edit claims no version:
 * for an Expense the server has, it answers a Conflict rather than let the edit overwrite a
 * version it never saw; one it doesn't have (a new Expense whose change was dropped) is
 * created again.
 */
function resolveBase(
  trip: LocalTrip,
  expenseId: string,
  base: ExpenseBase,
  accepted: AcceptedVersion | undefined,
): ExpenseBase {
  const current = findExpense(trip, expenseId)?.base ?? { version: null };
  if ('after' in current) {
    return current;
  }
  if (!('after' in base)) {
    return base;
  }
  return { version: accepted?.changeId === base.after ? accepted.version : null };
}

/**
 * The device's Trips and sync (ADR 0002): every change is written to the device store first
 * and queued in the outbox, and then syncs its Trip by itself; `sync` pushes the outbox in
 * order and pulls the Trip. Changes of a Trip go through its handle, `trip(tripId)`. Reads go
 * through `read` and `readAll`: what a screen shows, the outbox on top of the pulled Trip.
 * The device reaches the server through `transport`, as the signed-in Account, whose session
 * holds its push subscriptions. Once the server refuses the session (`signedOut`), the device
 * keeps its Trips and outbox and changes keep queueing, but sync waits for the next run of the
 * app, after signing in again. My Trips follows the Account (`refreshTrips`): the device asks
 * the server for the Account's Trips, brings those new to it and pulls those that changed. A
 * Trip the server says the Account is no longer in leaves the device with its queued changes,
 * and a Notice on My Trips says so (`readNotices`); one the Account leaves on this device
 * (`TripHandle.leave`) leaves it with none, as leaving is the only way to drop a Trip. The
 * device holds one Account's data at a time (`readAccount`): sync first checks the session's
 * Account against it (`checkAccount`), and signing out (`signOut`) forgets it all.
 */
export function createDevice(db: DeviceDb, transport: Transport) {
  // The sync running for each Trip, and whether a change was made meanwhile.
  const running = new Map<string, Promise<void>>();
  const again = new Set<string>();
  // Why each Trip's last sync failed, until one gets through; reactive, for the Trip header.
  const failures = shallowReactive(new Map<string, SyncFailure>());
  const signedOut = ref(false);
  // The Trips being left on this device, which sync no more: the server's 404 after leaving
  // is no news to tell on My Trips.
  const leaving = new Set<string>();
  const notifications = createNotifications(db, transport);
  // The Invitations to the Account's email, as the server last listed them in this run of the
  // app: never kept on the device, as each one is joined or declined online only. Those
  // answered in this run stay out, also of a list the server gave before the answer.
  const invitations = shallowRef<ReadonlyArray<PendingInvitation>>([]);
  const answeredInvitations = new Set<string>();
  // The refresh of My Trips running, which a second ask joins.
  let refreshing: Promise<void> | null = null;
  // The check of the session's Account, once per run of the app, which every sync waits for:
  // the session's Account, and whether sync may go on as it (`confirmAccount`).
  let accountCheck: Promise<{ account: DeviceAccount; confirmed: boolean }> | null = null;
  const otherAccount = shallowRef<OtherAccount | null>(null);
  // Everything the device holds of one Account, which a different Account or signing out clears.
  const accountTables = [db.account, db.trips, db.outbox, db.notices];
  // Whether the device is signing out, or signed out in this run of the app: nothing syncs.
  let signingOut = false;

  async function entriesOf(tripId: string): Promise<Array<OutboxEntry>> {
    return db.outbox.where('tripId').equals(tripId).sortBy('seq');
  }

  /** One Expense's changes in the outbox, in order. Only the first can be held. */
  async function expenseEntries(tripId: string, expenseId: string): Promise<Array<ExpenseEntry>> {
    return (await entriesOf(tripId)).filter(
      (entry): entry is ExpenseEntry =>
        entry.change.kind === 'expense' && entry.change.expense.id === expenseId,
    );
  }

  /** One Trip on this device, as a screen shows it; `undefined` when it isn't here. */
  async function read(tripId: string): Promise<DeviceTripView | undefined> {
    return db.transaction('r', db.trips, db.outbox, async () => {
      const stored = await db.trips.get(tripId);
      return stored && viewOf(stored, await entriesOf(tripId));
    });
  }

  /**
   * Every Trip on this device, as a screen shows it, most recently opened first; those never
   * opened here, which came with My Trips, last, the newest first.
   */
  async function readAll(): Promise<Array<DeviceTripView>> {
    return db.transaction('r', db.trips, db.outbox, async () => {
      // UUIDv7 ids sort by when the Trip was created.
      const trips = (await db.trips.toArray()).toSorted(
        (a, b) => b.openedAt.localeCompare(a.openedAt) || b.id.localeCompare(a.id),
      );
      return Promise.all(trips.map(async (stored) => viewOf(stored, await entriesOf(stored.id))));
    });
  }

  /**
   * Checks the session's Account against the one whose data the device holds, once per run of
   * the app; every sync waits for it, and a second ask joins the first. Sync goes on as the
   * same Account, whose copy is refreshed; as the first one on the device; or as another Account
   * over nothing unsent, whose Trips, Notices and copy the device first clears without asking.
   * Over another Account's unsent changes, sync waits and the device asks what to do with them
   * (`otherAccount`). Rejects like `transport.me`, refused session included (`signedOut`), and
   * asks again the next time.
   */
  function confirmAccount(): Promise<{ account: DeviceAccount; confirmed: boolean }> {
    accountCheck ??= checkAccountOnce().catch((error: unknown) => {
      accountCheck = null;
      if (error instanceof SignedOutError) {
        signedOut.value = true;
      }
      throw error;
    });
    return accountCheck;
  }

  async function checkAccountOnce(): Promise<{ account: DeviceAccount; confirmed: boolean }> {
    const account = await transport.me();
    const confirmed = await db.transaction('rw', accountTables, async () => {
      const previous = await db.account.toCollection().first();
      const unsent = await db.outbox.count();
      if (previous && previous.id !== account.id && unsent > 0) {
        otherAccount.value = { previous, next: account, unsent };
        return false;
      }
      await keepAccount(account);
      return true;
    });
    return { account, confirmed };
  }

  /**
   * Makes `account` the one whose data the device holds: its copy refreshed, or, for another
   * Account, everything the device held of the one before forgotten.
   */
  async function keepAccount(account: DeviceAccount): Promise<void> {
    await db.transaction('rw', accountTables, async () => {
      const previous = await db.account.toCollection().first();
      if (previous && previous.id !== account.id) {
        await forgetAccount();
      }
      await db.account.clear();
      await db.account.add(account);
    });
  }

  /** Forgets the Account's data on the device: its Trips, outbox, Notices and its copy. */
  async function forgetAccount(): Promise<void> {
    await db.transaction('rw', accountTables, async () => {
      await Promise.all([db.trips.clear(), db.outbox.clear(), db.notices.clear()]);
      await db.account.clear();
    });
    failures.clear();
  }

  /**
   * Checks the session's Account against the one whose data the device holds, as sync does
   * before it runs first (`confirmAccount`), and joins that check: for the app as it opens.
   */
  async function checkAccount(): Promise<AccountCheck> {
    try {
      const { account, confirmed } = await confirmAccount();
      return { status: confirmed ? 'signedIn' : 'otherAccount', account };
    } catch (error) {
      return error instanceof SignedOutError ? 'signedOut' : 'unreachable';
    }
  }

  /** Delete and continue: forgets the Account before, unsent changes included, and syncs on. */
  async function continueAsOtherAccount(): Promise<void> {
    const asked = otherAccount.value;
    if (!asked) {
      return;
    }
    await keepAccount(asked.next);
    accountCheck = Promise.resolve({ account: asked.next, confirmed: true });
    otherAccount.value = null;
    void refreshTrips();
  }

  /**
   * Cancel: signs the Account signed in now out again, keeping everything for the Account before,
   * waiting as for an expired session (`signedOut`). Should the server not end the session, e.g.
   * offline, the device asks again the next time the app opens.
   */
  async function keepPreviousAccount(): Promise<void> {
    if (!otherAccount.value) {
      return;
    }
    otherAccount.value = null;
    signedOut.value = true;
    await transport.signOut().catch(() => {});
  }

  /**
   * Whether the device may let go of what it holds once the Trips `tripIds` synced, for Leave
   * Trip and Sign out: among the outbox entries `entries` reads, nothing but held changes may
   * wait. Resolves to `held` while some do and aren't to be discarded. Throws when the session
   * is signed out or another Account's, when one of the Trips didn't sync (an `OfflineError`
   * offline), and while changes still wait to be sent. Checked again once no sync runs.
   */
  async function readyToLetGo(
    tripIds: Iterable<string>,
    entries: () => Promise<Array<OutboxEntry>>,
    discardHeld: boolean,
  ): Promise<'ready' | 'held'> {
    if (signedOut.value || otherAccount.value) {
      throw new SignedOutError();
    }
    for (const tripId of tripIds) {
      const failure = failures.get(tripId);
      if (failure === 'offline') {
        throw new OfflineError();
      }
      if (failure) {
        throw new Error(`Trip ${tripId} didn't sync`);
      }
    }
    const waiting = await entries();
    const held = heldEntries(waiting).length;
    if (waiting.length > held) {
      throw new Error('Changes still wait to be sent');
    }
    return held > 0 && !discardHeld ? 'held' : 'ready';
  }

  async function signOut(discardHeld: boolean): Promise<'signedOut' | 'held'> {
    const withChanges = new Set((await db.outbox.toArray()).map(({ tripId }) => tripId));
    await Promise.all([...withChanges].map((tripId) => sync(tripId)));
    const ready = () =>
      readyToLetGo(withChanges, () => db.outbox.orderBy('seq').toArray(), discardHeld);
    if ((await ready()) === 'held') {
      return 'held';
    }

    signingOut = true;
    try {
      // Syncs started meanwhile, so none brings a Trip back once the device forgot it.
      await Promise.all([...running.values(), refreshing]);
      if ((await ready()) === 'held') {
        signingOut = false;
        return 'held';
      }
      await transport.signOut();
    } catch (error) {
      signingOut = false;
      throw error;
    }
    await forgetAccount();
    invitations.value = [];
    return 'signedOut';
  }

  /**
   * Deletes a Trip the signed-in Account is no longer in, with every change it had queued, and
   * keeps a Notice on My Trips naming it as this device showed it and how many changes were
   * lost. Nothing happens when the Trip is gone already.
   */
  async function deleteTripNoLongerIn(tripId: string): Promise<void> {
    await db.transaction('rw', db.trips, db.outbox, db.notices, async () => {
      const stored = await db.trips.get(tripId);
      if (!stored) {
        return;
      }
      const entries = await entriesOf(tripId);
      const tripName = viewOf(stored, entries).trip?.name ?? '';
      await db.outbox.bulkDelete(entries.map(({ seq }) => seq));
      await db.trips.delete(tripId);
      await db.notices.add({
        id: uuidv7(),
        kind: 'noLongerInTrip',
        tripName,
        unsaved: entries.length,
      });
    });
    failures.delete(tripId);
  }

  /**
   * Brings My Trips in line with the server, or joins the refresh running already: asks for the
   * Account's Trips and the Invitations to its email, brings each Trip new to this device and
   * syncs each one whose Trip version moved, so a Trip joined on another device works offline
   * here from then on. A Trip this device holds that the list leaves out syncs too: one the
   * Account is no longer in leaves the device on the server's own answer, and one created here
   * that hasn't reached the server yet is sent. Every other Trip only gives the server its push
   * subscription, if this run of the app hasn't yet. Never rejects: offline, the device keeps
   * what it has; a refused session makes it `signedOut`.
   */
  function refreshTrips(): Promise<void> {
    refreshing ??= refreshOnce().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function refreshOnce(): Promise<void> {
    if (signedOut.value || signingOut) {
      return;
    }
    const { confirmed } = await confirmAccount().catch(() => ({ confirmed: false }));
    if (!confirmed) {
      return;
    }
    const listed = await transport.myTrips().catch((error: unknown) => {
      if (error instanceof SignedOutError) {
        signedOut.value = true;
      }
      return null;
    });
    if (!listed) {
      return;
    }
    invitations.value = listed.invitations.filter(({ id }) => !answeredInvitations.has(id));
    const versions = new Map(listed.trips.map(({ id, version }) => [id, version]));
    const held = await db.trips.toArray();
    const onDevice = new Set(held.map(({ id }) => id));
    const unchanged = ({ id, snapshot }: DeviceTrip) =>
      versions.has(id) && versions.get(id) === snapshot?.version;
    await Promise.all([
      ...held.map((stored) =>
        unchanged(stored) ? notifications.reconcile(stored.id).catch(() => {}) : sync(stored.id),
      ),
      ...listed.trips
        .filter(({ id }) => !onDevice.has(id))
        .map(({ id }) => fetchTrip(id, { opened: false })),
    ]);
  }

  /**
   * Joins the Trip of the Invitation to the Account's email `invitationId`, from My Trips,
   * online only: resolves to the Trip's id, which then comes to the device as any Trip that
   * isn't on it yet. Rejects when the server didn't join it, e.g. offline, or for an Invitation
   * that no longer works; My Trips is refreshed then, so a dead one leaves it.
   */
  async function joinInvitation(invitationId: string): Promise<string> {
    const { tripId } = await answered(invitationId, transport.joinInvitation(invitationId));
    await fetchTrip(tripId);
    return tripId;
  }

  /**
   * Declines the Invitation to the Account's email `invitationId`, from My Trips, online only:
   * it leaves My Trips, and its link stays, showing the Trip read-only. Rejects like
   * `joinInvitation`.
   */
  async function declineInvitation(invitationId: string): Promise<void> {
    await answered(invitationId, transport.declineInvitation(invitationId));
  }

  /**
   * `answer`, once the server answered about the Invitation `invitationId`, which then leaves
   * My Trips; on a failure, My Trips is refreshed instead, and it rejects.
   */
  async function answered<T>(invitationId: string, answer: Promise<T>): Promise<T> {
    try {
      const result = await answer;
      answeredInvitations.add(invitationId);
      invitations.value = invitations.value.filter(({ id }) => id !== invitationId);
      return result;
    } catch (error) {
      void refreshTrips();
      throw error;
    }
  }

  /**
   * Leaves a Trip (`TripHandle.leave`): sends its outbox first; then, unless changes are held
   * and not to be discarded, the server takes the Account out of the Trip, and only then does
   * the Trip leave this device, held changes included, with no Notice, as you know why.
   */
  async function leave(tripId: string, discardHeld: boolean): Promise<'left' | 'held'> {
    await sync(tripId);
    const ready = () => readyToLetGo([tripId], () => entriesOf(tripId), discardHeld);
    if ((await ready()) === 'held') {
      return 'held';
    }

    leaving.add(tripId);
    try {
      // A sync that started meanwhile, so none pulls the Trip once it is left.
      await running.get(tripId);
      if ((await ready()) === 'held') {
        return 'held';
      }
      const device = await db.trips.get(tripId);
      // Gone meanwhile, as the Account is no longer in it: a Notice on My Trips says so.
      if (!device) {
        return 'left';
      }
      await transport.leave(tripId, device.you);
      await db.transaction('rw', db.trips, db.outbox, async () => {
        await db.outbox.where('tripId').equals(tripId).delete();
        await db.trips.delete(tripId);
      });
    } finally {
      leaving.delete(tripId);
    }
    failures.delete(tripId);
    return 'left';
  }

  /**
   * Queues a change in the outbox with a new id, as `queuedChangeSchema` outputs it. Throws for
   * a change the server couldn't read: the forms guard its shape, so that is a bug.
   */
  async function enqueue(tripId: string, change: NewChange): Promise<void> {
    const queued = queuedChangeSchema.parse({ ...change, id: uuidv7() });
    await db.outbox.add({ tripId, change: queued, held: null });
  }

  /**
   * Starts a sync of a Trip after a change of it the server must hear about was written, without
   * waiting for it (ADR 0002); a sync of the Trip running already goes once more after it, as it
   * may have read the outbox before the change. The one place a change starts a sync.
   */
  function changed(tripId: string): void {
    if (running.has(tripId)) {
      again.add(tripId);
    } else {
      void start(tripId);
    }
  }

  /**
   * Creates a Trip on this device, maybe offline, with `creator`, from "Your name", as you, and
   * `others` as its other Participants. The change that creates it names the creator, so the
   * server makes the signed-in Account its Owner (ADR 0007). It syncs by itself.
   */
  async function createTrip(
    trip: Omit<TripWithParticipants, 'participants'>,
    creator: Participant,
    others: ReadonlyArray<Participant>,
  ): Promise<void> {
    const { id, name, currency } = trip;
    await db.transaction('rw', db.trips, db.outbox, async () => {
      await db.trips.add({
        id,
        you: creator.id,
        openedAt: new Date().toISOString(),
        snapshot: null,
        rates: [],
        lastCurrency: null,
        notices: [],
        notifications: NOTIFICATIONS_OFF,
        acceptedVersions: {},
      });
      await enqueue(id, { kind: 'trip', trip: { name, currency }, creator });
      for (const participant of others) {
        await enqueue(id, { kind: 'participant', participant, removed: false });
      }
    });
    changed(id);
  }

  /**
   * Brings a Trip this device doesn't have yet from the server, e.g. one whose address was
   * opened: pulls it and keeps it on the device, as opened now, unless `opened` is `false`, for
   * one that only came with My Trips. Answers `notInTrip` when the signed-in Account is in no
   * such Trip, and `unreachable` when the server can't be asked (e.g. no signal) or refuses the
   * session, which makes the device `signedOut`.
   */
  async function fetchTrip(
    tripId: string,
    { opened = true } = {},
  ): Promise<'fetched' | 'notInTrip' | 'unreachable'> {
    if (signingOut) {
      return 'unreachable';
    }
    const { confirmed } = await confirmAccount().catch(() => ({ confirmed: false }));
    if (!confirmed) {
      return 'unreachable';
    }
    const pulled = await transport.pull(tripId).catch((error: unknown) => {
      if (error instanceof SignedOutError) {
        signedOut.value = true;
      }
      return null;
    });
    if (pulled === null) {
      return 'unreachable';
    }
    if (pulled === 'notInTrip' || !pulled.trip) {
      return 'notInTrip';
    }
    const { trip: serverTrip, rates, you } = pulled;
    await db.transaction('rw', db.trips, async () => {
      // A sign-out meanwhile forgot the Account, so its Trip doesn't come back.
      if (signingOut || (await db.trips.get(tripId))) {
        return;
      }
      await db.trips.add({
        id: tripId,
        you,
        openedAt: (opened ? new Date() : new Date(0)).toISOString(),
        snapshot: serverTrip,
        rates,
        lastCurrency: null,
        notices: [],
        notifications: NOTIFICATIONS_OFF,
        acceptedVersions: {},
      });
    });
    return 'fetched';
  }

  /**
   * Takes the browser's push subscription as it is now, e.g. renewed by the browser, for every
   * Trip with notifications on; each of those syncs by itself.
   */
  async function renewSubscription(subscription: BrowserSubscription): Promise<void> {
    for (const tripId of await notifications.renew(subscription)) {
      changed(tripId);
    }
  }

  /**
   * Keeps Notices for the Trip until they are dismissed. A Notice the Trip keeps already is
   * not kept twice, e.g. a new Trip currency refused for two queued changes that carried it.
   */
  async function notify(tripId: string, ...notices: Array<NewNotice>): Promise<void> {
    if (notices.length === 0) {
      return;
    }
    const device = await db.trips.get(tripId);
    if (!device) {
      return;
    }
    const kept = [...device.notices];
    const said = new Set(kept.map(({ id: _, ...notice }) => JSON.stringify(notice)));
    for (const notice of notices) {
      const key = JSON.stringify(notice);
      if (said.has(key)) {
        continue;
      }
      said.add(key);
      kept.push({ ...notice, id: uuidv7() });
    }
    await db.trips.update(tripId, { notices: kept });
  }

  /**
   * Queues an Expense's full new state, on the base the Expense had as the user read it
   * (`asRead`, `null` for a new one), unless it breaks a Trip rule. See the handle's
   * `saveExpense`.
   */
  async function queueExpense(
    tripId: string,
    expense: Expense,
    asRead: LocalExpense | null,
    deleted: boolean,
  ): Promise<Array<ExpenseProblem>> {
    return db.transaction('rw', db.trips, db.outbox, async () => {
      const local = await readLocal(tripId);
      const problems = expenseChangeProblems({ expense }, local);
      if (problems.length > 0) {
        return problems;
      }

      const entries = await expenseEntries(tripId, expense.id);
      const rejected = entries[0]?.held?.status === 'rejected' ? entries[0] : null;
      if (rejected) {
        await db.outbox.bulkDelete(entries.map(({ seq }) => seq));
      }
      const accepted = (await db.trips.get(tripId))?.acceptedVersions[expense.id];
      await enqueue(tripId, {
        kind: 'expense',
        base: rejected
          ? rejected.change.base
          : resolveBase(local, expense.id, asRead?.base ?? { version: null }, accepted),
        expense,
        deleted,
      });
      return [];
    });
  }

  /** The Trip as this device keeps it, for a call to the server; rejects if it is not here. */
  async function tripOnDevice(tripId: string): Promise<DeviceTrip> {
    const device = await db.trips.get(tripId);
    if (!device) {
      throw new Error(`Trip ${tripId} is not on this device`);
    }
    return device;
  }

  /**
   * One Trip on this device, its id bound: what the open Trip offers its pages. Every change
   * the server must hear about syncs the Trip by itself once it is written, and resolves
   * without waiting for that sync.
   */
  function trip(tripId: string) {
    // `change`, after which the Trip syncs, unless its result says nothing was written.
    const syncing =
      <A extends Array<unknown>, R>(
        change: (...args: A) => Promise<R>,
        written: (result: R) => boolean = () => true,
      ) =>
      async (...args: A): Promise<R> => {
        const result = await change(...args);
        if (written(result)) {
          changed(tripId);
        }
        return result;
      };

    return {
      /** Records that the Trip was opened now, for My Trips' order, and syncs it. */
      async open(): Promise<void> {
        await db.trips.update(tripId, { openedAt: new Date().toISOString() });
        void sync(tripId);
      },

      /**
       * Turns push notifications on for the Trip with the browser's subscription. The server
       * gets it for you on the next sync.
       */
      turnOnNotifications: syncing((subscription: BrowserSubscription) =>
        notifications.set(tripId, { subscription }),
      ),

      /** Turns push notifications off for the Trip. */
      turnOffNotifications: syncing(() => notifications.set(tripId, { subscription: null })),

      /** Adds or renames a Participant. */
      addParticipant: syncing((participant: Participant) =>
        enqueue(tripId, { kind: 'participant', participant, removed: false }),
      ),

      /**
       * Removes a Participant softly, unless an Expense (deleted ones aside) references them.
       * Resolves to how many do: 0 when they were removed.
       */
      removeParticipant: syncing(
        (participant: Participant) =>
          db.transaction('rw', db.trips, db.outbox, async () => {
            const local = await readLocal(tripId);
            const referencing = expensesReferencing(local.expenses, participant.id);
            if (referencing === 0) {
              await enqueue(tripId, { kind: 'participant', participant, removed: true });
            }
            return referencing;
          }),
        (referencing) => referencing === 0,
      ),

      /**
       * Saves the Trip's name and Trip currency, last write wins. A new Trip currency rewrites
       * no Expense: each is converted at the rate for the new pair (ADR 0003). Once the Trip
       * has a Repayment, a new Trip currency is refused (`tripCurrencyLocked`) and nothing is
       * saved. Resolves to whether the details were saved.
       */
      saveTripDetails: syncing(
        (details: Omit<Trip, 'id'>) =>
          db.transaction('rw', db.trips, db.outbox, async () => {
            const local = await readLocal(tripId);
            const locked = tripCurrencyLocked(local.expenses);
            if (details.currency !== local.currency && locked) {
              return false;
            }
            await enqueue(tripId, { kind: 'trip', trip: details });
            return true;
          }),
        (saved) => saved,
      ),

      /** Dismisses one of the Trip's Notices. */
      async dismissNotice(noticeId: string): Promise<void> {
        await db.transaction('rw', db.trips, async () => {
          const device = await db.trips.get(tripId);
          if (!device) {
            return;
          }
          const notices = device.notices.filter(({ id }) => id !== noticeId);
          await db.trips.update(tripId, { notices });
        });
      },

      /**
       * Saves an Expense's full new state, based on the Expense as the user read it before
       * editing (`asRead`, `null` for a new one): a version someone else made meanwhile ends in
       * a Conflict, even once pulled. Resolves to the Trip rules it breaks, in which case
       * nothing is saved. An Expense in Conflict keeps the edit on this device's version; one
       * with a rejected change takes the edit as its fix, sent in place of the rejected
       * changes. Saving a deleted Expense, or an older Revision, restores it. A new Expense on
       * this device starts in the currency of the one saved last (`lastCurrency`), Repayments
       * aside.
       */
      saveExpense: syncing(
        async (expense: Expense, asRead: LocalExpense | null): Promise<Array<ExpenseProblem>> => {
          const problems = await queueExpense(tripId, expense, asRead, false);
          if (problems.length === 0 && !isRepayment(expense)) {
            await db.trips.update(tripId, { lastCurrency: expense.currency });
          }
          return problems;
        },
        refusedNothing,
      ),

      /**
       * Deletes an Expense softly: it moves to Recently deleted, keeping its state, and saving
       * it again restores it. Otherwise like `saveExpense`.
       */
      deleteExpense: syncing(
        (expense: Expense, asRead: LocalExpense | null) =>
          queueExpense(tripId, expense, asRead, true),
        refusedNothing,
      ),

      /**
       * Resolves an Expense's Conflict with this device's version: its changes go again on top
       * of the version the Conflict showed.
       */
      keepMine: syncing(async (expenseId: string): Promise<void> => {
        await db.transaction('rw', db.outbox, async () => {
          const [first] = await expenseEntries(tripId, expenseId);
          if (first?.held?.status !== 'conflict') {
            return;
          }
          const base = { version: first.held.current.version };
          await db.outbox.update(first.seq, { change: { ...first.change, base }, held: null });
        });
      }),

      /**
       * Drops every change of an Expense this device has not synced: "keep theirs" for a
       * Conflict, whose version shows at once, or "discard" for a rejected change.
       */
      async discardChanges(expenseId: string): Promise<void> {
        await db.transaction('rw', db.trips, db.outbox, async () => {
          const entries = await expenseEntries(tripId, expenseId);
          await db.outbox.bulkDelete(entries.map(({ seq }) => seq));
          const held = entries[0]?.held;
          const device = await db.trips.get(tripId);
          if (held?.status !== 'conflict' || !device?.snapshot) {
            return;
          }
          const shown = device.snapshot.expenses.find(({ id }) => id === expenseId);
          // A pull may have brought a newer version already.
          if (shown && shown.version >= held.current.version) {
            return;
          }
          await db.trips.update(tripId, { snapshot: withExpense(device.snapshot, held.current) });
        });
      },

      /** An Expense's Revisions from the server, newest first. Rejects without a connection. */
      revisions: async (expenseId: string): Promise<Array<Revision>> => {
        await tripOnDevice(tripId);
        return transport.revisions(tripId, expenseId);
      },

      /**
       * The automatic rate of `from` in the Trip currency on a local `date`, from the server's
       * rate table ahead of the pull, for the Expense form (ADR 0003). A found entry is kept
       * with the Trip's rates, so an Expense saved with it converts before the next pull.
       * Rejects offline, and before the Trip reached the server.
       */
      lookupRate: async (from: Currency, date: string): Promise<RateLookup> => {
        await tripOnDevice(tripId);
        const lookup = await transport.lookupRate(tripId, from, date);
        if (lookup.status !== 'found') {
          return lookup;
        }
        await db.transaction('rw', db.trips, async () => {
          const current = await db.trips.get(tripId);
          if (!current) {
            return;
          }
          await db.trips.update(tripId, { rates: cachedRates(current.rates, [lookup.entry]) });
        });
        return lookup;
      },

      /** Whom a Reminder can reach in the Trip, and who was reminded today. Rejects offline. */
      reminderStatus: async (): Promise<ReminderStatus> => {
        await tripOnDevice(tripId);
        return transport.reminderStatus(tripId);
      },

      /**
       * Reminds `to` of the Suggested Repayment they owe you (#42): a call of its own, never
       * queued. Rejects offline, as the creditor then shares a message instead.
       */
      remind: async (to: string): Promise<Reminded> => {
        await tripOnDevice(tripId);
        return transport.remind(tripId, { to });
      },

      /**
       * Why the Trip's last sync failed on this device, kept in memory only: `null` until one
       * fails, and again once one gets through. A refused session is the device's `signedOut`.
       */
      lastFailure: computed(() => failures.get(tripId) ?? null),

      /**
       * Leaves the Trip, online only: sends its outbox first; then the server takes the Account
       * out of the Trip, keeping its Participant without an Account, and the Trip leaves this
       * device with every change of it, and no Notice. Changes held (an Expense in Conflict, or
       * with a rejected change) never send by themselves: while there are any, it resolves to
       * `held` and stays, unless `discardHeld`, which drops them once the server took the
       * Account out. Rejects when the outbox didn't get through or the server refused, e.g.
       * offline or for the Owner; the Trip stays, held changes and all.
       */
      leave: ({ discardHeld = false } = {}): Promise<'left' | 'held'> => leave(tripId, discardHeld),

      /** Syncs the Trip now, e.g. on pull-to-refresh, as `sync` does. */
      sync: (): Promise<void> => sync(tripId),

      /**
       * Syncs the Trip after the server changed it online, e.g. made someone an Admin: unlike
       * `sync`, a sync running already goes once more after it, so the pull is from after the
       * change.
       */
      resync: (): Promise<void> => {
        changed(tripId);
        return sync(tripId);
      },
    };
  }

  /**
   * Pushes the Trip's outbox and pulls the Trip, or joins the sync of it running already. A
   * change needs no call: it syncs by itself. Never rejects: whatever doesn't get through
   * waits for the next sync. Does nothing once the device is `signedOut`.
   */
  function sync(tripId: string): Promise<void> {
    return running.get(tripId) ?? start(tripId);
  }

  /** Starts a sync of the Trip, run once more for every change made meanwhile (`changed`). */
  function start(tripId: string): Promise<void> {
    const run = (async () => {
      do {
        again.delete(tripId);
        await syncOnce(tripId).then(
          () => failures.delete(tripId),
          (error: unknown) => {
            if (error instanceof SignedOutError) {
              signedOut.value = true;
            } else {
              failures.set(tripId, error instanceof OfflineError ? 'offline' : 'server');
            }
          },
        );
      } while (again.has(tripId));
      // Right after the last check, so a change made from now on starts a sync of its own.
      running.delete(tripId);
    })();
    running.set(tripId, run);
    return run;
  }

  /** The Trip as this device shows it, for a change made on it. */
  async function readLocal(tripId: string): Promise<LocalTrip> {
    const local = (await read(tripId))?.trip;
    if (!local) {
      throw new Error(`Trip ${tripId} is not on this device`);
    }
    return local;
  }

  async function syncOnce(tripId: string): Promise<void> {
    if (signedOut.value || signingOut || leaving.has(tripId)) {
      return;
    }
    if (!(await confirmAccount()).confirmed) {
      return;
    }
    const device = await db.trips.get(tripId);
    if (!device) {
      return;
    }
    // An accepted change can free the next change of its Expense, so push until none is.
    let pushed: PushRound;
    do {
      pushed = await pushRound(device);
    } while (pushed === 'accepted');
    const pulled =
      pushed === 'notInTrip' ? pushed : await transport.pull(tripId, device.snapshot?.version);
    if (pulled === 'notInTrip') {
      return deleteTripNoLongerIn(tripId);
    }
    const { trip: serverTrip, you } = pulled;
    const rates = cachedRates(device.rates, pulled.rates);
    await db.trips.update(
      tripId,
      serverTrip ? { snapshot: serverTrip, rates, you } : { rates, you },
    );
    // Last: a Trip created offline exists on the server only after its push. Its failure is no
    // failure of the Trip's sync: a push service the server refuses would never clear it.
    await notifications.reconcile(tripId).catch(() => {});
  }

  /**
   * Sends every change that can go now: not held, and for an Expense, on a known base. One
   * Expense's changes go one per push, each on the version the last one got. A Conflict goes
   * again once a pull brought a newer version than it showed, so the answer shows that one.
   * Resolves to whether anything was accepted, nothing was, or the server says the Account
   * is no longer in the Trip.
   */
  async function pushRound({ id: tripId }: DeviceTrip): Promise<PushRound> {
    // Read again: a push round before this one may have taken its changes in.
    const serverTrip = (await db.trips.get(tripId))?.snapshot;
    const pulled = new Map(serverTrip?.expenses.map(({ id, version }) => [id, version]));
    const outdated = (held: Held) =>
      held.status === 'conflict' && (pulled.get(held.current.id) ?? 0) > held.current.version;
    const ready = (await entriesOf(tripId))
      .filter(
        ({ change, held }) =>
          (!held || outdated(held)) && (change.kind !== 'expense' || 'version' in change.base),
      )
      .slice(0, PUSH_LIMIT);
    if (ready.length === 0) {
      return 'none';
    }

    const pushed = await transport.push(tripId, {
      changes: ready.map(({ change }) => toSyncChange(change)),
    });
    if (pushed === 'notInTrip') {
      return pushed;
    }

    let accepted = false;
    // The Trip details each Trip change changed: the pulled ones, then each change's in turn.
    let details = serverTrip && { name: serverTrip.name, currency: serverTrip.currency };
    await db.transaction('rw', db.trips, db.outbox, async () => {
      for (const result of pushed.results) {
        const entry = ready.find(({ change }) => change.id === result.changeId);
        if (!entry) {
          continue;
        }
        await notify(tripId, ...noticesFor(entry.change, result, serverTrip ?? null, details));
        if (entry.change.kind === 'trip') {
          details = entry.change.trip;
        }
        if (result.status === 'accepted') {
          accepted = true;
          await accept(entry, result.version);
        } else if (entry.change.kind === 'expense') {
          await db.outbox.update(entry.seq, { held: result });
        } else {
          // Refused Trip details and Participants are dropped: the pull shows what stands.
          await db.outbox.delete(entry.seq);
        }
      }
    });
    return accepted ? 'accepted' : 'none';
  }

  /**
   * Takes an accepted change out of the outbox into the `ServerTrip`. The Expense's next change
   * now has a base: the version this one got, which is also kept as the Expense's last
   * accepted version for an edit started before (`resolveBase`).
   */
  async function accept(entry: OutboxEntry, version: number | null): Promise<void> {
    const { tripId, change } = entry;
    await db.outbox.delete(entry.seq);
    const device = await db.trips.get(tripId);
    if (!device) {
      return;
    }
    const expenseVersion =
      change.kind === 'expense' && version !== null
        ? { [change.expense.id]: { changeId: change.id, version } }
        : {};
    await db.trips.update(tripId, {
      snapshot: withAccepted(device.snapshot, tripId, change, version),
      acceptedVersions: { ...device.acceptedVersions, ...expenseVersion },
    });
    if (change.kind !== 'expense' || version === null) {
      return;
    }

    const next = (await entriesOf(tripId)).find(
      (other) =>
        other.change.kind === 'expense' &&
        'after' in other.change.base &&
        other.change.base.after === change.id,
    );
    if (next?.change.kind === 'expense') {
      await db.outbox.update(next.seq, { change: { ...next.change, base: { version } } });
    }
  }

  return {
    /**
     * Whether the server refused the device's session, expired or lost, in this run of the app:
     * sync waits, while the Trips, the outbox and editing stay as they are.
     */
    signedOut: readonly(signedOut),
    read,
    readAll,
    /** How many changes on this device, in every Trip, the server has not accepted yet. */
    unsynced: (): Promise<number> => db.outbox.count(),
    /** The Notices on My Trips, which belong to the device rather than to a Trip, oldest first. */
    readNotices: (): Promise<Array<DeviceNotice>> => db.notices.toArray(),
    /** Dismisses one of the Notices on My Trips. */
    async dismissNotice(noticeId: string): Promise<void> {
      await db.notices.delete(noticeId);
    },
    /** The Account whose data the device holds, as last confirmed; `null` with none. */
    readAccount: async (): Promise<DeviceAccount | null> =>
      (await db.account.toCollection().first()) ?? null,
    checkAccount,
    /** The question sync waits on, while one is asked: see `OtherAccount`. */
    otherAccount: computed(() => otherAccount.value),
    continueAsOtherAccount,
    keepPreviousAccount,
    /**
     * Signs the Account out of the device, online only: sends every Trip's outbox first; then
     * the server ends the session, and with it the device's push subscriptions, and only then
     * does the device forget the Account: its Trips, outbox, Notices and its copy of the
     * Account. Nothing syncs after that in this run of the app; signing in again starts a new
     * one. Changes held (an Expense in Conflict, or with a rejected change) never send by
     * themselves: while there are any, it resolves to `held` and keeps everything, unless
     * `discardHeld`, which drops them once the server ended the session. Rejects when the
     * outbox didn't get through or the server refused, e.g. offline or with an expired
     * session; the device then keeps everything.
     */
    signOut: ({ discardHeld = false } = {}): Promise<'signedOut' | 'held'> => signOut(discardHeld),
    createTrip,
    fetchTrip,
    renewSubscription,
    trip,
    sync,
    refreshTrips,
    /**
     * The Invitations to the Account's email, as My Trips shows them with Join and Decline: as
     * the server last listed them in this run of the app (`refreshTrips`), none before.
     */
    invitations: computed(() => invitations.value),
    joinInvitation,
    declineInvitation,
  };
}

export type Device = ReturnType<typeof createDevice>;

/** One Trip on this device, its id bound (`device.trip(tripId)`). */
export type TripHandle = ReturnType<Device['trip']>;

const key = ({ date, from, to }: RateEntry) => `${date} ${from} ${to}`;

/**
 * The device's cached rate entries with those a pull or a lookup brought: each of those
 * replaces the one for its date and pair, and the rest stay, so a pair the Trip no longer needs
 * keeps its latest cached rate for a Provisional rate later, e.g. offline.
 */
function cachedRates(
  cached: ReadonlyArray<RateEntry>,
  pulled: ReadonlyArray<RateEntry>,
): Array<RateEntry> {
  const brought = new Set(pulled.map(key));
  return [...cached.filter((entry) => !brought.has(key(entry))), ...pulled];
}

/**
 * The outbox entries that wait on a held change: every change of an Expense whose first change
 * is held (only the first can be), which doesn't send until someone deals with it.
 */
function heldEntries(entries: ReadonlyArray<OutboxEntry>): Array<OutboxEntry> {
  const held = new Set<string>();
  return entries.filter(({ change, held: answer }) => {
    if (change.kind !== 'expense') {
      return false;
    }
    if (answer) {
      held.add(change.expense.id);
    }
    return held.has(change.expense.id);
  });
}

/** A queued change as the push sends it: an Expense change's base is known by now. */
function toSyncChange(change: QueuedChange): SyncChange {
  if (change.kind !== 'expense') {
    return change;
  }
  const { base, ...rest } = change;
  if (!('version' in base)) {
    throw new Error(`Change ${change.id} is not ready to send`);
  }
  return { ...rest, baseVersion: base.version };
}

/**
 * What the user should hear about a change's result, given the Trip as the device last pulled
 * it (`pulled`): removed Participants an accepted Expense brought back (named as the Trip has
 * them), a removal the server refused (they're on an Expense now, or have an Account, or you're
 * no longer an Admin), a change of the Trip details it refused as you're no longer an Admin,
 * saying which of the details before it (`details`) it changed, a new Trip currency it refused for a Repayment recorded
 * meanwhile, a change of the Trip details or of a Participant it couldn't read, or a
 * Participant it refused because the Trip is full. A refused Expense change is held and shown
 * on the Expense instead.
 */
function noticesFor(
  change: QueuedChange,
  result: ChangeResult,
  pulled: ServerTrip | null,
  details: Pick<Trip, 'name' | 'currency'> | null | undefined,
): Array<NewNotice> {
  if (result.status === 'accepted') {
    if (change.kind !== 'expense') {
      return [];
    }
    const expenseTitle = change.expense.title;
    const known = [...(pulled?.participants ?? []), ...(pulled?.removedParticipants ?? [])];
    return known
      .filter(({ id }) => result.restored?.includes(id))
      .map((participant) => ({ kind: 'participantRestored', participant, expenseTitle }));
  }
  if (result.status !== 'rejected') {
    return [];
  }
  if (result.problems.includes('malformed')) {
    const { kind } = change;
    if (kind === 'trip') {
      return [{ kind: 'changeRefused', about: { kind, trip: change.trip } }];
    }
    if (kind === 'expense') {
      return [];
    }
    return [{ kind: 'changeRefused', about: { kind, participant: change.participant } }];
  }
  if (change.kind === 'participant' && result.problems.includes('participantHasAccount')) {
    return [{ kind: 'participantHasAccount', participant: change.participant }];
  }
  if (change.kind === 'participant' && result.problems.includes('notAdmin')) {
    const kind = change.removed ? 'removalNotAdmin' : 'removedMeanwhile';
    return [{ kind, participant: change.participant }];
  }
  if (change.kind === 'trip' && result.problems.includes('notAdmin')) {
    const name = change.trip.name !== details?.name;
    const currency = change.trip.currency !== details?.currency;
    const changed = name === currency ? 'both' : name ? 'name' : 'currency';
    return [{ kind: 'tripChangeNotAdmin', changed }];
  }
  if (change.kind === 'participant' && result.problems.includes('participantReferenced')) {
    return [{ kind: 'removalRefused', participant: change.participant }];
  }
  if (change.kind === 'participant' && result.problems.includes('tooManyParticipants')) {
    return [{ kind: 'tooManyParticipants', participant: change.participant }];
  }
  if (change.kind === 'trip' && result.problems.includes('tripHasRepayments')) {
    return [{ kind: 'currencyChangeRefused', currency: change.trip.currency }];
  }
  return [];
}
