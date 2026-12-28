import {
  NO_SUCH_TRIP,
  joinResponseSchema,
  meResponseSchema,
  myTripsResponseSchema,
  pullResponseSchema,
  pushResponseSchema,
  rateLookupSchema,
  reminderRefusalSchema,
  reminderStatusSchema,
  revisionsResponseSchema,
} from '@osi/owe-yeah-domain';
import { z } from 'zod';
import { DeviceDb } from '~/sync/db';
import { createDevice, OfflineError, SignedOutError } from '~/sync/device';
import type { Device, Transport } from '~/sync/device';

/** The body of the server's own 404 for a Trip the Account isn't in (`NO_SUCH_TRIP`). */
const noSuchTripSchema = z.object({ statusMessage: z.literal(NO_SUCH_TRIP) });

/**
 * Whether the server itself says the Account is in no such Trip, which makes the device delete
 * it: a 404 from something in front of the server is an error like any other.
 */
function notInTrip(response: { status: number; _data?: unknown }): boolean {
  return response.status === 404 && noSuchTripSchema.safeParse(response._data).success;
}

/** Rejects with an `OfflineError`: the fetch itself failed, as no answer came back. */
function offline(): never {
  throw new OfflineError();
}

/**
 * The sync API over `syncApi`. Answers are checked before they reach the device store. Every
 * call carries the session cookie, as any request of the app does: the server takes the
 * signed-in Account from it (ADR 0007).
 */
export function createHttpTransport(): Transport {
  return {
    async push(tripId, request) {
      const response = await syncApi
        .raw(`/api/trips/${tripId}/push`, {
          method: 'POST',
          body: request,
          ignoreResponseError: true,
        })
        .catch(offline);
      if (response.status === 401) {
        throw new SignedOutError();
      }
      if (notInTrip(response)) {
        return 'notInTrip';
      }
      if (!response.ok) {
        throw new Error(`Push failed with ${response.status}`);
      }
      return pushResponseSchema.parse(response._data);
    },
    async pull(tripId, since) {
      const response = await syncApi
        .raw(`/api/trips/${tripId}`, {
          query: since === undefined ? {} : { since },
          ignoreResponseError: true,
        })
        .catch(offline);
      if (response.status === 401) {
        throw new SignedOutError();
      }
      if (notInTrip(response)) {
        return 'notInTrip';
      }
      if (!response.ok) {
        throw new Error(`Pull failed with ${response.status}`);
      }
      return pullResponseSchema.parse(response._data);
    },
    async myTrips() {
      const response = await syncApi
        // A connection that hangs counts as none, so the next refresh isn't stuck behind it.
        .raw('/api/trips', { ignoreResponseError: true, timeout: 15_000 })
        .catch(offline);
      if (response.status === 401) {
        throw new SignedOutError();
      }
      if (!response.ok) {
        throw new Error(`My Trips failed with ${response.status}`);
      }
      return myTripsResponseSchema.parse(response._data);
    },
    async joinInvitation(invitationId) {
      const response = await syncApi(`/api/me/invitations/${invitationId}/join`, {
        method: 'POST',
      });
      return joinResponseSchema.parse(response);
    },
    async declineInvitation(invitationId) {
      await syncApi(`/api/me/invitations/${invitationId}`, { method: 'DELETE' });
    },
    async lookupRate(tripId, from, date) {
      const response = await syncApi(`/api/trips/${tripId}/rates`, { query: { from, date } });
      return rateLookupSchema.parse(response);
    },
    async revisions(tripId, expenseId) {
      const response = await syncApi(`/api/trips/${tripId}/expenses/${expenseId}/revisions`);
      return revisionsResponseSchema.parse(response).revisions;
    },
    async subscribe(tripId, subscription) {
      await syncApi(`/api/trips/${tripId}/subscription`, {
        method: 'PUT',
        body: subscription,
      });
    },
    async unsubscribe(tripId) {
      const response = await syncApi.raw(`/api/trips/${tripId}/subscription`, {
        method: 'DELETE',
        ignoreResponseError: true,
      });
      if (!response.ok && response.status !== 404) {
        throw new Error(`Unsubscribe failed with ${response.status}`);
      }
    },
    async reminderStatus(tripId) {
      const response = await syncApi(`/api/trips/${tripId}/reminders`);
      return reminderStatusSchema.parse(response);
    },
    async remind(tripId, request) {
      const response = await syncApi.raw(`/api/trips/${tripId}/reminders`, {
        method: 'POST',
        body: request,
        ignoreResponseError: true,
      });
      if (response.ok) {
        return 'sent';
      }
      // Only the server's own refusals name one (`server/notifications/reminders.ts`): a WAF block or a
      // rate limit in front of it answers 403 or 429 too, and is no refusal.
      const refusal = reminderRefusalSchema.safeParse(response._data);
      if (!refusal.success) {
        throw new Error(`Reminder failed with ${response.status}`);
      }
      return refusal.data.refused;
    },
    async leave(tripId, you) {
      await syncApi(`/api/trips/${tripId}/accounts/${you}`, { method: 'DELETE' });
    },
    async me() {
      const response = await syncApi
        // A connection that hangs counts as none, so a first open isn't blank for minutes.
        .raw('/api/me', { ignoreResponseError: true, timeout: 10_000 })
        .catch(offline);
      if (response.status === 401) {
        throw new SignedOutError();
      }
      if (!response.ok) {
        throw new Error(`Who is signed in failed with ${response.status}`);
      }
      return meResponseSchema.parse(response._data);
    },
    async signOut() {
      await syncApi('/api/session', { method: 'DELETE' });
    },
  };
}

let device: Device | undefined;

/** The device's Trips, outbox and sync, shared by the whole app (see `createDevice`). */
export function useDevice(): Device {
  if (!device) {
    // The random device id that named push subscriptions before they were the session's.
    localStorage.removeItem('owe-yeah:device-id');
    device = createDevice(new DeviceDb(), createHttpTransport());
  }
  return device;
}
