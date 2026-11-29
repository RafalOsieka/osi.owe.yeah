import {
  pullResponseSchema,
  pushResponseSchema,
  rateLookupSchema,
  reminderRefusalSchema,
  reminderStatusSchema,
  revisionsResponseSchema,
  TRIP_TOKEN_HEADER,
} from '@osi/owe-yeah-domain';
import { DeviceDb } from '~/sync/db';
import {
  createDevice,
  OfflineError,
  type Device,
  type Transport,
  type TokenLookup,
} from '~/sync/device';

/** Rejects with an `OfflineError`: the fetch itself failed, as no answer came back. */
function offline(): never {
  throw new OfflineError();
}

/**
 * The sync API over `syncApi`. Answers are checked before they reach the device store. The one
 * device code that sends a credential: each call carries its Trip's token from `tokenOf` in the
 * `x-trip-token` header (ADR 0001), or no header when the device has none.
 */
export function createHttpTransport(tokenOf: TokenLookup): Transport {
  async function credential(tripId: string): Promise<Record<string, string>> {
    const token = await tokenOf(tripId);
    return token === undefined ? {} : { [TRIP_TOKEN_HEADER]: token };
  }

  return {
    async push(tripId, request) {
      const response = await syncApi
        .raw(`/api/trips/${tripId}/push`, {
          method: 'POST',
          headers: await credential(tripId),
          body: request,
          ignoreResponseError: true,
        })
        .catch(offline);
      if (!response.ok) throw new Error(`Push failed with ${response.status}`);
      return pushResponseSchema.parse(response._data);
    },
    async pull(tripId, since) {
      const response = await syncApi
        .raw(`/api/trips/${tripId}`, {
          headers: await credential(tripId),
          query: since === undefined ? {} : { since },
          ignoreResponseError: true,
        })
        .catch(offline);
      if (response.status === 401) return 'invalidLink';
      if (!response.ok) throw new Error(`Pull failed with ${response.status}`);
      return pullResponseSchema.parse(response._data);
    },
    async lookupRate(tripId, from, date) {
      const response = await syncApi(`/api/trips/${tripId}/rates`, {
        headers: await credential(tripId),
        query: { from, date },
      });
      return rateLookupSchema.parse(response);
    },
    async revisions(tripId, expenseId) {
      const response = await syncApi(`/api/trips/${tripId}/expenses/${expenseId}/revisions`, {
        headers: await credential(tripId),
      });
      return revisionsResponseSchema.parse(response).revisions;
    },
    async subscribe(tripId, deviceId, request) {
      await syncApi(`/api/trips/${tripId}/subscriptions/${deviceId}`, {
        method: 'PUT',
        headers: await credential(tripId),
        body: request,
      });
    },
    async unsubscribe(tripId, deviceId) {
      const response = await syncApi.raw(`/api/trips/${tripId}/subscriptions/${deviceId}`, {
        method: 'DELETE',
        headers: await credential(tripId),
        ignoreResponseError: true,
      });
      if (!response.ok && response.status !== 401) {
        throw new Error(`Unsubscribe failed with ${response.status}`);
      }
    },
    async reminderStatus(tripId) {
      const response = await syncApi(`/api/trips/${tripId}/reminders`, {
        headers: await credential(tripId),
      });
      return reminderStatusSchema.parse(response);
    },
    async remind(tripId, request) {
      const response = await syncApi.raw(`/api/trips/${tripId}/reminders`, {
        method: 'POST',
        headers: await credential(tripId),
        body: request,
        ignoreResponseError: true,
      });
      if (response.ok) return 'sent';
      // Only the server's own refusals name one (`server/notifications/reminders.ts`): a WAF block or a
      // rate limit in front of it answers 403 or 429 too, and is no refusal.
      const refusal = reminderRefusalSchema.safeParse(response._data);
      if (!refusal.success) throw new Error(`Reminder failed with ${response.status}`);
      return refusal.data.refused;
    },
  };
}

const DEVICE_ID_KEY = 'owe-yeah:device-id';

/** This device's opaque id, made once and sent with every change for display only. */
function deviceId(): string {
  const known = localStorage.getItem(DEVICE_ID_KEY);
  if (known) return known;
  const created = crypto.randomUUID();
  localStorage.setItem(DEVICE_ID_KEY, created);
  return created;
}

let device: Device | undefined;

/** The device's Trips, outbox and sync, shared by the whole app (see `createDevice`). */
export function useDevice(): Device {
  device ??= createDevice(new DeviceDb(), createHttpTransport, deviceId());
  return device;
}
