import { randomBytes } from 'node:crypto';
import type { SubscriptionRequest } from '@osi/owe-yeah-domain';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createAccounts } from '../../../server/accounts/accounts';
import { notificationSubscriptions, participants, trips } from '../../../server/db/schema';
import { createSubscriptions } from '../../../server/notifications/subscriptions';
import { describeWithDocker } from '../../e2e/harness/postgres';
import { signedInAccount, signedInAgain, useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

const DAY = 24 * 60 * 60 * 1000;

/** `device`'s push subscription at Chrome's push service. */
function registration(device: string): SubscriptionRequest {
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${device}`,
    keys: {
      p256dh: randomBytes(65).toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  };
}

describeDb('Notification subscriptions', () => {
  const db = useMigratedDatabase();

  /**
   * A stored Trip with Kasia and Ania, each an Account signed in on a phone: the Trip's id, the
   * Participants' ids, and the phones' sign-ins.
   */
  async function storedTrip() {
    const tripId = uuidv7();
    const [kasia, ania] = [uuidv7(), uuidv7()];
    const kasiasPhone = await signedInAccount(db(), 'Kasia');
    const aniasPhone = await signedInAccount(db(), 'Ania');
    await db().insert(trips).values({ id: tripId, name: 'Croatia 2026', currency: 'EUR' });
    await db()
      .insert(participants)
      .values([
        { id: kasia, name: 'Kasia', tripId, accountId: kasiasPhone.accountId },
        { id: ania, name: 'Ania', tripId, accountId: aniasPhone.accountId },
      ]);
    return { tripId, kasia, ania, kasiasPhone, aniasPhone };
  }

  /** The sessions whose subscription to the Trip is kept, whether it reaches anyone or not. */
  async function keptFor(tripId: string): Promise<Array<string>> {
    const kept = await db()
      .select({ sessionId: notificationSubscriptions.sessionId })
      .from(notificationSubscriptions)
      .where(eq(notificationSubscriptions.tripId, tripId));
    return kept.map(({ sessionId }) => sessionId).toSorted();
  }

  it('takes at most 200 in a Trip, from sessions registering at once too, and still replaces one it has', async () => {
    const subscriptions = createSubscriptions(db(), { anyEndpoint: false });
    const { tripId, kasiasPhone } = await storedTrip();
    const devices = await Promise.all(
      Array.from({ length: 201 }, () => signedInAgain(db(), kasiasPhone.accountId)),
    );

    const registered = await Promise.all(
      devices.map(({ sessionId }) =>
        subscriptions.register(tripId, sessionId, registration(sessionId)),
      ),
    );

    expect(registered.filter((answer) => answer === 'registered')).toHaveLength(200);
    expect(registered.filter((answer) => answer === 'tripFull')).toHaveLength(1);
    const device = devices.find((_, index) => registered[index] === 'registered');
    if (!device) {
      throw new Error('No device was registered');
    }
    expect(await subscriptions.register(tripId, device.sessionId, registration('renewed'))).toBe(
      'registered',
    );
    expect(await subscriptions.ofTrip(tripId)).toHaveLength(200);
  });

  it("keeps one per session, for its Account's Participant, which only that session replaces or removes", async () => {
    const subscriptions = createSubscriptions(db(), { anyEndpoint: false });
    const { tripId, kasia, ania, kasiasPhone, aniasPhone } = await storedTrip();
    const kasiasLaptop = await signedInAgain(db(), kasiasPhone.accountId);
    const anias = registration('anias-phone');
    await subscriptions.register(tripId, kasiasPhone.sessionId, registration('kasias-phone'));
    await subscriptions.register(tripId, kasiasLaptop.sessionId, registration('kasias-laptop'));
    await subscriptions.register(tripId, aniasPhone.sessionId, anias);

    const renewed = registration('kasias-phone-renewed');
    await subscriptions.register(tripId, kasiasPhone.sessionId, renewed);

    expect((await subscriptions.reachable(tripId)).toSorted()).toEqual([kasia, ania].toSorted());
    expect(await subscriptions.ofParticipant(tripId, kasia)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sessionId: kasiasPhone.sessionId, ...renewed.keys }),
        expect.objectContaining({ sessionId: kasiasLaptop.sessionId }),
      ]),
    );
    expect(await subscriptions.ofParticipant(tripId, ania)).toEqual([
      expect.objectContaining({ participantId: ania, endpoint: anias.endpoint, ...anias.keys }),
    ]);

    await subscriptions.remove(tripId, kasiasPhone.sessionId);

    const left = await subscriptions.ofTrip(tripId);
    expect(left.map(({ sessionId }) => sessionId).toSorted()).toEqual(
      [kasiasLaptop.sessionId, aniasPhone.sessionId].toSorted(),
    );
  });

  it('goes with its session: signed out, or once expired, reaching no one and then purged', async () => {
    const start = new Date('2026-07-01T10:00:00Z').getTime();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    onTestFinished(() => void vi.useRealTimers());
    const subscriptions = createSubscriptions(db(), { anyEndpoint: false });
    const accounts = createAccounts(db());
    const { tripId, kasiasPhone, aniasPhone } = await storedTrip();
    const kasiasLaptop = await signedInAgain(db(), kasiasPhone.accountId);
    for (const { sessionId } of [kasiasPhone, kasiasLaptop, aniasPhone]) {
      await subscriptions.register(tripId, sessionId, registration(sessionId));
    }

    await accounts.signOut(kasiasPhone.session);
    expect(await keptFor(tripId)).toEqual(
      [kasiasLaptop.sessionId, aniasPhone.sessionId].toSorted(),
    );

    // Ania's phone syncs a day later, so it lasts a day longer than Kasia's laptop.
    vi.setSystemTime(start + DAY);
    await accounts.session(aniasPhone.session);
    vi.setSystemTime(start + 180 * DAY);
    // Expired, the laptop's reaches no one while it waits for the purge.
    const reaching = await subscriptions.ofTrip(tripId);
    expect(reaching.map(({ sessionId }) => sessionId)).toEqual([aniasPhone.sessionId]);
    expect(await keptFor(tripId)).toHaveLength(2);

    await accounts.purgeExpiredSessions();
    expect(await keptFor(tripId)).toEqual([aniasPhone.sessionId]);
  });

  it('takes an endpoint only at a known push service, unless it takes any', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const { tripId, kasiasPhone } = await storedTrip();
    const { sessionId } = kasiasPhone;
    const elsewhere = { ...registration(sessionId), endpoint: 'https://example.com/push' };

    const onlyKnown = createSubscriptions(db(), { anyEndpoint: false });
    expect(await onlyKnown.register(tripId, sessionId, elsewhere)).toBe('unknownPushService');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('example.com'));
    expect(await onlyKnown.ofTrip(tripId)).toEqual([]);

    const any = createSubscriptions(db(), { anyEndpoint: true });
    expect(await any.register(tripId, sessionId, elsewhere)).toBe('registered');
  });
});
