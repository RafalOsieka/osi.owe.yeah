import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { expect, it } from 'vitest';
import { participants, trips } from '../../../server/db/schema';
import { createTripMembers } from '../../../server/trip/members';
import { describeWithDocker } from '../../e2e/harness/postgres';
import {
  creation,
  newTrip,
  participant,
  participantChange,
  tripChange,
} from '../../e2e/harness/trip-builders';
import { join, newAccount, useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

describeDb('Trip members', () => {
  const db = useMigratedDatabase();

  /** A Trip with Kasia and Ania, created by its first push from Kasia's Account. */
  async function createdTrip(name?: string) {
    const kasia = participant('Kasia');
    const ania = participant('Ania');
    const trip = newTrip(name, [kasia, ania]);
    const account = await newAccount(db(), 'Kasia');
    const opened = await createTripMembers(db()).openForPush(trip.id, account, {
      changes: creation(trip),
    });
    expect(opened).toMatchObject({ trip: { id: trip.id }, you: kasia.id });
    return { trip, account, kasia, ania };
  }

  it("opens a Trip for the Account in it, with its version and the Account's Participant", async () => {
    const { trip, account, kasia } = await createdTrip();

    expect(await createTripMembers(db()).open(trip.id, account)).toEqual({
      trip: { id: trip.id, name: trip.name, currency: trip.currency, version: 1 },
      you: kasia.id,
    });
  });

  it('makes the creating Account the Owner of its creator, and no one else anything', async () => {
    const { trip, account, kasia } = await createdTrip();

    const rows = await db()
      .select({ id: participants.id, accountId: participants.accountId, role: participants.role })
      .from(participants)
      .where(eq(participants.tripId, trip.id));
    // Ania is added by the push that follows, as a Participant without an Account.
    expect(rows).toEqual([{ id: kasia.id, accountId: account, role: 'owner' }]);
  });

  it('opens nothing for an Account not in the Trip, a blocked Trip, an unknown one or no Trip id', async () => {
    const { trip, account } = await createdTrip();
    const { trip: blocked, account: blockedOwner } = await createdTrip('Tatry');
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, blocked.id));
    const stranger = await newAccount(db());
    const members = createTripMembers(db());

    expect(await members.open(trip.id, stranger)).toBeNull();
    expect(await members.open(blocked.id, blockedOwner)).toBeNull();
    expect(await members.open(uuidv7(), account)).toBeNull();
    expect(await members.open('not-a-uuid', account)).toBeNull();
  });

  it('lists the Trips an Account is in, with their versions, leaving out blocked ones', async () => {
    const { trip, account, ania } = await createdTrip();
    const { trip: tatry, account: tatrysOwner } = await createdTrip('Tatry');
    const { trip: blocked, account: blockedOwner } = await createdTrip('Rügen');
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, blocked.id));
    // Ania is added by the push that follows the creation; joining raises the Trip version.
    await db()
      .insert(participants)
      .values({ ...ania, tripId: trip.id });
    const anias = await newAccount(db(), 'Ania');
    await join(db(), anias, ania.id);
    const members = createTripMembers(db());

    expect(await members.tripsOf(account)).toEqual([{ id: trip.id, version: 2 }]);
    expect(await members.tripsOf(anias)).toEqual([{ id: trip.id, version: 2 }]);
    expect(await members.tripsOf(tatrysOwner)).toEqual([{ id: tatry.id, version: 1 }]);
    expect(await members.tripsOf(blockedOwner)).toEqual([]);
    expect(await members.tripsOf(await newAccount(db()))).toEqual([]);
  });

  it('opens a Trip for an Account that joined it as another Participant', async () => {
    const { trip, ania } = await createdTrip();
    // Added by the push that follows the creation, as Trip sync applies it.
    await db()
      .insert(participants)
      .values({ ...ania, tripId: trip.id });
    const anias = await newAccount(db(), 'Ania');
    await join(db(), anias, ania.id);

    expect(await createTripMembers(db()).open(trip.id, anias)).toMatchObject({ you: ania.id });
  });

  it("finds no Trip for another Account's push, even one naming a creator, keeping its Owner", async () => {
    const { trip, account, kasia } = await createdTrip();
    const stranger = await newAccount(db());
    const members = createTripMembers(db());
    const ola = participant('Ola');

    expect(
      await members.openForPush(trip.id, stranger, {
        changes: creation({ ...trip, participants: [ola] }),
      }),
    ).toBeNull();
    expect(
      await members.openForPush(trip.id, stranger, { changes: [participantChange(ola)] }),
    ).toBeNull();
    expect(await members.open(trip.id, account)).toMatchObject({ you: kasia.id });
  });

  it('creates a Trip only from a Trip change naming its creator, without reading other changes', async () => {
    const trip = newTrip();
    const account = await newAccount(db());
    const members = createTripMembers(db());
    const malformed = { id: uuidv7(), kind: 'expense' };

    expect(await members.openForPush(trip.id, account, { changes: [tripChange(trip)] })).toBeNull();
    expect(await members.openForPush(trip.id, account, { changes: [malformed] })).toBeNull();
    expect(await db().select().from(trips).where(eq(trips.id, trip.id))).toEqual([]);
  });

  it("creates no Trip whose creator is another Trip's Participant", async () => {
    const { kasia } = await createdTrip();
    const trip = newTrip('Tatry', [kasia]);
    const account = await newAccount(db());

    expect(
      await createTripMembers(db()).openForPush(trip.id, account, { changes: creation(trip) }),
    ).toBeNull();
    expect(await db().select().from(trips).where(eq(trips.id, trip.id))).toEqual([]);
  });

  it('asks whether a Trip may be created only when the Trip is missing', async () => {
    const { trip, account } = await createdTrip();
    const tatry = newTrip('Tatry', [participant('Ola')]);
    const members = createTripMembers(db());
    const refuse = () => false;

    expect(
      await members.openForPush(trip.id, account, { changes: creation(trip) }, refuse),
    ).toMatchObject({ trip: { id: trip.id } });
    expect(await members.openForPush(tatry.id, account, { changes: creation(tatry) }, refuse)).toBe(
      'tooManyTrips',
    );
    expect(await members.open(tatry.id, account)).toBeNull();
  });
});
