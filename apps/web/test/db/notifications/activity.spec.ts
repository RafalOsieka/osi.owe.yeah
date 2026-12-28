import type {
  Expense,
  PushKeys,
  RevisionKind,
  SyncChange,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { generateVAPIDKeys } from 'web-push';
import { createNotifications } from '../../../server/notifications/activity';
import { createSubscriptions } from '../../../server/notifications/subscriptions';
import type { Subscriptions } from '../../../server/notifications/subscriptions';
import { createTripMembers } from '../../../server/trip/members';
import { createRates } from '../../../server/trip/rates';
import { createTripStore } from '../../../server/trip/store';
import { createTripSync } from '../../../server/trip/sync';
import type { Notifier, TripSync } from '../../../server/trip/sync';
import { describeWithDocker } from '../../e2e/harness/postgres';
import { startPushService } from '../../e2e/harness/push-service';
import {
  change,
  creation,
  deletion,
  newTrip,
  participant,
  plainExpense,
} from '../../e2e/harness/trip-builders';
import { join, signedInAccount, signedInAgain, useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

// The push services devices subscribe with.
const pushService = await startPushService();
afterAll(pushService.close);

/** What the latest change did, as a notification tells it. */
type Latest = { author: string | null; action: RevisionKind; paid: string; share: string };

/** What a device is sent about one change, as the only one or the latest of `count`. */
function activity(trip: TripWithParticipants, expense: Expense, latest: Latest, count = 1) {
  return {
    kind: 'activity',
    tripId: trip.id,
    tripName: trip.name,
    currency: trip.currency,
    count,
    latest: { expenseId: expense.id, title: expense.title, ...latest },
  };
}

describeDb('Notifications', () => {
  const db = useMigratedDatabase();
  // The Notifications under way, so a test can wait for them all to be sent.
  const sending: Array<Promise<void>> = [];
  const vapid = { ...generateVAPIDKeys(), subject: 'mailto:test@example.com' };
  let sync: TripSync;
  // What the tests register devices with: at any endpoint, as the plain http stand-in needs.
  let registering: Subscriptions;

  /**
   * The Trip sync with Notifications, sent to any endpoint, as the plain http stand-in needs,
   * or only to known push services, as in production.
   */
  function syncWith(anyEndpoint: boolean): TripSync {
    const store = createTripStore(db());
    const rates = createRates(db(), 'http://127.0.0.1:9');
    const sendingTo = createSubscriptions(db(), { anyEndpoint });
    const notifications = createNotifications(store, rates, sendingTo, vapid);
    const notifier: Notifier = {
      notifyAffected(tripId, applied) {
        const sent = notifications.notifyAffected(tripId, applied);
        sending.push(sent);
        return sent;
      },
    };
    return createTripSync(db(), rates, notifier);
  }

  beforeAll(() => {
    sync = syncWith(true);
    registering = createSubscriptions(db(), { anyEndpoint: true });
  });

  /**
   * Pushes changes as the Account `account`, as the push route does, then waits until every
   * device they concern has been sent its Notification.
   */
  async function push(
    tripId: string,
    account: string,
    ...changes: Array<SyncChange>
  ): Promise<void> {
    const envelope = { changes };
    const membership = await createTripMembers(db()).openForPush(tripId, account, envelope);
    if (!membership || membership === 'tooManyTrips') {
      throw new Error(`The push was refused: ${membership}`);
    }
    await sync.push(membership.trip.id, membership.you, envelope);
    await Promise.all(sending.splice(0));
  }

  /**
   * Subscribes the device signed in with the session `device` to the Trip's Notifications, at
   * the stand-in under the session's id, with keys the stand-in decrypts with, or with `keys`.
   */
  async function subscribe(tripId: string, device: string, keys?: PushKeys): Promise<void> {
    const subscription = pushService.subscription(device);
    const request = { ...subscription, keys: keys ?? subscription.keys };
    expect(await registering.register(tripId, device, request)).toBe('registered');
  }

  /** Another device of the Account `accountId`, signed in on it: its session's id. */
  async function anotherDevice(accountId: string): Promise<string> {
    return (await signedInAgain(db(), accountId)).sessionId;
  }

  /**
   * A Trip with Kasia, Ania and Ola, created by Kasia's Account, which Ania's and Ola's have
   * joined, with a device of each of them subscribed: its session's id.
   */
  async function subscribedTrip() {
    const kasia = participant('Kasia');
    const ania = participant('Ania');
    const ola = participant('Ola');
    const trip = newTrip('Croatia 2026', [kasia, ania, ola]);
    const kasias = await signedInAccount(db(), 'Kasia');
    await push(trip.id, kasias.accountId, ...creation(trip));
    const anias = await signedInAccount(db(), 'Ania');
    await join(db(), anias.accountId, ania.id);
    const olas = await signedInAccount(db(), 'Ola');
    await join(db(), olas.accountId, ola.id);
    const devices = { kasia: kasias.sessionId, ania: anias.sessionId, ola: olas.sessionId };
    for (const device of Object.values(devices)) {
      await subscribe(trip.id, device);
    }
    return {
      trip,
      kasias: kasias.accountId,
      anias: anias.accountId,
      olas: olas.accountId,
      kasia,
      ania,
      ola,
      devices,
    };
  }

  it("tells the devices of the Participants a change affects what it did, but not the author's", async () => {
    const { trip, kasias, anias, kasia, ania, devices } = await subscribedTrip();
    // 30.00 EUR paid by Kasia for herself and Ania; Ola is not in it.
    const lidl = plainExpense(kasia, [kasia, ania], { unitPrice: 3000 });

    await push(trip.id, kasias, change(lidl));

    const added: Latest = { author: 'Kasia', action: 'added', paid: '0.00', share: '15.00' };
    expect(pushService.payloadsOf(devices.ania)).toEqual([activity(trip, lidl, added)]);
    expect(pushService.payloadsOf(devices.ola)).toEqual([]);
    expect(pushService.payloadsOf(devices.kasia)).toEqual([]);

    // Ania deletes it: Kasia hears what she paid and her share are taken back.
    await push(trip.id, anias, deletion(lidl, 1));

    const deleted: Latest = { author: 'Ania', action: 'deleted', paid: '-30.00', share: '-15.00' };
    expect(pushService.payloadsOf(devices.kasia)).toEqual([activity(trip, lidl, deleted)]);
    expect(pushService.payloadsOf(devices.ania)).toHaveLength(1);
  });

  it('says an Expense was edited, or restored once deleted', async () => {
    const { trip, kasias, anias, kasia, ania, devices } = await subscribedTrip();
    const lidl = plainExpense(kasia, [kasia, ania], { unitPrice: 3000 });
    await push(trip.id, kasias, change(lidl));

    const dearer = { ...lidl, lineItems: [{ ...lidl.lineItems[0]!, unitPrice: 4000 }] };
    await push(trip.id, anias, change(dearer, 1));
    await push(trip.id, anias, deletion(dearer, 2));
    await push(trip.id, anias, change(dearer, 3));

    expect(pushService.payloadsOf(devices.kasia)).toEqual([
      activity(trip, dearer, { author: 'Ania', action: 'edited', paid: '10.00', share: '5.00' }),
      activity(trip, dearer, {
        author: 'Ania',
        action: 'deleted',
        paid: '-40.00',
        share: '-20.00',
      }),
      activity(trip, dearer, { author: 'Ania', action: 'restored', paid: '40.00', share: '20.00' }),
    ]);
  });

  it('sends one Notification per device for a push, about the latest change in it', async () => {
    const { trip, kasias, kasia, ola, devices } = await subscribedTrip();
    const first = plainExpense(kasia, [ola]);
    const second = { ...plainExpense(kasia, [kasia, ola]), title: 'Konzum' };

    await push(trip.id, kasias, change(first), change(second));

    const latest: Latest = { author: 'Kasia', action: 'added', paid: '0.00', share: '12.25' };
    expect(pushService.payloadsOf(devices.ola)).toEqual([activity(trip, second, latest, 2)]);
  });

  it('tells every device an Account subscribed on, and none of the Account that made the change', async () => {
    const { trip, kasias, anias, kasia, ania, devices } = await subscribedTrip();
    const kasiasLaptop = await anotherDevice(kasias);
    const aniasLaptop = await anotherDevice(anias);
    await subscribe(trip.id, kasiasLaptop);
    await subscribe(trip.id, aniasLaptop);
    const lidl = plainExpense(kasia, [kasia, ania]);

    await push(trip.id, kasias, change(lidl));

    const added: Latest = { author: 'Kasia', action: 'added', paid: '0.00', share: '12.25' };
    expect(pushService.payloadsOf(devices.ania)).toEqual([activity(trip, lidl, added)]);
    expect(pushService.payloadsOf(aniasLaptop)).toEqual([activity(trip, lidl, added)]);
    expect(pushService.payloadsOf(devices.kasia)).toEqual([]);
    expect(pushService.payloadsOf(kasiasLaptop)).toEqual([]);
  });

  it('sends at most 10 Notifications at a time, and all of them in the end', async () => {
    const { trip, kasias, anias, kasia, ania, devices } = await subscribedTrip();
    const more = await Promise.all(Array.from({ length: 24 }, () => anotherDevice(anias)));
    for (const device of more) {
      await subscribe(trip.id, device);
    }
    pushService.answerAfter(50);
    onTestFinished(() => pushService.answerAfter(0));
    pushService.mostAtOnce();

    await push(trip.id, kasias, change(plainExpense(kasia, [kasia, ania])));

    expect(pushService.mostAtOnce()).toBeLessThanOrEqual(10);
    for (const device of [devices.ania, ...more]) {
      expect(pushService.payloadsOf(device)).toHaveLength(1);
    }
  });

  it('prunes a subscription its push service says is gone', async () => {
    const { trip, kasias, kasia, ania, ola, devices } = await subscribedTrip();
    pushService.gone(devices.ania);
    await push(trip.id, kasias, change(plainExpense(kasia, [ania, ola])));

    await push(trip.id, kasias, change(plainExpense(kasia, [ania, ola])));

    expect(pushService.payloadsOf(devices.ania)).toHaveLength(1);
    expect(pushService.payloadsOf(devices.ola)).toHaveLength(2);
  });

  it('warns about a stored subscription its keys cannot encrypt for, and prunes it', async () => {
    const { trip, kasias, olas, kasia, ania, ola, devices } = await subscribedTrip();
    // Stored before registration checked the keys' lengths, which its request schema does.
    await subscribe(trip.id, devices.ania, { p256dh: 'p256dh', auth: 'auth' });
    // Of the right length, but no point on the curve: registration takes it.
    const offCurve = await anotherDevice(olas);
    const { auth } = pushService.subscription(offCurve).keys;
    await subscribe(trip.id, offCurve, {
      p256dh: Buffer.alloc(65).toString('base64url'),
      auth,
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());

    await push(trip.id, kasias, change(plainExpense(kasia, [ania, ola])));
    await push(trip.id, kasias, change(plainExpense(kasia, [ania, ola])));

    expect(warn).toHaveBeenCalledTimes(2);
    expect(pushService.payloadsOf(devices.ola)).toHaveLength(2);
    const left = await registering.ofTrip(trip.id);
    expect(left.map(({ sessionId }) => sessionId).toSorted()).toEqual(
      [devices.kasia, devices.ola].toSorted(),
    );
  });

  it('sends nothing to an endpoint off the known push services', async () => {
    sync = syncWith(false);
    onTestFinished(() => {
      sync = syncWith(true);
    });
    const { trip, kasias, kasia, ania, ola, devices } = await subscribedTrip();

    await push(trip.id, kasias, change(plainExpense(kasia, [ania, ola])));

    expect(pushService.payloadsOf(devices.ania)).toEqual([]);
    expect(pushService.payloadsOf(devices.ola)).toEqual([]);
  });

  it("doesn't follow a push service's redirect, nor prune the subscription for it", async () => {
    const { trip, kasias, kasia, ania, ola, devices } = await subscribedTrip();
    // Followed, the redirect would end at an endpoint that is gone, and prune Ania's.
    const elsewhere = uuidv7();
    pushService.gone(elsewhere);
    pushService.redirect(devices.ania, elsewhere);
    await push(trip.id, kasias, change(plainExpense(kasia, [ania, ola])));

    await push(trip.id, kasias, change(plainExpense(kasia, [ania, ola])));

    expect(pushService.payloadsOf(devices.ania)).toHaveLength(2);
  });
});
