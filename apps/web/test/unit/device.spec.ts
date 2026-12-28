import 'fake-indexeddb/auto';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { DeviceDb } from '../../app/sync/db';
import { createDevice, OfflineError } from '../../app/sync/device';
import type { Transport } from '../../app/sync/device';
import { newTrip, participant, plainExpense } from '../e2e/harness/trip-builders';

// The device's sync is tested against the real Trip sync (`test/db/device`, ADR 0004); these
// tests never reach a server, as with no signal at all.
const noSignal = () => Promise.reject(new OfflineError());
const unreachable: Transport = {
  push: noSignal,
  pull: noSignal,
  myTrips: noSignal,
  joinInvitation: noSignal,
  declineInvitation: noSignal,
  lookupRate: noSignal,
  revisions: noSignal,
  subscribe: noSignal,
  unsubscribe: noSignal,
  reminderStatus: noSignal,
  remind: noSignal,
  leave: noSignal,
  me: noSignal,
  signOut: noSignal,
};

const kasia = participant('Kasia');
const ania = participant('Ania');
const { participants: _, ...trip } = newTrip('Croatia 2026');

/** A device with the Trip created on it, Kasia its creator. */
async function setUp() {
  const device = createDevice(new DeviceDb(uuidv7()), unreachable);
  await device.createTrip(trip, kasia, [ania]);
  return device;
}

describe('the device', () => {
  it('refuses an Expense that breaks a Trip rule before queueing it', async () => {
    const device = await setUp();

    const problems = await device
      .trip(trip.id)
      .saveExpense(
        { ...plainExpense(kasia, [kasia, ania], { title: 'Pizza' }), mainPayerId: uuidv7() },
        null,
      );

    expect(problems).toEqual(['unknownMainPayer']);
    expect((await device.read(trip.id))?.trip?.expenses).toEqual([]);
  });

  it('remembers the currency of the Expense it saved last in the Trip', async () => {
    const device = await setUp();
    expect((await device.read(trip.id))?.lastCurrency).toBe(null);

    await device
      .trip(trip.id)
      .saveExpense(
        { ...plainExpense(kasia, [kasia, ania], { title: 'Langos' }), currency: 'HUF' },
        null,
      );

    expect((await device.read(trip.id))?.lastCurrency).toBe('HUF');
  });

  it("shows you under your Participant's current name", async () => {
    const device = await setUp();

    await device.trip(trip.id).addParticipant({ ...kasia, name: 'Kasia N.' });

    expect((await device.read(trip.id))?.you).toEqual({ ...kasia, name: 'Kasia N.' });
    expect((await device.readAll())[0]?.you).toEqual({ ...kasia, name: 'Kasia N.' });
  });
});
