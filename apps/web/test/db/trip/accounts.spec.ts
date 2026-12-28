import type { TripWithParticipants } from '@osi/owe-yeah-domain';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { notificationSubscriptions } from '../../../server/db/schema';
import { createSubscriptions } from '../../../server/notifications/subscriptions';
import type { Subscriptions } from '../../../server/notifications/subscriptions';
import { createTripAccounts } from '../../../server/trip/accounts';
import type { TripAccounts } from '../../../server/trip/accounts';
import { createInvitations } from '../../../server/trip/invitations';
import { createTripMembers } from '../../../server/trip/members';
import type { TripMembers } from '../../../server/trip/members';
import { createRates } from '../../../server/trip/rates';
import { createTripSync } from '../../../server/trip/sync';
import type { TripSync } from '../../../server/trip/sync';
import { startFrankfurter } from '../../e2e/harness/frankfurter';
import { describeWithDocker } from '../../e2e/harness/postgres';
import { creation, newTrip, participant } from '../../e2e/harness/trip-builders';
import { join, newAccount, signedInAccount, useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

// The rate provider the Trip sync's rates fetch from.
const frankfurter = await startFrankfurter();
afterAll(frankfurter.close);

describeDb('The Accounts in a Trip', () => {
  const db = useMigratedDatabase();
  let members: TripMembers;
  let sync: TripSync;
  let admins: TripAccounts;
  let subscriptions: Subscriptions;

  beforeAll(() => {
    members = createTripMembers(db());
    sync = createTripSync(db(), createRates(db(), frankfurter.url), { async notifyAffected() {} });
    admins = createTripAccounts(db());
    subscriptions = createSubscriptions(db(), { anyEndpoint: true });
  });

  /** The Trip as the Account `account` pulls it: its version, and who has which role. */
  async function pulled(tripId: string, account: string) {
    const membership = await members.open(tripId, account);
    if (!membership) {
      throw new Error('The Account is not in the Trip');
    }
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
    if (!membership || membership === 'tooManyTrips') {
      throw new Error('The push was refused');
    }
    await sync.push(trip.id, membership.you, envelope);
    const tomeks = await newAccount(db(), 'Tomek');
    await join(db(), tomeks, tomek.id);
    const { accountId: martas, sessionId: martasPhone } = await signedInAccount(db(), 'Marta');
    await join(db(), martas, marta.id);
    return { trip, anias, ania, tomeks, tomek, martas, martasPhone, marta, kasia };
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

  it("removes an Account other than the Owner's, its Participant staying without one, and its subscriptions going", async () => {
    const { trip, anias, ania, tomek, martas, martasPhone, marta } = await croatia();
    await admins.makeAdmin(trip.id, ania.id, tomek.id);
    const endpoint = { endpoint: 'https://push.example/marta', keys: { p256dh: 'p', auth: 'a' } };
    await subscriptions.register(trip.id, martasPhone, endpoint);
    expect(
      await db().$count(notificationSubscriptions, eq(notificationSubscriptions.tripId, trip.id)),
    ).toBe(1);
    const before = await pulled(trip.id, anias);

    // Tomek, an Admin, removes Marta's Account.
    expect(await admins.removeAccount(trip.id, tomek.id, marta.id)).toEqual({
      participantId: marta.id,
    });

    const after = await pulled(trip.id, anias);
    expect(after.accounts).toEqual([
      { participantId: ania.id, role: 'owner' },
      { participantId: tomek.id, role: 'admin' },
    ]);
    expect(after.version).toBe(before.version + 1);
    expect((await sync.pull(trip.id, ania.id)).trip?.participants).toContainEqual(marta);
    expect(await members.open(trip.id, martas)).toBeNull();
    // Gone, not only reaching no one: they don't come back with her.
    expect(
      await db().$count(notificationSubscriptions, eq(notificationSubscriptions.tripId, trip.id)),
    ).toBe(0);
    // Coming back takes a new Invitation, for the Participant she was.
    const invited = await createInvitations(db()).create(trip.id, ania.id, {
      participant: { kind: 'existing', id: marta.id },
      email: null,
    });
    expect(invited).toEqual({ id: expect.any(String), token: expect.any(String) });
  });

  it('lets any Account leave, but the Owner only once they handed the Trip over', async () => {
    const { trip, anias, ania, tomeks, tomek, martas, marta } = await croatia();

    expect(await admins.removeAccount(trip.id, marta.id, marta.id)).toEqual({
      participantId: marta.id,
    });
    expect(await members.open(trip.id, martas)).toBeNull();

    expect(await admins.removeAccount(trip.id, ania.id, ania.id)).toEqual({ refused: 'owner' });
    await admins.handOver(trip.id, ania.id, tomek.id);
    expect(await admins.removeAccount(trip.id, ania.id, ania.id)).toEqual({
      participantId: ania.id,
    });

    expect(await members.open(trip.id, anias)).toBeNull();
    expect((await pulled(trip.id, tomeks)).accounts).toEqual([
      { participantId: tomek.id, role: 'owner' },
    ]);
    // The Trip's only Account is its Owner, so it never leaves.
    expect(await admins.removeAccount(trip.id, tomek.id, tomek.id)).toEqual({ refused: 'owner' });
  });

  it("lets only an Admin remove an Account, never the Owner's, and only one in the Trip", async () => {
    const { trip, anias, ania, tomek, marta, kasia } = await croatia();
    const before = await pulled(trip.id, anias);

    expect(await admins.removeAccount(trip.id, marta.id, tomek.id)).toEqual({
      refused: 'notAdmin',
    });
    expect(await admins.removeAccount(trip.id, marta.id, ania.id)).toEqual({
      refused: 'notAdmin',
    });
    await admins.makeAdmin(trip.id, ania.id, tomek.id);
    const made = await pulled(trip.id, anias);
    expect(await admins.removeAccount(trip.id, tomek.id, ania.id)).toEqual({ refused: 'owner' });
    expect(await admins.removeAccount(trip.id, ania.id, kasia.id)).toBeNull();
    expect(await admins.removeAccount(trip.id, ania.id, uuidv7())).toBeNull();

    expect(await pulled(trip.id, anias)).toEqual(made);
    expect(made.version).toBe(before.version + 1);
  });

  it('hands the Trip over from its Owner at once, who stays an Admin, raising the Trip version', async () => {
    const { trip, anias, ania, tomek, marta } = await croatia();
    const before = await pulled(trip.id, anias);

    expect(await admins.handOver(trip.id, ania.id, marta.id)).toEqual({
      participantId: marta.id,
      role: 'owner',
    });

    const after = await pulled(trip.id, anias);
    expect(after.accounts).toEqual([
      { participantId: ania.id, role: 'admin' },
      { participantId: tomek.id, role: null },
      { participantId: marta.id, role: 'owner' },
    ]);
    expect(after.version).toBe(before.version + 1);
    // Ania, an Admin now, can step down, and Marta can't.
    expect(await admins.takeAdmin(trip.id, ania.id, ania.id)).toEqual({
      participantId: ania.id,
      role: null,
    });
    expect(await admins.takeAdmin(trip.id, marta.id, marta.id)).toEqual({ refused: 'owner' });
  });

  it('lets only the Owner hand the Trip over, and only to an Account in it', async () => {
    const { trip, anias, ania, tomek, marta, kasia } = await croatia();
    await admins.makeAdmin(trip.id, ania.id, tomek.id);
    const before = await pulled(trip.id, anias);

    expect(await admins.handOver(trip.id, tomek.id, marta.id)).toEqual({ refused: 'notOwner' });
    expect(await admins.handOver(trip.id, tomek.id, tomek.id)).toEqual({ refused: 'notOwner' });
    expect(await admins.handOver(trip.id, marta.id, tomek.id)).toEqual({ refused: 'notAdmin' });
    expect(await admins.handOver(trip.id, ania.id, kasia.id)).toBeNull();
    expect(await admins.handOver(trip.id, ania.id, uuidv7())).toBeNull();
    expect(await admins.handOver(trip.id, ania.id, ania.id)).toEqual({
      participantId: ania.id,
      role: 'owner',
    });

    expect(await pulled(trip.id, anias)).toEqual(before);
  });
});
