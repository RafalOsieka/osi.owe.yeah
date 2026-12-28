import 'fake-indexeddb/auto';
import { PARTICIPANT_LIMIT } from '@osi/owe-yeah-domain';
import type {
  Expense,
  InvitationRequest,
  Participant,
  RateEntry,
  ServerTrip,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { DeviceDb } from '../../../app/sync/db';
import { createDevice, OfflineError } from '../../../app/sync/device';
import type { Device } from '../../../app/sync/device';
import { toExpense } from '../../../app/sync/local-trip';
import { createAccounts } from '../../../server/accounts/accounts';
import { accounts, changes, sessions, trips } from '../../../server/db/schema';
import { createSubscriptions } from '../../../server/notifications/subscriptions';
import type { Subscriptions } from '../../../server/notifications/subscriptions';
import { createTripAccounts } from '../../../server/trip/accounts';
import { createInvitations } from '../../../server/trip/invitations';
import { createTripMembers } from '../../../server/trip/members';
import { createRates } from '../../../server/trip/rates';
import type { Rates } from '../../../server/trip/rates';
import { createTripStore } from '../../../server/trip/store';
import type { TripStore } from '../../../server/trip/store';
import { createTripSync } from '../../../server/trip/sync';
import type { TripSync } from '../../../server/trip/sync';
import { startFrankfurter } from '../../e2e/harness/frankfurter';
import { describeWithDocker } from '../../e2e/harness/postgres';
import { newTrip, participant, plainExpense } from '../../e2e/harness/trip-builders';
import {
  join,
  removeFromTrip,
  signedInAccount,
  signedInAgain,
  useMigratedDatabase,
} from '../database';
import { Connection } from './connection';
import type { Server } from './connection';

const describeDb = describeWithDocker();

// The rate provider the Trip sync's rates fetch from.
const frankfurter = await startFrankfurter();
afterAll(frankfurter.close);

/** A Repayment of 12.25 EUR from `payer` to `recipient`. */
function repaymentOf(payer: Participant, recipient: Participant): Expense {
  return {
    id: uuidv7(),
    title: 'Repayment',
    currency: 'EUR',
    time: { instant: '2026-07-15T08:00:00Z', zone: 'Europe/Zagreb' },
    mainPayerId: payer.id,
    recipientId: recipient.id,
    amount: 1225,
  };
}

/** The Trip "Croatia 2026" of Kasia, Ania and Ola. */
function croatia2026() {
  const [kasia, ania, ola] = [participant('Kasia'), participant('Ania'), participant('Ola')];
  const trip = newTrip('Croatia 2026', [kasia, ania, ola]);
  return { trip, kasia, ania, ola };
}

/** The Trip's details, as New Trip creates it. */
function detailsOf({ participants: _, ...details }: TripWithParticipants) {
  return details;
}

/** The browser's push subscription, as the device keeps it while notifications are on. */
const browserSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  // Of the lengths a browser's keys have.
  keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: 'A'.repeat(22) },
};

/**
 * Waits, with no sync asked for, until `check` passes: for a change that syncs by itself.
 * Settling a device otherwise is `sync()`, which joins the sync its last change started.
 */
async function eventually(check: () => void | Promise<void>): Promise<void> {
  await vi.waitFor(check, { timeout: 5000, interval: 20 });
}

/** "Tatry", in PLN, which Kasia, its Owner, creates on `device` too, and syncs. */
async function tatryOf(device: Device) {
  const kasiaInTatry = participant('Kasia');
  const tatry: TripWithParticipants = { ...newTrip('Tatry', [kasiaInTatry]), currency: 'PLN' };
  await device.createTrip(detailsOf(tatry), kasiaInTatry, []);
  await device.trip(tatry.id).sync();
  return { tatry, kasiaInTatry };
}

