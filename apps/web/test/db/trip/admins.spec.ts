import type { TripWithParticipants } from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTripAdmins, type TripAdmins } from '../../../server/trip/admins';
import { createTripMembers, type TripMembers } from '../../../server/trip/members';
import { createRates } from '../../../server/trip/rates';
import { createTripSync, type TripSync } from '../../../server/trip/sync';
import { startFrankfurter } from '../../e2e/harness/frankfurter';
import { describeWithDocker } from '../../e2e/harness/postgres';
import { creation, newTrip, participant } from '../../e2e/harness/trip-builders';
import { join, newAccount, useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

// The rate provider the Trip sync's rates fetch from.
const frankfurter = await startFrankfurter();
afterAll(frankfurter.close);

describeDb('Trip Admins', () => {
  const db = useMigratedDatabase();
  let members: TripMembers;
  let sync: TripSync;
  let admins: TripAdmins;

  beforeAll(() => {
    members = createTripMembers(db());
    sync = createTripSync(db(), createRates(db(), frankfurter.url), { async notifyAffected() {} });
    admins = createTripAdmins(db());
  });

  /** The Trip as the Account `account` pulls it: its version, and who has which role. */
  async function pulled(tripId: string, account: string) {
    const membership = await members.open(tripId, account);
    if (!membership) throw new Error('The Account is not in the Trip');
    const { trip } = await sync.pull(tripId, membership.you);
    return { version: trip!.version, accounts: trip!.accounts };
  }

  /**
   * "Croatia 2026" of Ania, its Owner through her Account (`anias`), with Tomek and Marta, who
   * joined with Accounts of their own, and Kasia, a Participant without one.
   */
  async function croatia() {
    const [ania, tomek, marta, kasia] = [
      participant('Ania'),
      participant('Tomek'),
      participant('Marta'),
      participant('Kasia'),
    ];
    const trip: TripWithParticipants = newTrip('Croatia 2026', [ania, tomek, marta, kasia]);
    const anias = await newAccount(db(), 'Ania');
    const envelope = { changes: creation(trip) };
    const membership = await members.openForPush(trip.id, anias, envelope);
    if (!membership || membership === 'tooManyTrips') throw new Error('The push was refused');
    await sync.push(trip.id, membership.you, envelope);
    const tomeks = await newAccount(db(), 'Tomek');
    await join(db(), tomeks, tomek.id);
    const martas = await newAccount(db(), 'Marta');
    await join(db(), martas, marta.id);
    return { trip, anias, ania, tomek, marta, kasia };
  }

  it('makes an Account an Admin and takes it away, each raising the Trip version', async () => {
    const { trip, anias, ania, tomek, marta } = await croatia();
    const before = await pulled(trip.id, anias);

    expect(await admins.makeAdmin(trip.id, ania.id, tomek.id)).toEqual({
      participantId: tomek.id,
      role: 'admin',
    });
    const made = await pulled(trip.id, anias);
    expect(made.accounts).toEqual([
      { participantId: ania.id, role: 'owner' },
      { participantId: tomek.id, role: 'admin' },
      { participantId: marta.id, role: null },
    ]);
    expect(made.version).toBeGreaterThan(before.version);

    // Tomek, an Admin now, makes Marta one, and then Ania takes it from Tomek.
    await admins.makeAdmin(trip.id, tomek.id, marta.id);
    expect(await admins.takeAdmin(trip.id, ania.id, tomek.id)).toEqual({
      participantId: tomek.id,
      role: null,
    });
    const taken = await pulled(trip.id, anias);
    expect(taken.accounts).toEqual([
      { participantId: ania.id, role: 'owner' },
      { participantId: tomek.id, role: null },
      { participantId: marta.id, role: 'admin' },
    ]);
    expect(taken.version).toBeGreaterThan(made.version + 1);
  });

  it('lets an Admin other than the Owner step down, and leaves the version of a role unchanged', async () => {
    const { trip, anias, ania, tomek } = await croatia();
    await admins.makeAdmin(trip.id, ania.id, tomek.id);
    const before = await pulled(trip.id, anias);

    expect(await admins.makeAdmin(trip.id, ania.id, tomek.id)).toEqual({
      participantId: tomek.id,
      role: 'admin',
    });
    expect((await pulled(trip.id, anias)).version).toBe(before.version);

    expect(await admins.takeAdmin(trip.id, tomek.id, tomek.id)).toEqual({
      participantId: tomek.id,
      role: null,
    });
    const after = await pulled(trip.id, anias);
    expect(after.accounts).toContainEqual({ participantId: tomek.id, role: null });
    expect(after.version).toBeGreaterThan(before.version);
  });

  it("lets only an Admin change Admins, never the Owner's, and only of an Account in the Trip", async () => {
    const { trip, anias, ania, tomek, marta, kasia } = await croatia();
    const { tomek: otherTomek } = await croatia();
    const before = await pulled(trip.id, anias);

    expect(await admins.makeAdmin(trip.id, marta.id, tomek.id)).toEqual({ refused: 'notAdmin' });
    expect(await admins.makeAdmin(trip.id, marta.id, marta.id)).toEqual({ refused: 'notAdmin' });
    await admins.makeAdmin(trip.id, ania.id, tomek.id);
    const made = await pulled(trip.id, anias);
    expect(await admins.takeAdmin(trip.id, tomek.id, ania.id)).toEqual({ refused: 'owner' });
    expect(await admins.takeAdmin(trip.id, ania.id, ania.id)).toEqual({ refused: 'owner' });
    expect(await admins.makeAdmin(trip.id, ania.id, kasia.id)).toBeNull();
    expect(await admins.makeAdmin(trip.id, ania.id, otherTomek.id)).toBeNull();
    expect(await admins.makeAdmin(trip.id, ania.id, uuidv7())).toBeNull();
    expect(await admins.makeAdmin(trip.id, ania.id, 'not-an-id')).toBeNull();

    const after = await pulled(trip.id, anias);
    expect(after.accounts).toEqual([
      { participantId: ania.id, role: 'owner' },
      { participantId: tomek.id, role: 'admin' },
      { participantId: marta.id, role: null },
    ]);
    expect(after.version).toBe(made.version);
    expect(made.version).toBe(before.version + 1);
  });
});
