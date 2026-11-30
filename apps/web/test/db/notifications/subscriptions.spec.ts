import { randomBytes } from 'node:crypto';
import type { SubscriptionRequest } from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';
import { expect, it, onTestFinished, vi } from 'vitest';
import { participants, trips } from '../../../server/db/schema';
import { createSubscriptions } from '../../../server/notifications/subscriptions';
import { describeWithDocker } from '../../e2e/harness/postgres';
import { useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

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

  /** A stored Trip with Kasia and Ania: its id, and theirs. */
  async function storedTrip() {
    const tripId = uuidv7();
    const [kasia, ania] = [uuidv7(), uuidv7()];
    await db().insert(trips).values({ id: tripId, name: 'Croatia 2026', currency: 'EUR' });
    await db()
      .insert(participants)
      .values([
        { id: kasia, name: 'Kasia', tripId },
        { id: ania, name: 'Ania', tripId },
      ]);
    return { tripId, kasia, ania };
  }

  it('takes at most 200 in a Trip, from devices registering at once too, and still replaces one it has', async () => {
    const subscriptions = createSubscriptions(db(), { anyEndpoint: false });
    const { tripId, kasia, ania } = await storedTrip();
    const devices = Array.from({ length: 201 }, () => uuidv7());

    const registered = await Promise.all(
      devices.map((device) => subscriptions.register(tripId, device, kasia, registration(device))),
    );

    expect(registered.filter((answer) => answer === 'registered')).toHaveLength(200);
    expect(registered.filter((answer) => answer === 'tripFull')).toHaveLength(1);
    // A device it has is registered again, by Ania's Account now.
    const device = devices.find((_, index) => registered[index] === 'registered');
    if (!device) throw new Error('No device was registered');
    expect(await subscriptions.register(tripId, device, ania, registration(device))).toBe(
      'registered',
    );
    expect(await subscriptions.ofParticipant(tripId, ania)).toHaveLength(1);
    expect(await subscriptions.ofTrip(tripId)).toHaveLength(200);
  });

  it("replaces a device's subscription when it registers again, for whoever registers it, and forgets it once removed", async () => {
    const subscriptions = createSubscriptions(db(), { anyEndpoint: false });
    const { tripId, kasia, ania } = await storedTrip();
    const [kasias, anias] = [uuidv7(), uuidv7()];
    await subscriptions.register(tripId, kasias, kasia, registration(kasias));
    await subscriptions.register(tripId, anias, ania, registration(anias));

    // Ania's device, signed in with Kasia's Account now.
    const renewed = registration(anias);
    await subscriptions.register(tripId, anias, kasia, renewed);

    expect(await subscriptions.reachable(tripId)).toEqual([kasia]);
    expect(await subscriptions.ofParticipant(tripId, kasia)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ deviceId: anias, endpoint: renewed.endpoint, ...renewed.keys }),
      ]),
    );
    expect(await subscriptions.ofParticipant(tripId, ania)).toEqual([]);

    await subscriptions.remove(tripId, anias);

    const left = await subscriptions.ofParticipant(tripId, kasia);
    expect(left.map(({ deviceId }) => deviceId)).toEqual([kasias]);
  });

  it('takes an endpoint only at a known push service, unless it takes any', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const { tripId, kasia } = await storedTrip();
    const device = uuidv7();
    const elsewhere = { ...registration(device), endpoint: 'https://example.com/push' };

    const onlyKnown = createSubscriptions(db(), { anyEndpoint: false });
    expect(await onlyKnown.register(tripId, device, kasia, elsewhere)).toBe('unknownPushService');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('example.com'));
    expect(await onlyKnown.ofTrip(tripId)).toEqual([]);

    const any = createSubscriptions(db(), { anyEndpoint: true });
    expect(await any.register(tripId, device, kasia, elsewhere)).toBe('registered');
  });
});