describeDb('the device, syncing with the real Trip sync', () => {
  const db = useMigratedDatabase();
  let server: Server;
  let sync: TripSync;
  let store: TripStore;
  let rates: Rates;
  let subscriptions: Subscriptions;

  beforeAll(() => {
    store = createTripStore(db());
    rates = createRates(db(), frankfurter.url);
    subscriptions = createSubscriptions(db(), { anyEndpoint: false });
    // Notifications are no part of these tests: nobody hears of the applied changes.
    sync = createTripSync(db(), rates, {
      async notifyAffected() {},
    });
    const members = createTripMembers(db());
    server = {
      accounts: createAccounts(db()),
      members,
      tripAccounts: createTripAccounts(db()),
      invitations: createInvitations(db()),
      sync,
      store,
      rates,
      subscriptions,
    };
  });

  /**
   * The push subscription the server has of the session `token` names in the Trip, as the
   * device sent it.
   */
  async function subscriptionOf(tripId: string, token: string | null) {
    const session = token && (await server.accounts.session(token));
    if (!session) {
      throw new Error('Not signed in');
    }
    const kept = await subscriptions.ofTrip(tripId);
    const subscription = kept.find(({ sessionId }) => sessionId === session.id);
    if (!subscription) {
      return undefined;
    }
    const { endpoint, p256dh, auth, participantId } = subscription;
    return { endpoint, keys: { p256dh, auth }, participantId };
  }

  /** A device of its own, with its own store, connected to the server with `session`. */
  function newDevice(session: string) {
    const deviceDb = new DeviceDb(uuidv7());
    const connection = new Connection(server, session);
    const device = createDevice(deviceDb, connection);
    return { device, deviceDb, connection };
  }

  /**
   * Kasia's device, signed in with Kasia's Account (`account`), with the Trip "Croatia 2026"
   * created on it, and synced unless `offline`, which the connection stays. Kasia is its
   * creator, so the Account is its Owner. `croatia` is the device's handle for the Trip.
   */
  async function setUp({ offline = false } = {}) {
    const made = croatia2026();
    const { accountId: account, session, sessionId } = await signedInAccount(db(), 'Kasia');
    const kasias = newDevice(session);
    kasias.connection.offline = offline;
    await kasias.device.createTrip(detailsOf(made.trip), made.kasia, [made.ania, made.ola]);
    const croatia = kasias.device.trip(made.trip.id);
    await croatia.sync();
    return { ...kasias, ...made, account, session, sessionId, croatia };
  }

  /** Lets the session `sessionId` expire, as 180 days without a sync do. */
  async function expire(sessionId: string): Promise<void> {
    await db()
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.id, sessionId));
  }

  /** Another window of `kasias`' device: the same device store, with a sync of its own. */
  function anotherWindow({ deviceDb, connection }: { deviceDb: DeviceDb; connection: Connection }) {
    const own = new Connection(server, connection.session);
    return createDevice(new DeviceDb(deviceDb.name), own);
  }

  /**
   * A synced Trip whose new Expense "Lidl Rovinj" Kasia saved offline and opened to edit in
   * another window while it waited in the outbox. The first window synced it after that, as version 1.
   * `asRead` is Lidl Rovinj as that window read it.
   */
  async function readInAnotherWindow() {
    const set = await setUp();
    const { croatia, connection, trip, kasia, ania } = set;
    const other = anotherWindow(set);
    const lidl = plainExpense(kasia, [kasia, ania]);
    connection.offline = true;
    await croatia.saveExpense(lidl, null);
    await croatia.sync();
    const [asRead] = (await other.read(trip.id))!.trip!.expenses;
    connection.offline = false;
    await croatia.sync();
    return { ...set, windowCroatia: other.trip(trip.id), lidl, asRead: asRead! };
  }

  /**
   * The device of `as`'s new Account, which has joined the Trip as `as`, with the Trip brought
   * from the server and synced. Kasia, the Trip's Owner, makes it an Admin `asAdmin`.
   */
  async function joined(trip: TripWithParticipants, as: Participant, { asAdmin = false } = {}) {
    const { accountId: account, session } = await signedInAccount(db(), as.name);
    await join(db(), account, as.id);
    if (asAdmin) {
      await adminOf(trip, as, 'admin');
    }
    const other = newDevice(session);
    expect(await other.device.fetchTrip(trip.id)).toBe('fetched');
    const croatia = other.device.trip(trip.id);
    await croatia.sync();
    return { ...other, account, croatia };
  }

  /** Kasia, the Trip's Owner, makes `as` an Admin (`role`) or takes it away (`null`). */
  async function adminOf(trip: TripWithParticipants, as: Participant, role: 'admin' | null) {
    const [kasia] = trip.participants;
    const admins = createTripAccounts(db());
    const changed = role
      ? await admins.makeAdmin(trip.id, kasia!.id, as.id)
      : await admins.takeAdmin(trip.id, kasia!.id, as.id);
    expect(changed).toEqual({ participantId: as.id, role });
  }

  /** The Trip as the server has it now, as the Account `account` in it pulls it. */
  async function onServer(trip: TripWithParticipants, account: string): Promise<ServerTrip> {
    const opened = await server.members.open(trip.id, account);
    if (!opened) {
      throw new Error('The Account is not in the Trip');
    }
    // Without `since`, the pull always carries the Trip.
    return (await sync.pull(opened.trip.id, opened.you)).trip!;
  }

  /** The titles of an Expense's Revisions on the server, newest first, with their versions. */
  async function revisionsOf(trip: TripWithParticipants, expense: Expense) {
    const revisions = await store.revisions(trip.id, expense.id);
    return revisions.map(({ version, expense: { title }, deleted }) => ({
      version,
      title,
      deleted,
    }));
  }

  /**
   * Marta, a Participant of another Trip on the server: an id the server refuses in this
   * one, so an Expense paid by her is refused too.
   */
  async function martaOfAnotherTrip(): Promise<Participant> {
    const marta = participant('Marta');
    const { device } = newDevice((await signedInAccount(db(), 'Marta')).session);
    const tatry: TripWithParticipants = { ...newTrip('Tatry', [marta]), currency: 'PLN' };
    await device.createTrip(detailsOf(tatry), marta, []);
    await device.trip(tatry.id).sync();
    expect((await device.read(tatry.id))?.unsynced).toBe(0);
    return marta;
  }

  /**
   * A synced Trip with a new Expense "Pizza" the server refused: its device added Marta, whose
   * id another Trip uses, and saved Pizza paid by her offline, so both went in one push.
   */
  async function rejected() {
    const set = await setUp();
    const { croatia, connection, kasia, ania } = set;
    const marta = await martaOfAnotherTrip();
    connection.offline = true;
    await croatia.addParticipant(marta);
    const pizza = plainExpense(marta, [kasia, ania], { title: 'Pizza' });
    await croatia.saveExpense(pizza, null);
    await croatia.sync();
    connection.offline = false;
    await croatia.sync();
    return { ...set, pizza };
  }

  /**
   * A synced Trip whose Expense "Lidl Rovinj" Kasia's device edited to "Konzum" while Ania's
   * device made it "Spar" (version 2) first: Kasia's edit is a Conflict. The answer of the pull
   * after that push got lost, so Kasia's device hasn't pulled Ania's version.
   */
  async function inConflict() {
    const set = await setUp();
    const { device, croatia, connection, trip, kasia, ania } = set;
    const anias = await joined(trip, ania);
    const lidl = plainExpense(kasia, [kasia, ania]);
    await croatia.saveExpense(lidl, null);
    await croatia.sync();
    const [synced] = (await device.read(trip.id))!.trip!.expenses;

    await anias.croatia.sync();
    const [seen] = (await anias.device.read(trip.id))!.trip!.expenses;
    await anias.croatia.saveExpense({ ...lidl, title: 'Spar' }, seen!);
    await anias.croatia.sync();

    connection.losePullResponses = 1;
    await croatia.saveExpense({ ...lidl, title: 'Konzum' }, synced!);
    await croatia.sync();
    return { ...set, anias, lidl };
  }

  it('sends a new Trip to the server by itself, its creator the Owner', async () => {
    const { accountId: account, session } = await signedInAccount(db(), 'Kasia');
    const { device } = newDevice(session);
    const { trip, kasia, ania, ola } = croatia2026();

    await device.createTrip(detailsOf(trip), kasia, [ania, ola]);

    await eventually(async () =>
      expect(await onServer(trip, account)).toMatchObject({
        name: 'Croatia 2026',
        participants: [kasia, ania, ola],
        accounts: [{ participantId: kasia.id, role: 'owner' }],
      }),
    );
  });

  it('shows the creator as you in a Trip created offline, and you as the server says once synced', async () => {
    const { device, croatia, connection, trip, kasia, ania, ola } = await setUp({ offline: true });

    expect(await device.read(trip.id)).toMatchObject({
      you: kasia,
      trip: { participants: [kasia, ania, ola], edited: { by: kasia.id, at: null } },
    });

    connection.offline = false;
    await croatia.sync();

    const synced = await device.read(trip.id);
    expect(synced).toMatchObject({ you: kasia, unsynced: 0 });
    expect(synced?.trip?.edited).toEqual({ by: kasia.id, at: expect.any(String) });
  });

  it('keeps a Trip creation the server refuses for now queued, and sends it later', async () => {
    const { device, croatia, connection, trip, account } = await setUp({ offline: true });
    connection.offline = false;
    connection.refusingNewTrips = true;

    await croatia.sync();

    expect((await device.read(trip.id))?.unsynced).toBe(3);
    expect(croatia.lastFailure.value).toBe('server');
    expect(await server.members.open(trip.id, account)).toBeNull();

    connection.refusingNewTrips = false;
    await croatia.sync();

    expect((await device.read(trip.id))?.unsynced).toBe(0);
    expect(await server.members.open(trip.id, account)).not.toBeNull();
  });

  it("brings a Trip its Account is in from the server, and none it isn't in", async () => {
    const { trip, ania } = await setUp();
    const { device } = await joined(trip, ania);
    const { device: stranger } = newDevice((await signedInAccount(db(), 'Ewa')).session);

    expect(await device.read(trip.id)).toMatchObject({ you: ania, trip: { name: 'Croatia 2026' } });
    expect(await stranger.fetchTrip(trip.id)).toBe('notInTrip');
    expect(await stranger.read(trip.id)).toBeUndefined();
  });

  it('deletes a Trip its Account was removed from, with its queued changes, and says so on My Trips', async () => {
    const { trip, kasia, ania, account } = await setUp();
    const anias = await joined(trip, ania);
    // Ania's device queues two changes offline, while an Admin removes her Account.
    anias.connection.offline = true;
    await anias.croatia.saveExpense(plainExpense(ania, [kasia, ania]), null);
    await anias.croatia.addParticipant(participant('Marek'));
    await removeFromTrip(db(), anias.account, trip.id);
    anias.connection.offline = false;

    await anias.croatia.sync();

    expect(await anias.device.read(trip.id)).toBeUndefined();
    expect(await anias.device.unsynced()).toBe(0);
    expect(await anias.device.readNotices()).toEqual([
      { id: expect.any(String), kind: 'noLongerInTrip', tripName: 'Croatia 2026', unsaved: 2 },
    ]);
    // The server took none of them.
    const { expenses, participants } = await onServer(trip, account);
    expect({ expenses, participants }).toEqual({ expenses: [], participants: trip.participants });
  });

  it('deletes a Trip a pull no longer finds, saying so on My Trips until dismissed', async () => {
    const { device, croatia, trip } = await setUp();
    // The operator blocks the Trip.
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, trip.id));

    await croatia.sync();

    expect(await device.read(trip.id)).toBeUndefined();
    const [notice, ...more] = await device.readNotices();
    expect(notice).toEqual({
      id: expect.any(String),
      kind: 'noLongerInTrip',
      tripName: 'Croatia 2026',
      unsaved: 0,
    });
    expect(more).toEqual([]);

    await device.dismissNotice(notice!.id);
    expect(await device.readNotices()).toEqual([]);
  });

  it('brings a Trip its Account joined on another device with My Trips, and it works offline then', async () => {
    const { croatia, trip, kasia, ania } = await setUp();
    const { accountId: anias, session } = await signedInAccount(db(), 'Ania');
    const phone = newDevice(session);
    await phone.device.refreshTrips();
    expect(await phone.device.readAll()).toEqual([]);
    // Ania joins on her laptop; Kasia adds an Expense meanwhile.
    await join(db(), anias, ania.id);
    const lidl = plainExpense(kasia, [kasia, ania]);
    await croatia.saveExpense(lidl, null);
    await croatia.sync();

    await phone.device.refreshTrips();

    phone.connection.offline = true;
    const onPhone = phone.device.trip(trip.id);
    await onPhone.saveExpense(plainExpense(ania, [kasia, ania], { title: 'Pizza' }), null);
    const view = await phone.device.read(trip.id);
    expect(view).toMatchObject({ you: ania, unsynced: 1, trip: { name: 'Croatia 2026' } });
    expect(view?.trip?.expenses.map(({ title }) => title).toSorted()).toEqual([
      'Lidl Rovinj',
      'Pizza',
    ]);
  });

  it('pulls on refreshing My Trips only the Trips whose version moved', async () => {
    const { device, connection, trip, account } = await setUp();
    const { tatry } = await tatryOf(device);
    connection.pulls.length = 0;

    await device.refreshTrips();
    expect(connection.pulls).toEqual([]);

    // Kasia's laptop renames Tatry.
    const laptop = newDevice((await signedInAgain(db(), account)).session);
    await laptop.device.refreshTrips();
    await laptop.device.trip(tatry.id).saveTripDetails({ name: 'Tatry 2026', currency: 'PLN' });
    await laptop.device.trip(tatry.id).sync();

    await device.refreshTrips();
    expect(connection.pulls).toEqual([tatry.id]);
    expect((await device.read(tatry.id))?.trip?.name).toBe('Tatry 2026');
    expect((await device.read(trip.id))?.trip?.name).toBe('Croatia 2026');
  });

  it('lists the Trips that came with My Trips after those opened here, the newest first', async () => {
    const { device, trip, account } = await setUp();
    const { tatry } = await tatryOf(device);
    const laptop = newDevice((await signedInAgain(db(), account)).session);

    await laptop.device.refreshTrips();
    expect((await laptop.device.readAll()).map(({ id }) => id)).toEqual([tatry.id, trip.id]);

    await laptop.device.trip(trip.id).open();
    expect((await laptop.device.readAll()).map(({ id }) => id)).toEqual([trip.id, tatry.id]);
  });

  it('deletes a Trip My Trips no longer lists, saying so, and sends one created here the server has yet to take', async () => {
    const { trip, ania } = await setUp();
    const anias = await joined(trip, ania);
    const hel = newTrip('Hel 2026', [participant('Ania')]);
    anias.connection.refusingNewTrips = true;
    await anias.device.createTrip(detailsOf(hel), hel.participants[0]!, []);
    await anias.device.trip(hel.id).sync();
    // An Admin removes Ania's Account from Croatia 2026.
    await removeFromTrip(db(), anias.account, trip.id);
    anias.connection.refusingNewTrips = false;

    await anias.device.refreshTrips();

    expect((await anias.device.readAll()).map(({ id }) => id)).toEqual([hel.id]);
    expect(await anias.device.readNotices()).toMatchObject([
      { kind: 'noLongerInTrip', tripName: 'Croatia 2026', unsaved: 0 },
    ]);
    expect(await anias.device.unsynced()).toBe(0);
    expect(await server.members.open(hel.id, anias.account)).not.toBeNull();
  });

  it("lists the Invitations to its Account's email, joins one, bringing its Trip, and declines another", async () => {
    const { device, trip, kasia, ola } = await setUp();
    const { tatry, kasiaInTatry } = await tatryOf(device);
    const email = `ola-${uuidv7()}@example.com`;
    const invitations = createInvitations(db());
    const invite = async (
      tripId: string,
      admin: Participant,
      as: InvitationRequest['participant'],
    ) => {
      const invited = await invitations.create(tripId, admin.id, { participant: as, email });
      if ('refused' in invited) {
        throw new Error(invited.refused);
      }
      return invited;
    };
    const toCroatia = await invite(trip.id, kasia, { kind: 'existing', id: ola.id });
    const olaInTatry = participant('Ola');
    const toTatry = await invite(tatry.id, kasiaInTatry, { kind: 'new', ...olaInTatry });
    const { accountId: olas, session } = await signedInAccount(db(), 'Ola');
    await db().update(accounts).set({ email }).where(eq(accounts.id, olas));
    const phone = newDevice(session);

    await phone.device.refreshTrips();
    expect(phone.device.invitations.value).toMatchObject([
      { id: toCroatia.id, trip: { name: 'Croatia 2026' }, you: ola },
      { id: toTatry.id, trip: { name: 'Tatry' }, you: olaInTatry },
    ]);

    expect(await phone.device.joinInvitation(toCroatia.id)).toBe(trip.id);
    expect(await phone.device.read(trip.id)).toMatchObject({ you: ola, unsynced: 0 });
    await phone.device.declineInvitation(toTatry.id);
    expect(phone.device.invitations.value).toEqual([]);
    await expect(phone.device.joinInvitation(toTatry.id)).rejects.toThrow();

    await phone.device.refreshTrips();
    expect(phone.device.invitations.value).toEqual([]);
    expect((await phone.device.readAll()).map(({ id }) => id)).toEqual([trip.id]);
  });

  it('sends a saved Expense, and then its deletion, to the server by itself', async () => {
    const { device, croatia, trip, kasia } = await setUp();
    const lidl = plainExpense(kasia, [kasia]);

    await croatia.saveExpense(lidl, null);
    await eventually(async () =>
      expect(await revisionsOf(trip, lidl)).toEqual([
        { version: 1, title: 'Lidl Rovinj', deleted: false },
      ]),
    );

    const [saved] = (await device.read(trip.id))!.trip!.expenses;
    await croatia.deleteExpense(lidl, saved!);
    await eventually(async () =>
      expect((await revisionsOf(trip, lidl))[0]).toEqual({
        version: 2,
        title: 'Lidl Rovinj',
        deleted: true,
      }),
    );
  });

  it('sends Participant changes and Trip details to the server by itself', async () => {
    const { croatia, trip, account, kasia, ania, ola } = await setUp();
    const marek = participant('Marek');

    await croatia.addParticipant(marek);
    await croatia.removeParticipant(ola);
    await croatia.saveTripDetails({ name: 'Mazury', currency: 'PLN' });

    await eventually(async () =>
      expect(await onServer(trip, account)).toMatchObject({
        name: 'Mazury',
        currency: 'PLN',
        participants: [kasia, ania, marek],
        removedParticipants: [ola],
      }),
    );
  });

  it('shows a Participant renamed on another device after a pull, last write wins', async () => {
    const { device, croatia, trip, ania, ola } = await setUp();
    const olas = await joined(trip, ola);

    await olas.croatia.addParticipant({ ...ania, name: 'Anna' });
    await olas.croatia.sync();
    await croatia.addParticipant({ ...ania, name: 'Ana' });
    await croatia.sync();
    await olas.croatia.sync();

    for (const each of [device, olas.device]) {
      expect((await each.read(trip.id))?.trip?.participants[1]).toEqual({ ...ania, name: 'Ana' });
    }
  });

  it('sends its version of an Expense in Conflict to the server by itself on Keep mine', async () => {
    const { croatia, trip, lidl } = await inConflict();

    await croatia.keepMine(lidl.id);

    await eventually(async () =>
      expect((await revisionsOf(trip, lidl)).map(({ title }) => title)).toEqual([
        'Konzum',
        'Spar',
        'Lidl Rovinj',
      ]),
    );
  });

  it('gives the server its push subscription by itself as notifications go on, for you, and as they go off', async () => {
    const { croatia, connection, trip, kasia } = await setUp();

    await croatia.turnOnNotifications(browserSubscription);
    await eventually(async () =>
      expect(await subscriptionOf(trip.id, connection.session)).toEqual({
        ...browserSubscription,
        participantId: kasia.id,
      }),
    );

    await croatia.turnOffNotifications();
    await eventually(async () =>
      expect(await subscriptionOf(trip.id, connection.session)).toBeUndefined(),
    );
  });

  it('ends an edit started before a pull brought someone else’s version in a Conflict', async () => {
    const { device, croatia, trip, kasia, ania } = await setUp();
    const anias = await joined(trip, ania);
    const lidl = plainExpense(kasia, [kasia, ania]);
    await croatia.saveExpense(lidl, null);
    await croatia.sync();
    // Kasia opens Lidl Rovinj to edit it…
    const [asRead] = (await device.read(trip.id))!.trip!.expenses;
    // …while Ania makes it Spar, and Kasia's device pulls that.
    await anias.croatia.sync();
    const [seen] = (await anias.device.read(trip.id))!.trip!.expenses;
    await anias.croatia.saveExpense({ ...lidl, title: 'Spar' }, seen!);
    await anias.croatia.sync();
    await croatia.sync();
    expect((await device.read(trip.id))?.trip?.expenses).toMatchObject([{ title: 'Spar' }]);

    await croatia.saveExpense({ ...lidl, title: 'Konzum' }, asRead!);
    await croatia.sync();

    expect((await device.read(trip.id))?.trip?.expenses).toMatchObject([
      {
        title: 'Konzum',
        unsynced: { status: 'conflict', current: { title: 'Spar', version: 2 } },
      },
    ]);
    expect(await revisionsOf(trip, lidl)).toHaveLength(2);
  });

  it('ends an edit based on a change another window synced in a Conflict once someone else made a newer version', async () => {
    const { device, croatia, windowCroatia, trip, ania, lidl, asRead } =
      await readInAnotherWindow();
    // Ania makes Lidl Rovinj Spar, and the first window pulls that.
    const anias = await joined(trip, ania);
    const [seen] = (await anias.device.read(trip.id))!.trip!.expenses;
    await anias.croatia.saveExpense({ ...lidl, title: 'Spar' }, seen!);
    await anias.croatia.sync();
    await croatia.sync();

    await windowCroatia.saveExpense({ ...lidl, title: 'Konzum' }, asRead);
    await windowCroatia.sync();

    expect((await device.read(trip.id))?.trip?.expenses).toMatchObject([
      {
        title: 'Konzum',
        unsynced: { status: 'conflict', current: { title: 'Spar', version: 2 } },
      },
    ]);
    expect((await revisionsOf(trip, lidl)).map(({ title }) => title)).toEqual([
      'Spar',
      'Lidl Rovinj',
    ]);
  });

  it('sends an edit based on a change another window synced on the version that change got, after a reload', async () => {
    const set = await readInAnotherWindow();
    const { device, windowCroatia, trip, lidl, asRead } = set;
    anotherWindow(set);

    await windowCroatia.saveExpense({ ...lidl, title: 'Konzum' }, asRead);
    await windowCroatia.sync();

    expect(await revisionsOf(trip, lidl)).toEqual([
      { version: 2, title: 'Konzum', deleted: false },
      { version: 1, title: 'Lidl Rovinj', deleted: false },
    ]);
    expect((await device.read(trip.id))?.unsynced).toBe(0);
  });

  it('ends an edit based on a change another window synced in a Conflict once a later change of the Expense was accepted', async () => {
    const { device, croatia, windowCroatia, trip, lidl, asRead } = await readInAnotherWindow();
    const [seen] = (await device.read(trip.id))!.trip!.expenses;
    await croatia.saveExpense({ ...lidl, title: 'Spar' }, seen!);
    await croatia.sync();

    await windowCroatia.saveExpense({ ...lidl, title: 'Konzum' }, asRead);
    await windowCroatia.sync();

    expect((await device.read(trip.id))?.trip?.expenses).toMatchObject([
      {
        title: 'Konzum',
        unsynced: { status: 'conflict', current: { title: 'Spar', version: 2 } },
      },
    ]);
    expect((await revisionsOf(trip, lidl)).map(({ title }) => title)).toEqual([
      'Spar',
      'Lidl Rovinj',
    ]);
  });

  it('pushes a Trip created offline once it is back online, in order, as its creator', async () => {
    const { device, croatia, connection, trip, account, kasia, ania, ola } = await setUp({
      offline: true,
    });
    await croatia.saveExpense(plainExpense(kasia, [kasia, ania]), null);
    await croatia.sync();

    expect(await device.read(trip.id)).toMatchObject({
      trip: { name: 'Croatia 2026', expenses: [{ title: 'Lidl Rovinj' }] },
      // The Trip with its creator, Ania, Ola and the Expense.
      unsynced: 4,
    });

    connection.offline = false;
    await croatia.sync();

    expect((await device.read(trip.id))?.unsynced).toBe(0);
    expect(await onServer(trip, account)).toMatchObject({
      name: 'Croatia 2026',
      edited: { by: kasia.id },
      participants: [kasia, ania, ola],
      expenses: [{ title: 'Lidl Rovinj', version: 1, edited: { by: kasia.id } }],
    });
    const recorded = await db()
      .select({ participantId: changes.participantId })
      .from(changes)
      .where(eq(changes.tripId, trip.id));
    expect(recorded).toEqual(Array.from({ length: 4 }, () => ({ participantId: kasia.id })));
  });

  it('says whether its last sync failed offline or on the server, until a sync gets through', async () => {
    const { croatia, connection, kasia } = await setUp();
    expect(croatia.lastFailure.value).toBeNull();

    connection.offline = true;
    await croatia.saveExpense(plainExpense(kasia, [kasia]), null);
    await croatia.sync();
    expect(croatia.lastFailure.value).toBe('offline');

    connection.offline = false;
    connection.failing = true;
    await croatia.sync();
    expect(croatia.lastFailure.value).toBe('server');

    connection.failing = false;
    await croatia.sync();
    expect(croatia.lastFailure.value).toBeNull();
  });

  it('resends a change whose answer was lost under the same id: applied once, its result reaching the device', async () => {
    const { device, croatia, connection, trip, kasia } = await setUp();
    const lidl = plainExpense(kasia, [kasia]);
    connection.losePushResponses = 1;
    await croatia.saveExpense(lidl, null);

    await croatia.sync();
    expect((await device.read(trip.id))?.unsynced).toBe(1);
    await croatia.sync();

    const [first, retry] = connection.pushes.slice(-2);
    expect(retry).toEqual(first);
    expect(await revisionsOf(trip, lidl)).toEqual([
      { version: 1, title: 'Lidl Rovinj', deleted: false },
    ]);
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 0,
      trip: { expenses: [{ title: 'Lidl Rovinj', base: { version: 1 }, unsynced: null }] },
    });
  });

  it('sends edits of one Expense made offline one by one, each on the version the last got', async () => {
    const { device, croatia, connection, trip, kasia } = await setUp();
    connection.offline = true;
    const lidl = plainExpense(kasia, [kasia]);
    await croatia.saveExpense(lidl, null);
    const [saved] = (await device.read(trip.id))!.trip!.expenses;
    await croatia.saveExpense({ ...lidl, title: 'Konzum' }, saved!);
    await croatia.sync();

    connection.offline = false;
    await croatia.sync();

    expect(await revisionsOf(trip, lidl)).toEqual([
      { version: 2, title: 'Konzum', deleted: false },
      { version: 1, title: 'Lidl Rovinj', deleted: false },
    ]);
    expect(connection.pushes.at(-1)?.changes).toHaveLength(1);
    expect((await device.read(trip.id))?.unsynced).toBe(0);
  });

  it('holds back only the Expense the server refuses, keeping it with why', async () => {
    const { device, croatia, connection, trip, account, kasia, pizza } = await rejected();
    await croatia.saveExpense(plainExpense(kasia, [kasia], { title: 'Ferry' }), null);

    await croatia.sync();
    await croatia.sync();

    const titles = connection.pushes
      .flatMap(({ changes }) => changes)
      .flatMap((change) => (change.kind === 'expense' ? [change.expense.title] : []));
    expect(titles).toEqual(['Pizza', 'Ferry']);
    expect((await onServer(trip, account)).expenses).toMatchObject([{ title: 'Ferry' }]);
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 1,
      trip: {
        expenses: expect.arrayContaining([
          expect.objectContaining({
            id: pizza.id,
            unsynced: expect.objectContaining({
              status: 'rejected',
              problems: ['unknownMainPayer'],
            }),
          }),
          expect.objectContaining({ title: 'Ferry', unsynced: null }),
        ]),
      },
    });
  });

  it('sends a fix of a rejected change in its place', async () => {
    const { device, croatia, trip, account, kasia, pizza } = await rejected();
    const [shown] = (await device.read(trip.id))!.trip!.expenses;

    const fixed = { ...pizza, title: 'Pizza Napoli', mainPayerId: kasia.id };
    await croatia.saveExpense(fixed, shown!);
    await croatia.sync();

    expect((await onServer(trip, account)).expenses).toMatchObject([
      { title: 'Pizza Napoli', version: 1 },
    ]);
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 0,
      trip: { expenses: [{ title: 'Pizza Napoli', unsynced: null }] },
    });
  });

  it('queues only a change the server can read, with names trimmed', async () => {
    const { device, croatia, connection, trip } = await setUp();
    connection.offline = true;

    await expect(croatia.addParticipant(participant('  '))).rejects.toThrow();
    const marta = participant('  Marta ');
    await croatia.addParticipant(marta);
    await croatia.saveTripDetails({ name: ' Croatia 2027  ', currency: 'EUR' });

    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 2,
      trip: {
        name: 'Croatia 2027',
        participants: expect.arrayContaining([{ id: marta.id, name: 'Marta' }]),
      },
    });
  });

  it("holds an Expense change the server can't read, drops a Participant change noting it, and syncs the rest", async () => {
    const { device, deviceDb, croatia, trip, account, kasia, ania } = await setUp();
    // Changes queued before the device checked them, e.g. kept by a store migration as they were.
    const unreadable = { id: uuidv7() };
    const marta = participant('');
    const pizza = plainExpense(kasia, [kasia, ania], { title: ' ' });
    await deviceDb.outbox.bulkAdd([
      {
        tripId: trip.id,
        change: { ...unreadable, kind: 'participant', participant: marta, removed: false },
        held: null,
      },
      {
        tripId: trip.id,
        change: {
          ...unreadable,
          id: uuidv7(),
          kind: 'expense',
          base: { version: null },
          expense: pizza,
          deleted: false,
        },
        held: null,
      },
    ]);
    await croatia.saveExpense(plainExpense(kasia, [kasia], { title: 'Ferry' }), null);

    await croatia.sync();

    expect((await onServer(trip, account)).expenses).toMatchObject([{ title: 'Ferry' }]);
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 1,
      notices: [{ kind: 'changeRefused', about: { kind: 'participant', participant: marta } }],
      trip: {
        expenses: expect.arrayContaining([
          expect.objectContaining({
            id: pizza.id,
            unsynced: expect.objectContaining({ status: 'rejected', problems: ['malformed'] }),
          }),
        ]),
      },
    });
  });

  it('drops a rejected new Expense when its change is discarded', async () => {
    const { device, croatia, trip, pizza } = await rejected();

    await croatia.discardChanges(pizza.id);

    expect(await device.read(trip.id)).toMatchObject({ unsynced: 0, trip: { expenses: [] } });
  });

  it('keeps its own changes on top of every pulled Trip', async () => {
    const { device, deviceDb, croatia, trip, kasia, ania } = await inConflict();

    await croatia.sync();

    // The Trip as the server last answered it, as the device keeps it.
    const kept = await deviceDb.trips.get(trip.id);
    expect(kept?.snapshot?.expenses).toMatchObject([{ title: 'Spar', version: 2 }]);
    const view = await device.read(trip.id);
    expect(view?.trip?.expenses).toMatchObject([
      // Both versions say who made them: this device's by you.
      {
        title: 'Konzum',
        edited: { by: kasia.id, at: null },
        unsynced: { status: 'conflict', current: { edited: { by: ania.id } } },
      },
    ]);
  });

  it('keeps edits made during a Conflict on its own version, and keeping it sends them on the current one', async () => {
    const { device, croatia, trip, lidl } = await inConflict();
    const [shown] = (await device.read(trip.id))!.trip!.expenses;
    await croatia.saveExpense({ ...lidl, title: 'Konzum Poreč' }, shown!);
    await croatia.sync();
    expect((await device.read(trip.id))?.trip?.expenses).toMatchObject([
      { title: 'Konzum Poreč', unsynced: { status: 'conflict' } },
    ]);

    await croatia.keepMine(lidl.id);
    await croatia.sync();

    expect((await revisionsOf(trip, lidl)).map(({ title }) => title)).toEqual([
      'Konzum Poreč',
      'Konzum',
      'Spar',
      'Lidl Rovinj',
    ]);
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 0,
      trip: { expenses: [{ title: 'Konzum Poreč', base: { version: 4 }, unsynced: null }] },
    });
  });

  it('asks again about a Conflict once a pull brings a newer version of theirs', async () => {
    const { device, croatia, anias, trip, ania, lidl } = await inConflict();
    const [seen] = (await anias.device.read(trip.id))!.trip!.expenses;
    await anias.croatia.saveExpense({ ...lidl, title: 'Spar Poreč' }, seen!);
    await anias.croatia.sync();

    await croatia.sync();
    await croatia.sync();

    expect((await device.read(trip.id))?.trip?.expenses).toMatchObject([
      {
        title: 'Konzum',
        unsynced: { current: { title: 'Spar Poreč', version: 3, edited: { by: ania.id } } },
      },
    ]);
  });

  it('keeps their version by dropping its own changes, showing theirs even offline', async () => {
    const { device, croatia, connection, trip, lidl } = await inConflict();
    connection.offline = true;

    await croatia.discardChanges(lidl.id);

    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 0,
      trip: { expenses: [{ title: 'Spar', base: { version: 2 }, unsynced: null }] },
    });
  });

  it('deletes an Expense to Recently deleted and restores it, each change on the version the last got', async () => {
    const { device, croatia, trip, kasia } = await setUp();
    const lidl = plainExpense(kasia, [kasia]);
    await croatia.saveExpense(lidl, null);
    await croatia.sync();
    const [saved] = (await device.read(trip.id))!.trip!.expenses;

    await croatia.deleteExpense(lidl, saved!);
    expect((await device.read(trip.id))?.trip).toMatchObject({
      expenses: [],
      deletedExpenses: [{ title: 'Lidl Rovinj', deleted: true }],
    });
    const [deleted] = (await device.read(trip.id))!.trip!.deletedExpenses;
    await croatia.saveExpense(toExpense(deleted!), deleted!);
    await croatia.sync();

    expect(await revisionsOf(trip, lidl)).toEqual([
      { version: 3, title: 'Lidl Rovinj', deleted: false },
      { version: 2, title: 'Lidl Rovinj', deleted: true },
      { version: 1, title: 'Lidl Rovinj', deleted: false },
    ]);
    expect((await device.read(trip.id))?.trip).toMatchObject({
      expenses: [{ title: 'Lidl Rovinj', deleted: false, base: { version: 3 }, unsynced: null }],
      deletedExpenses: [],
    });
  });

  it('removes a Participant softly, refusing while an Expense references them', async () => {
    const { device, croatia, trip, account, kasia, ania, ola } = await setUp();
    await croatia.saveExpense(plainExpense(kasia, [kasia, ania]), null);

    expect(await croatia.removeParticipant(ania)).toBe(1);
    expect(await croatia.removeParticipant(ola)).toBe(0);
    await croatia.sync();

    const participants = { participants: [kasia, ania], removedParticipants: [ola] };
    expect(await onServer(trip, account)).toMatchObject(participants);
    expect((await device.read(trip.id))?.trip).toMatchObject(participants);
  });

  it('saves a new Trip currency while Expenses are in another, rewriting none', async () => {
    const { device, croatia, trip, account, kasia } = await setUp();
    await croatia.saveExpense(plainExpense(kasia, [kasia], { title: 'Ferry' }), null);

    await croatia.saveTripDetails({ name: 'Mazury', currency: 'PLN' });
    await croatia.sync();

    const details = {
      name: 'Mazury',
      currency: 'PLN',
      expenses: [{ title: 'Ferry', currency: 'EUR' }],
    };
    expect(await onServer(trip, account)).toMatchObject(details);
    expect((await device.read(trip.id))?.trip).toMatchObject(details);
  });

  it("keeps the Trip currency once there's a Repayment, deleted ones aside, but takes a rename", async () => {
    const { device, croatia, trip, account, kasia, ania } = await setUp();
    const repayment = repaymentOf(ania, kasia);
    await croatia.saveExpense(repayment, null);

    expect(await croatia.saveTripDetails({ name: 'Mazury', currency: 'PLN' })).toBe(false);
    expect(await croatia.saveTripDetails({ name: 'Mazury', currency: 'EUR' })).toBe(true);
    await croatia.sync();
    expect(await onServer(trip, account)).toMatchObject({ name: 'Mazury', currency: 'EUR' });

    const recorded = (await device.read(trip.id))?.trip?.expenses[0];
    await croatia.deleteExpense(repayment, recorded!);
    expect(await croatia.saveTripDetails({ name: 'Mazury', currency: 'PLN' })).toBe(true);
    await croatia.sync();
    expect(await onServer(trip, account)).toMatchObject({ currency: 'PLN' });
  });

  it('notes a new Trip currency the server refused for a Repayment recorded meanwhile, and shows the Trip currency that stands', async () => {
    const { device, croatia, connection, trip, account, kasia, ania } = await setUp();
    const anias = await joined(trip, ania);
    connection.offline = true;
    expect(await croatia.saveTripDetails({ name: 'Croatia 2026', currency: 'PLN' })).toBe(true);
    // A later rename carries the new Trip currency too: both are refused, told once.
    expect(await croatia.saveTripDetails({ name: 'Chorwacja', currency: 'PLN' })).toBe(true);
    await anias.croatia.saveExpense(repaymentOf(ania, kasia), null);
    await anias.croatia.sync();

    connection.offline = false;
    await croatia.sync();

    const view = await device.read(trip.id);
    expect(view?.unsynced).toBe(0);
    expect(view?.trip).toMatchObject({ name: 'Croatia 2026', currency: 'EUR' });
    expect(view?.notices).toMatchObject([{ kind: 'currencyChangeRefused', currency: 'PLN' }]);
    expect((await onServer(trip, account)).currency).toBe('EUR');
  });

  it('caches the rate entries every pull brings, the newest of each, also while the Trip is unchanged', async () => {
    // The Trip's day, in the evening: its rate is not published yet.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-14T20:00:00Z') });
    onTestFinished(() => void vi.useRealTimers());
    frankfurter.set('2026-07-13', 'HUF', 'EUR', 0.0025);
    const kasias = await setUp();
    const { trip, kasia, ania } = kasias;
    const langos: Expense = {
      ...plainExpense(kasia, [kasia], { title: 'Langos' }),
      currency: 'HUF',
    };
    await kasias.croatia.saveExpense(langos, null);
    await kasias.croatia.sync();
    const { device, croatia, connection } = await joined(trip, ania);
    // The server fills a rate in after a pull that needs it, for a later pull to bring.
    const synced = async (rates: Array<RateEntry>) =>
      eventually(async () => {
        await croatia.sync();
        expect((await device.read(trip.id))?.trip?.rates).toEqual(rates);
      });
    const provisional: RateEntry = {
      date: '2026-07-14',
      from: 'HUF',
      to: 'EUR',
      rate: '0.0025',
      fixed: false,
    };
    await synced([provisional]);

    // Two days later the provider has published the day's own rate, which is now fixed.
    frankfurter.set('2026-07-14', 'HUF', 'EUR', 0.00251);
    vi.setSystemTime(new Date('2026-07-16T12:00:00Z'));
    const fixed: RateEntry = { ...provisional, rate: '0.00251', fixed: true };
    await synced([fixed]);

    // One no Expense needs any more stays as the latest cached rate, e.g. for a new Expense.
    frankfurter.set('2026-07-14', 'CZK', 'EUR', 0.04);
    const [saved] = (await kasias.device.read(trip.id))!.trip!.expenses;
    await kasias.croatia.saveExpense({ ...langos, currency: 'CZK' }, saved!);
    await kasias.croatia.sync();
    const czk: RateEntry = { ...fixed, from: 'CZK', rate: '0.04' };
    await synced([fixed, czk]);

    // Offline, the rates it has stay.
    connection.offline = true;
    await croatia.sync();
    expect((await device.read(trip.id))?.trip?.rates).toEqual([fixed, czk]);
  });

  it('keeps a rate looked up for the Expense form with the rates it has, before any Expense needs it', async () => {
    frankfurter.set('2026-07-14', 'BAM', 'EUR', 0.5113);
    const { device, croatia, connection, trip } = await setUp();
    const entry: RateEntry = {
      date: '2026-07-14',
      from: 'BAM',
      to: 'EUR',
      rate: '0.5113',
      fixed: true,
    };

    expect(await croatia.lookupRate('BAM', '2026-07-14')).toEqual({ status: 'found', entry });

    expect((await device.read(trip.id))?.trip?.rates).toEqual([entry]);
    // A pull that brings no rate for it keeps it, as it does any cached rate.
    await croatia.sync();
    expect((await device.read(trip.id))?.trip?.rates).toEqual([entry]);
    connection.offline = true;
    await expect(croatia.lookupRate('BAM', '2026-07-15')).rejects.toThrow(OfflineError);
  });

  it('notes the removed Participants the server brought back for its Expense, also from the answer to a retry', async () => {
    const { device, croatia, connection, trip, account, kasia, ania, ola } = await setUp();
    const anias = await joined(trip, ania, { asAdmin: true });
    // Made offline on Kasia's device, while Ania removed Ola.
    connection.offline = true;
    const lidl = plainExpense(kasia, [kasia, ola]);
    await croatia.saveExpense(lidl, null);
    await croatia.sync();
    expect(await anias.croatia.removeParticipant(ola)).toBe(0);
    await anias.croatia.sync();

    connection.offline = false;
    connection.losePushResponses = 1;
    await croatia.sync();
    await croatia.sync();

    expect(await revisionsOf(trip, lidl)).toHaveLength(1);
    expect(await onServer(trip, account)).toMatchObject({
      participants: [kasia, ania, ola],
      removedParticipants: [],
    });
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 0,
      notices: [
        {
          id: expect.any(String),
          kind: 'participantRestored',
          participant: ola,
          expenseTitle: 'Lidl Rovinj',
        },
      ],
    });
  });

  it('notes a removal the server refused, and dismisses the note', async () => {
    const { device, croatia, trip, account, ania, ola } = await setUp();
    // Ania's Expense with Ola, which Kasia's device hasn't pulled yet.
    const anias = await joined(trip, ania);
    const ferry = plainExpense(ania, [ania, ola], { title: 'Ferry' });
    await anias.croatia.saveExpense(ferry, null);
    await anias.croatia.sync();

    expect(await croatia.removeParticipant(ola)).toBe(0);
    await croatia.sync();

    const view = await device.read(trip.id);
    expect(view?.unsynced).toBe(0);
    expect(view?.notices).toMatchObject([{ kind: 'removalRefused', participant: ola }]);
    expect((await onServer(trip, account)).participants).toContainEqual(ola);

    await croatia.dismissNotice(view!.notices[0]!.id);
    expect((await device.read(trip.id))?.notices).toEqual([]);
  });

  it('notes a removal of a Participant who joined through an Invitation meanwhile, dropping it', async () => {
    const { device, croatia, connection, trip, kasia, ola } = await setUp();
    connection.offline = true;
    expect(await croatia.removeParticipant(ola)).toBe(0);
    // Meanwhile, Ola joins through the Invitation Kasia made on her other device.
    const email = `ola-${uuidv7()}@example.com`;
    const invited = await createInvitations(db()).create(trip.id, kasia.id, {
      participant: { kind: 'existing', id: ola.id },
      email,
    });
    if ('refused' in invited) {
      throw new Error(invited.refused);
    }
    const { accountId: olas } = await signedInAccount(db(), 'Ola');
    await db().update(accounts).set({ email }).where(eq(accounts.id, olas));
    expect(await createInvitations(db()).join(invited.id, invited.token, olas)).toEqual({
      tripId: trip.id,
    });

    connection.offline = false;
    await croatia.sync();

    const view = await device.read(trip.id);
    expect(view?.unsynced).toBe(0);
    expect(view?.notices).toMatchObject([{ kind: 'participantHasAccount', participant: ola }]);
    expect(view?.trip?.participants).toContainEqual(ola);
  });

  it('drops a rename of a Participant an Admin removed meanwhile, noting it', async () => {
    const { croatia, trip, ania, ola } = await setUp();
    const anias = await joined(trip, ania);
    // Offline, Ania's device renames Ola, while Kasia's removes her. Kasia's sync is awaited:
    // the one the removal starts by itself could reach the server after Ania's rename.
    anias.connection.offline = true;
    await anias.croatia.addParticipant({ ...ola, name: 'Ola K.' });
    expect(await croatia.removeParticipant(ola)).toBe(0);
    await croatia.sync();

    anias.connection.offline = false;
    await anias.croatia.sync();

    const view = await anias.device.read(trip.id);
    expect(view?.unsynced).toBe(0);
    expect(view?.notices).toMatchObject([
      { kind: 'removedMeanwhile', participant: { id: ola.id } },
    ]);
    expect(view?.trip?.removedParticipants).toEqual([ola]);
  });

  it('drops changes of the Trip details and a removal queued by an Account no longer an Admin, noting each', async () => {
    const { trip, kasia, ania, ola } = await setUp();
    const anias = await joined(trip, ania, { asAdmin: true });
    // Offline, Ania's device renames the Trip, changes its Trip currency and removes Ola, while
    // Kasia takes Ania's Admin.
    anias.connection.offline = true;
    await anias.croatia.saveTripDetails({ name: 'Chorwacja', currency: 'EUR' });
    await anias.croatia.saveTripDetails({ name: 'Chorwacja', currency: 'PLN' });
    expect(await anias.croatia.removeParticipant(ola)).toBe(0);
    await anias.croatia.addParticipant(participant('Basia'));
    await adminOf(trip, ania, null);

    anias.connection.offline = false;
    await anias.croatia.sync();

    const view = await anias.device.read(trip.id);
    expect(view?.unsynced).toBe(0);
    expect(view?.notices).toMatchObject([
      { kind: 'tripChangeNotAdmin', changed: 'name' },
      { kind: 'tripChangeNotAdmin', changed: 'currency' },
      { kind: 'removalNotAdmin', participant: ola },
    ]);
    expect(view?.trip).toMatchObject({
      name: 'Croatia 2026',
      currency: 'EUR',
      participants: [kasia, ania, ola, { name: 'Basia' }],
      accounts: expect.arrayContaining([{ participantId: ania.id, role: null }]),
    });
  });

  it('notes a Participant and holds an Expense the server refused past the 100th, and syncs the rest', async () => {
    const made = croatia2026();
    const { kasia, ania, ola } = made;
    const others = Array.from({ length: PARTICIPANT_LIMIT - 3 }, (_, index) =>
      participant(`Participant ${index + 4}`),
    );
    const trip = { ...made.trip, participants: [...made.trip.participants, ...others] };
    const { accountId: account, session } = await signedInAccount(db(), 'Kasia');
    const { device, connection } = newDevice(session);
    await device.createTrip(detailsOf(trip), kasia, [ania, ola, ...others]);
    const croatia = device.trip(trip.id);
    await croatia.sync();
    const anias = await joined(trip, ania, { asAdmin: true });

    // Offline, Kasia's device ticks Ola on Pizza and adds Marta, while Ania's device removes Ola
    // and adds Basia: the Trip has 100 Participants again.
    connection.offline = true;
    const pizza = plainExpense(kasia, [kasia, ola], { title: 'Pizza' });
    await croatia.saveExpense(pizza, null);
    const marta = participant('Marta');
    await croatia.addParticipant(marta);
    await croatia.saveExpense(plainExpense(kasia, [kasia], { title: 'Ferry' }), null);
    expect(await anias.croatia.removeParticipant(ola)).toBe(0);
    await anias.croatia.addParticipant(participant('Basia'));
    await anias.croatia.sync();
    connection.offline = false;

    await croatia.sync();

    expect((await onServer(trip, account)).expenses).toMatchObject([{ title: 'Ferry' }]);
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 1,
      notices: [{ kind: 'tooManyParticipants', participant: marta }],
      trip: {
        participants: expect.not.arrayContaining([marta]),
        expenses: expect.arrayContaining([
          expect.objectContaining({
            id: pizza.id,
            unsynced: expect.objectContaining({
              status: 'rejected',
              problems: ['tooManyParticipants'],
            }),
          }),
          expect.objectContaining({ title: 'Ferry', unsynced: null }),
        ]),
      },
    });
  });

  it('sends its push subscription again once per run of the app, and a renewed one at once', async () => {
    const { croatia, deviceDb, connection, trip, kasia } = await setUp();
    await croatia.turnOnNotifications(browserSubscription);
    await croatia.sync();

    // Opened again: the server may have dropped it meanwhile, as its push service said gone.
    const reopened = createDevice(deviceDb, connection);
    await reopened.trip(trip.id).sync();
    await reopened.trip(trip.id).sync();
    expect(connection.subscribeCalls).toBe(2);

    const renewed = {
      ...browserSubscription,
      endpoint: 'https://fcm.googleapis.com/fcm/send/renewed',
    };
    await reopened.renewSubscription(renewed);
    await eventually(async () =>
      expect(await subscriptionOf(trip.id, connection.session)).toEqual({
        ...renewed,
        participantId: kasia.id,
      }),
    );
  });

  it('registers its push subscriptions again once signed in again, as they ended with the session', async () => {
    const { croatia, deviceDb, connection, account, session, trip, kasia } = await setUp();
    await croatia.turnOnNotifications(browserSubscription);
    await croatia.sync();
    expect(await subscriptions.ofTrip(trip.id)).toHaveLength(1);

    // Signed out on the server, e.g. a sign-in on this device ended the session it had.
    await server.accounts.signOut(session);
    expect(await subscriptions.ofTrip(trip.id)).toEqual([]);

    // Signing in again reloads the app: a new run of it, with the new session.
    connection.session = (await signedInAgain(db(), account)).session;
    await createDevice(deviceDb, connection).trip(trip.id).sync();

    expect(await subscriptionOf(trip.id, connection.session)).toEqual({
      ...browserSubscription,
      participantId: kasia.id,
    });
  });

  it('keeps its Trips and queued changes when its session expires mid-outbox, and sends them once, once signed in again', async () => {
    const set = await setUp();
    const { device, deviceDb, croatia, connection, trip, kasia, ania, account, sessionId } = set;
    // Saved offline, then edited: two changes of one Expense, which go one push each.
    connection.offline = true;
    const lidl = plainExpense(kasia, [kasia, ania]);
    await croatia.saveExpense(lidl, null);
    const [asRead] = (await device.read(trip.id))!.trip!.expenses;
    await croatia.saveExpense({ ...lidl, title: 'Konzum' }, asRead!);
    connection.offline = false;

    // The first change reaches the server, but its answer is lost, and the session expires.
    connection.losePushResponses = 1;
    await croatia.sync();
    await expire(sessionId);
    await croatia.sync();

    expect(device.signedOut.value).toBe(true);
    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 2,
      trip: { expenses: [{ title: 'Konzum' }] },
    });

    // Editing still queues, while sync waits: nothing more reaches the server.
    const pushed = connection.pushes.length;
    const marek = participant('Marek');
    await croatia.addParticipant(marek);
    await croatia.sync();
    expect(connection.pushes).toHaveLength(pushed);
    expect((await device.read(trip.id))?.unsynced).toBe(3);

    // Signing in again with the same Account reloads the app: a new run of it.
    connection.session = (await signedInAgain(db(), account)).session;
    const again = createDevice(deviceDb, connection);
    await again.trip(trip.id).sync();

    expect(again.signedOut.value).toBe(false);
    expect((await again.read(trip.id))?.unsynced).toBe(0);
    expect(await revisionsOf(trip, lidl)).toEqual([
      { version: 2, title: 'Konzum', deleted: false },
      { version: 1, title: 'Lidl Rovinj', deleted: false },
    ]);
    expect((await onServer(trip, account)).participants).toContainEqual(marek);
  });

  it('leaves a Trip once its queued changes are sent, with no Notice, while its other devices get one', async () => {
    const { trip, kasia, ania, account } = await setUp();
    const anias = await joined(trip, ania);
    const laptop = newDevice((await signedInAgain(db(), anias.account)).session);
    expect(await laptop.device.fetchTrip(trip.id)).toBe('fetched');
    // Offline, Ania's phone saves an Expense, and then leaves once back online.
    anias.connection.offline = true;
    const lidl = plainExpense(ania, [kasia, ania]);
    await anias.croatia.saveExpense(lidl, null);
    anias.connection.offline = false;

    expect(await anias.croatia.leave()).toBe('left');

    expect(await anias.device.readAll()).toEqual([]);
    expect(await anias.device.unsynced()).toBe(0);
    expect(await anias.device.readNotices()).toEqual([]);
    // The Expense went first, and Ania stays, without an Account.
    const left = await onServer(trip, account);
    expect(left.expenses).toMatchObject([{ id: lidl.id, mainPayerId: ania.id }]);
    expect(left.participants).toContainEqual(ania);
    expect(left.accounts).toEqual([{ participantId: kasia.id, role: 'owner' }]);

    await laptop.device.trip(trip.id).sync();
    expect(await laptop.device.read(trip.id)).toBeUndefined();
    expect(await laptop.device.readNotices()).toMatchObject([
      { kind: 'noLongerInTrip', tripName: 'Croatia 2026', unsaved: 0 },
    ]);
  });

  it('leaves no sooner than its held changes are resolved or discarded, sending the rest first', async () => {
    const { device, croatia, trip, kasia, ania, account } = await setUp();
    const anias = await joined(trip, ania);
    const lidl = plainExpense(kasia, [kasia, ania]);
    await croatia.saveExpense(lidl, null);
    await croatia.sync();
    await anias.croatia.sync();
    const [seen] = (await anias.device.read(trip.id))!.trip!.expenses;
    // Kasia makes Lidl Rovinj "Spar" while Ania's phone, offline, makes it "Konzum" and adds
    // Marek: a Conflict once it syncs.
    const [kasiasLidl] = (await device.read(trip.id))!.trip!.expenses;
    await croatia.saveExpense({ ...lidl, title: 'Spar' }, kasiasLidl!);
    await croatia.sync();
    anias.connection.offline = true;
    await anias.croatia.saveExpense({ ...lidl, title: 'Konzum' }, seen!);
    const marek = participant('Marek');
    await anias.croatia.addParticipant(marek);
    anias.connection.offline = false;

    expect(await anias.croatia.leave()).toBe('held');

    expect(await anias.device.read(trip.id)).toMatchObject({
      unsynced: 1,
      trip: { expenses: [{ title: 'Konzum', unsynced: { status: 'conflict' } }] },
    });
    expect((await onServer(trip, account)).participants).toContainEqual(marek);
    expect(await server.members.open(trip.id, anias.account)).not.toBeNull();

    // Discarding goes with leaving: offline, it keeps the Conflict.
    anias.connection.offline = true;
    await expect(anias.croatia.leave({ discardHeld: true })).rejects.toThrow(OfflineError);
    expect(await anias.device.read(trip.id)).toMatchObject({ unsynced: 1 });
    anias.connection.offline = false;

    expect(await anias.croatia.leave({ discardHeld: true })).toBe('left');

    expect(await anias.device.readAll()).toEqual([]);
    expect(await anias.device.readNotices()).toEqual([]);
    expect((await onServer(trip, account)).expenses).toMatchObject([{ title: 'Spar' }]);
    expect(await server.members.open(trip.id, anias.account)).toBeNull();
  });

  it('keeps a Trip it could not leave: offline, or as its Owner', async () => {
    const { device, croatia, trip, kasia, ania, account } = await setUp();
    const anias = await joined(trip, ania);
    anias.connection.offline = true;
    await anias.croatia.addParticipant(participant('Marek'));

    await expect(anias.croatia.leave()).rejects.toThrow(OfflineError);
    expect(await anias.device.read(trip.id)).toMatchObject({ unsynced: 1 });
    expect(await server.members.open(trip.id, anias.account)).not.toBeNull();

    // Kasia, the Owner, hands the Trip over first.
    await expect(croatia.leave()).rejects.toThrow();
    expect(await device.read(trip.id)).toMatchObject({ you: kasia, unsynced: 0 });
    expect(await device.readNotices()).toEqual([]);
    expect((await onServer(trip, account)).accounts).toContainEqual({
      participantId: kasia.id,
      role: 'owner',
    });
  });

  it('signs out once its queued changes are sent, forgetting its Trips, Notices and Account, as its session ends with its subscriptions', async () => {
    const { device, croatia, connection, trip, kasia, ania, account, session } = await setUp();
    await croatia.turnOnNotifications(browserSubscription);
    await croatia.sync();
    expect(await subscriptions.ofTrip(trip.id)).toHaveLength(1);
    // A Trip the operator blocked leaves a Notice on My Trips.
    const { tatry } = await tatryOf(device);
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, tatry.id));
    await device.trip(tatry.id).sync();
    expect(await device.readNotices()).toHaveLength(1);
    expect(await device.readAccount()).toMatchObject({
      id: account,
      name: 'Kasia',
      provider: 'google',
    });
    // Offline, an Expense waits, and signing out with it.
    connection.offline = true;
    const lidl = plainExpense(kasia, [kasia, ania]);
    await croatia.saveExpense(lidl, null);
    await expect(device.signOut()).rejects.toThrow(OfflineError);
    expect(await device.read(trip.id)).toMatchObject({ unsynced: 1 });
    expect(await server.accounts.session(session)).not.toBeNull();
    connection.offline = false;

    expect(await device.signOut()).toBe('signedOut');

    expect(await device.readAll()).toEqual([]);
    expect(await device.unsynced()).toBe(0);
    expect(await device.readNotices()).toEqual([]);
    expect(await device.readAccount()).toBeNull();
    expect(await server.accounts.session(session)).toBeNull();
    expect(await subscriptions.ofTrip(trip.id)).toEqual([]);
    // The Expense went first, and the Trip stays in the Account.
    expect((await onServer(trip, account)).expenses).toMatchObject([{ id: lidl.id }]);
  });

  it('signs out no sooner than its held changes are resolved or discarded, sending the rest first', async () => {
    const { device, croatia, connection, trip, account, session } = await inConflict();
    const marek = participant('Marek');
    connection.offline = true;
    await croatia.addParticipant(marek);
    connection.offline = false;

    expect(await device.signOut()).toBe('held');

    expect(await device.read(trip.id)).toMatchObject({
      unsynced: 1,
      trip: { expenses: [{ title: 'Konzum', unsynced: { status: 'conflict' } }] },
    });
    expect((await onServer(trip, account)).participants).toContainEqual(marek);
    expect(await server.accounts.session(session)).not.toBeNull();

    expect(await device.signOut({ discardHeld: true })).toBe('signedOut');

    expect(await device.readAll()).toEqual([]);
    expect(await device.unsynced()).toBe(0);
    expect(await server.accounts.session(session)).toBeNull();
    expect((await onServer(trip, account)).expenses).toMatchObject([{ title: 'Spar' }]);
  });

  it('asks before another Account signing in deletes the unsent changes of the one before, and Cancel keeps them for it', async () => {
    const { deviceDb, croatia, connection, trip, kasia, ania, account } = await setUp();
    connection.offline = true;
    const lidl = plainExpense(kasia, [kasia, ania]);
    await croatia.saveExpense(lidl, null);
    await croatia.sync();

    // Tomek signs in on the phone, which opens the app again with his session.
    const tomek = await signedInAccount(db(), 'Tomek');
    const tomeks = new Connection(server, tomek.session);
    const reopened = createDevice(deviceDb, tomeks);
    expect(await reopened.checkAccount()).toEqual({
      status: 'otherAccount',
      account: expect.objectContaining({ id: tomek.accountId, name: 'Tomek' }),
    });
    expect(reopened.otherAccount.value).toMatchObject({
      previous: { id: account, name: 'Kasia' },
      next: { id: tomek.accountId, name: 'Tomek' },
      unsent: 1,
    });

    // Nothing syncs while it asks: no change goes as Tomek, and no Trip leaves the phone.
    await reopened.trip(trip.id).sync();
    await reopened.refreshTrips();
    expect({ pushes: tomeks.pushes, pulls: tomeks.pulls }).toEqual({ pushes: [], pulls: [] });
    expect(await reopened.read(trip.id)).toMatchObject({ unsynced: 1 });
    expect(await reopened.readNotices()).toEqual([]);

    await reopened.keepPreviousAccount();

    expect(reopened.otherAccount.value).toBeNull();
    expect(reopened.signedOut.value).toBe(true);
    expect(await server.accounts.session(tomek.session)).toBeNull();
    expect(await reopened.readAccount()).toMatchObject({ id: account });

    // Kasia signs in again, and the change she made sends.
    connection.offline = false;
    connection.session = (await signedInAgain(db(), account)).session;
    const kasiasAgain = createDevice(deviceDb, connection);
    await kasiasAgain.trip(trip.id).sync();
    expect(await kasiasAgain.unsynced()).toBe(0);
    expect((await onServer(trip, account)).expenses).toMatchObject([{ id: lidl.id }]);
  });

  it("deletes another Account's unsent changes once the Account signing in says to, and brings its own Trips", async () => {
    const { deviceDb, croatia, connection, trip, kasia, ania, account } = await setUp();
    connection.offline = true;
    await croatia.saveExpense(plainExpense(kasia, [kasia, ania]), null);
    const tomek = await signedInAccount(db(), 'Tomek');
    const { tatry } = await tatryOf(newDevice(tomek.session).device);

    const tomeks = new Connection(server, tomek.session);
    const reopened = createDevice(deviceDb, tomeks);
    expect(await reopened.checkAccount()).toMatchObject({ status: 'otherAccount' });

    await reopened.continueAsOtherAccount();
    await reopened.refreshTrips();

    expect(reopened.otherAccount.value).toBeNull();
    expect(await reopened.readAll()).toMatchObject([{ id: tatry.id, unsynced: 0 }]);
    expect(await reopened.readNotices()).toEqual([]);
    expect(await reopened.readAccount()).toMatchObject({ id: tomek.accountId, name: 'Tomek' });
    expect((await onServer(trip, account)).expenses).toEqual([]);
  });

  it('clears the Trips of another Account without asking when none of its changes is unsent', async () => {
    const { deviceDb, trip } = await setUp();
    const tomek = await signedInAccount(db(), 'Tomek');
    const { tatry } = await tatryOf(newDevice(tomek.session).device);

    const reopened = createDevice(deviceDb, new Connection(server, tomek.session));
    await reopened.refreshTrips();

    expect(reopened.otherAccount.value).toBeNull();
    expect(await reopened.read(trip.id)).toBeUndefined();
    expect(await reopened.readAll()).toMatchObject([{ id: tatry.id }]);
    expect(await reopened.readNotices()).toEqual([]);
    expect(await reopened.readAccount()).toMatchObject({ id: tomek.accountId });
  });
});
