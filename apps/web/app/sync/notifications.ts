import type { BrowserSubscription, DeviceDb, DeviceNotifications } from './db';
import type { Transport } from './device';

/**
 * The device's Notification subscriptions (#41): what each Trip wants on this device against
 * what the server has for its session, kept in the same device store as the Trips. Internal
 * to the device: sync reconciles a Trip at the end of each run, as a Trip created offline
 * exists on the server only after its push.
 */
export function createNotifications(
  db: DeviceDb,
  transport: Pick<Transport, 'subscribe' | 'unsubscribe'>,
) {
  // The Trips whose push subscription the server took during this run of the app.
  const subscribedThisRun = new Set<string>();

  /** Changes a Trip's notifications on this device: turned on or off, registered. */
  async function set(tripId: string, change: Partial<DeviceNotifications>): Promise<void> {
    await db.transaction('rw', db.trips, async () => {
      const device = await db.trips.get(tripId);
      if (!device) {
        return;
      }
      await db.trips.update(tripId, { notifications: { ...device.notifications, ...change } });
    });
  }

  /**
   * Takes the browser's push subscription as it is now, e.g. renewed by the browser, for every
   * Trip with notifications on. Resolves to the Trips it changed, which need a sync.
   */
  async function renew(subscription: BrowserSubscription): Promise<Array<string>> {
    return db.transaction('rw', db.trips, async () => {
      const ids: Array<string> = [];
      for (const device of await db.trips.toArray()) {
        const kept = device.notifications.subscription;
        if (!kept || kept.endpoint === subscription.endpoint) {
          continue;
        }
        await db.trips.update(device.id, {
          notifications: { ...device.notifications, subscription },
        });
        ids.push(device.id);
      }
      return ids;
    });
  }

  /**
   * Gives the server the push subscription the Trip should have on this device, if it has
   * not got it: the browser's while notifications are on, which the server keeps for you;
   * otherwise none. Sent again once per run of the app, as the server drops a subscription
   * whose push service says it is gone, and one whose session ended: signing in again starts a
   * new run. Rejects when the server can't be reached; the next sync tries again.
   */
  async function reconcile(tripId: string): Promise<void> {
    const device = await db.trips.get(tripId);
    if (!device) {
      return;
    }
    const { subscription, registered } = device.notifications;
    const wanted = subscription && { endpoint: subscription.endpoint };
    const same = wanted?.endpoint === registered?.endpoint;
    if (same && (!wanted || subscribedThisRun.has(tripId))) {
      return;
    }
    if (subscription) {
      await transport.subscribe(tripId, subscription);
      subscribedThisRun.add(tripId);
    } else {
      await transport.unsubscribe(tripId);
    }
    // What the server has now: a change made meanwhile is sent on the next sync.
    await set(tripId, { registered: wanted });
  }

  return { set, renew, reconcile };
}
