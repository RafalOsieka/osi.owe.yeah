import { Dexie } from 'dexie';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { DeviceDb } from '../../app/sync/db';

describe('the device store', () => {
  it('runs every link of the migration chain on a store kept by version 1, and ends empty, as Accounts came', async () => {
    const name = uuidv7();
    const line = { unitPrice: 2450, split: { mode: 'even', participantIds: [] } };
    const lidl = {
      id: uuidv7(),
      title: 'Lidl Rovinj',
      currency: 'EUR',
      time: { instant: '2026-07-14T21:30:00Z', zone: 'Europe/Zagreb' },
      mainPayerId: uuidv7(),
      lineItems: [line],
    };
    const ania = { id: uuidv7(), name: 'Ania' };
    const meta = { claimId: null, deviceId: uuidv7() };
    const v1 = new Dexie(name);
    v1.version(1).stores({ trips: 'id', outbox: '++seq, tripId' });
    const tripId = uuidv7();
    const v1Trip = { id: tripId, name: 'Croatia 2026', currency: 'EUR', participants: [ania] };
    await v1.table('trips').add({
      id: tripId,
      token: 'the-token',
      claim: ania,
      openedAt: '2026-07-01T10:00:00.000Z',
      snapshot: { ...v1Trip, version: 7, expenses: [{ ...lidl, version: 2 }] },
    });
    const change = { ...meta, id: uuidv7(), kind: 'expense', base: { version: 2 } };
    await v1.table('outbox').add({ tripId, change: { ...change, expense: lidl }, held: null });
    v1.close();

    const db = new DeviceDb(name);

    // Each link ran on what the one before left, v8 emptying the store, v9 adding the Notices
    // on My Trips, v10 deleting the Trips forgotten, as Forget retired, and v11 adding the
    // Account whose data the device holds.
    expect(db.verno).toBe(11);
    expect(await db.trips.toArray()).toEqual([]);
    expect(await db.outbox.toArray()).toEqual([]);
    expect(await db.notices.toArray()).toEqual([]);
    expect(await db.account.toArray()).toEqual([]);
    expect(db.tables.map(({ name }) => name).toSorted()).toEqual([
      'account',
      'notices',
      'outbox',
      'trips',
    ]);
  });
});
