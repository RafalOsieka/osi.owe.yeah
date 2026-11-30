import { v7 as uuidv7 } from 'uuid';
import { expect, it } from 'vitest';
import { createTripLinks } from '../../../server/trip/links';
import { describeWithDocker } from '../../e2e/harness/postgres';
import {
  creation,
  newToken,
  newTrip,
  participant,
  participantChange,
} from '../../e2e/harness/trip-builders';
import { useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

describeDb('Trip links', () => {
  const db = useMigratedDatabase();

  /** A Trip created by its first push under a fresh Trip link token, and the token. */
  async function createdTrip(name?: string) {
    const trip = newTrip(name);
    const token = newToken();
    const opened = await createTripLinks(db()).openForPush(trip.id, token, {
      changes: creation(trip),
    });
    expect(opened).toMatchObject({ id: trip.id });
    return { trip, token };
  }

  it('opens a Trip by its link, with its version', async () => {
    const { trip, token } = await createdTrip();

    expect(await createTripLinks(db()).open(trip.id, token)).toEqual({
      id: trip.id,
      name: trip.name,
      currency: trip.currency,
      version: 1,
    });
  });

  it('opens nothing for a wrong token, an unknown Trip or an id that is no Trip id', async () => {
    const { trip } = await createdTrip();
    const { token: otherToken } = await createdTrip('Tatry');
    const links = createTripLinks(db());

    expect(await links.open(trip.id, newToken())).toBeNull();
    expect(await links.open(trip.id, otherToken)).toBeNull();
    expect(await links.open(uuidv7(), otherToken)).toBeNull();
    expect(await links.open('not-a-uuid', otherToken)).toBeNull();
  });

  it("refuses to create a Trip under an id that is taken, keeping the first Trip's token", async () => {
    const { trip, token } = await createdTrip();
    const links = createTripLinks(db());

    expect(await links.openForPush(trip.id, newToken(), { changes: creation(trip) })).toBe(
      'invalidLink',
    );
    expect(await links.open(trip.id, token)).toMatchObject({ id: trip.id });
  });

  it('refuses a token too weak to be a Trip link, creating no Trip', async () => {
    const trip = newTrip();
    const links = createTripLinks(db());

    expect(
      await links.openForPush(trip.id, 'short-and-guessable', { changes: creation(trip) }),
    ).toBe('invalidLink');
    expect(await links.openForPush(trip.id, newToken(), { changes: [] })).toBe('invalidLink');
  });

  it('refuses pushes without the right token, as if the Trip did not exist', async () => {
    const { trip } = await createdTrip();
    const { token: otherToken } = await createdTrip('Tatry');
    const ola = participantChange(participant('Ola'));
    const links = createTripLinks(db());

    expect(await links.openForPush(trip.id, otherToken, { changes: [ola] })).toBe('invalidLink');
    // A Trip the server doesn't have is only created by a push that creates it.
    expect(await links.openForPush(uuidv7(), newToken(), { changes: [ola] })).toBe('invalidLink');
  });

  it('checks the Trip link without reading any other change', async () => {
    const { trip } = await createdTrip();
    const malformed = { id: uuidv7(), kind: 'expense' };

    expect(
      await createTripLinks(db()).openForPush(trip.id, newToken(), { changes: [malformed] }),
    ).toBe('invalidLink');
  });

  it('asks whether a Trip may be created only when the Trip is missing', async () => {
    const { trip, token } = await createdTrip();
    const tatry = newTrip('Tatry');
    const tatryToken = newToken();
    const links = createTripLinks(db());
    const refuse = () => false;

    expect(
      await links.openForPush(trip.id, token, { changes: creation(trip) }, refuse),
    ).toMatchObject({ id: trip.id });
    expect(
      await links.openForPush(tatry.id, tatryToken, { changes: creation(tatry) }, refuse),
    ).toBe('tooManyTrips');
    expect(await links.open(tatry.id, tatryToken)).toBeNull();
  });
});
