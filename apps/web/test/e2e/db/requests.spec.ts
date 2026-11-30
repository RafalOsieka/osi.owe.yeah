import { createHash } from 'node:crypto';
import { runMigrations } from '@osi/owe-yeah-migrator';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { beforeEach, expect, it } from 'vitest';
import { createDatabaseClient, type Database } from '../../../server/db/client';
import {
  accounts,
  allowlist,
  changes,
  expenses,
  invitations,
  notificationSubscriptions,
  participants,
  revisions,
  sessions,
  trips,
} from '../../../server/db/schema';
import { describeWithDocker, provisionEmptyDatabase, runRequest } from '../harness/postgres';

const describeDb = describeWithDocker();

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

// When each Account joined its Trips, in order: the earliest first.
const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 12, minute));

/**
 * Ola, Kasia and Piotr, with Ola in four Trips: Lisbon, which she owns, with Piotr (joined
 * second) and Kasia (an Admin, joined third); Kraków, which she owns, with Piotr; Solo, hers
 * alone; and Gdańsk, Piotr's, in which she is neither. An Invitation in Gdańsk names Ola's
 * email, one in Kraków names Kasia's, and Ola has an Expense in Lisbon, a session subscribed to
 * its Notifications and an Allowlist entry.
 */
async function seed(db: Database) {
  const [ola, kasia, piotr] = await db
    .insert(accounts)
    .values(
      ['ola', 'kasia', 'piotr'].map((name) => ({
        issuer: 'https://accounts.google.com',
        subject: `${name}-subject`,
        email: `${name}@example.com`,
        name,
      })),
    )
    .returning({ id: accounts.id });
  await db.insert(allowlist).values([{ email: 'ola@example.com' }, { email: 'kasia@example.com' }]);
  const [lisbon, krakow, solo, gdansk] = await db
    .insert(trips)
    .values(['Lisbon', 'Kraków', 'Solo', 'Gdańsk'].map((name) => ({ name, currency: 'EUR' })))
    .returning({ id: trips.id });
  const person = (
    tripId: string,
    name: string,
    account?: { id: string; role: 'owner' | 'admin' | null; joined: number },
  ) => ({
    id: uuidv7(),
    tripId,
    name,
    accountId: account?.id ?? null,
    role: account?.role ?? null,
    joinedAt: account ? at(account.joined) : null,
  });
  const people = {
    olaInLisbon: person(lisbon!.id, 'Ola', { id: ola!.id, role: 'owner', joined: 0 }),
    piotrInLisbon: person(lisbon!.id, 'Piotr', { id: piotr!.id, role: null, joined: 1 }),
    kasiaInLisbon: person(lisbon!.id, 'Kasia', { id: kasia!.id, role: 'admin', joined: 2 }),
    olaInKrakow: person(krakow!.id, 'Ola', { id: ola!.id, role: 'owner', joined: 0 }),
    piotrInKrakow: person(krakow!.id, 'Piotr', { id: piotr!.id, role: null, joined: 1 }),
    kasiaInKrakow: person(krakow!.id, 'Kasia K.'),
    olaInSolo: person(solo!.id, 'Ola', { id: ola!.id, role: 'owner', joined: 0 }),
    piotrInGdansk: person(gdansk!.id, 'Piotr', { id: piotr!.id, role: 'owner', joined: 0 }),
    olaInGdansk: person(gdansk!.id, 'Ola', { id: ola!.id, role: null, joined: 1 }),
    zosiaInGdansk: person(gdansk!.id, 'Zosia'),
    tomekInLisbon: person(lisbon!.id, 'Tomek'),
  };
  await db.insert(participants).values(Object.values(people));
  await db.insert(invitations).values([
    {
      tripId: gdansk!.id,
      participantId: people.zosiaInGdansk.id,
      email: 'ola@example.com',
      tokenHash: hash('zosia-token'),
    },
    {
      tripId: krakow!.id,
      participantId: people.kasiaInKrakow.id,
      email: 'kasia@example.com',
      tokenHash: hash('kasia-token'),
    },
    {
      tripId: lisbon!.id,
      participantId: people.tomekInLisbon.id,
      email: 'tomek@example.com',
      tokenHash: hash('tomek-token'),
    },
  ]);
  const [expense] = await db
    .insert(expenses)
    .values({ tripId: lisbon!.id, version: 1, state: { title: 'Dinner' } })
    .returning({ id: expenses.id });
  await db.insert(revisions).values({
    expenseId: expense!.id,
    version: 1,
    tripId: lisbon!.id,
    state: { title: 'Dinner' },
    deleted: false,
    participantId: people.olaInLisbon.id,
  });
  await db.insert(changes).values({
    tripId: lisbon!.id,
    subjectId: expense!.id,
    version: 1,
    participantId: people.olaInLisbon.id,
  });
  const [session] = await db
    .insert(sessions)
    .values({
      tokenHash: hash('ola-session'),
      accountId: ola!.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    .returning({ id: sessions.id });
  await db.insert(notificationSubscriptions).values({
    tripId: lisbon!.id,
    sessionId: session!.id,
    endpoint: 'https://fcm.googleapis.com/fcm/send/ola-endpoint',
    p256dh: 'ola-p256dh',
    auth: 'ola-auth',
  });
  return {
    accounts: { ola: ola!.id, kasia: kasia!.id, piotr: piotr!.id },
    trips: { lisbon: lisbon!.id, krakow: krakow!.id, solo: solo!.id, gdansk: gdansk!.id },
    people,
  };
}

describeDb("the operator's request scripts", () => {
  let url = '';
  let db: Database;
  let seeded: Awaited<ReturnType<typeof seed>>;

  beforeEach(async () => {
    url = await provisionEmptyDatabase();
    await runMigrations(url);
    const client = createDatabaseClient(url, 1);
    db = client.db;
    seeded = await seed(db);
    return () => client.sql.end({ timeout: 5 });
  });

  const person = async (id: string) => {
    const [found] = await db.select().from(participants).where(eq(participants.id, id));
    return found;
  };
  const versionOf = async (id: string) => {
    const [found] = await db.select({ version: trips.version }).from(trips).where(eq(trips.id, id));
    return found?.version;
  };

  it('erase-account.sql erases an Account, passing on the Trips it owns and erasing those it was alone in, and keeps its Participants', async () => {
    const { notices } = runRequest(url, 'erase-account.sql', { email: ' Ola@Example.com ' });
    const { people, trips: trip } = seeded;

    expect(notices).toContain(`Erased Trip ${trip.solo}: it had no other Account`);
    expect(await db.select().from(accounts).where(eq(accounts.email, 'ola@example.com'))).toEqual(
      [],
    );
    expect(await db.select().from(sessions)).toEqual([]);
    expect(await db.select().from(notificationSubscriptions)).toEqual([]);
    expect(await db.select({ email: allowlist.email }).from(allowlist)).toEqual([
      { email: 'kasia@example.com' },
    ]);
    // Lisbon goes to its earliest Admin, not to Piotr, who joined before her.
    expect(await person(people.kasiaInLisbon.id)).toMatchObject({ role: 'owner' });
    expect(await person(people.piotrInLisbon.id)).toMatchObject({ role: null });
    expect(await person(people.olaInLisbon.id)).toMatchObject({
      name: 'Ola',
      accountId: null,
      role: null,
      joinedAt: null,
    });
    expect(await db.select().from(revisions)).toMatchObject([
      { participantId: people.olaInLisbon.id },
    ]);
    expect(await versionOf(trip.lisbon)).toBe(2);
    // With no Admin left, Kraków goes to the Account that joined it earliest.
    expect(await person(people.piotrInKrakow.id)).toMatchObject({ role: 'owner' });
    expect(await db.select().from(participants).where(eq(participants.tripId, trip.solo))).toEqual(
      [],
    );
    expect(await versionOf(trip.solo)).toBeUndefined();
    expect(await person(people.olaInGdansk.id)).toMatchObject({ accountId: null, role: null });
    expect(await person(people.piotrInGdansk.id)).toMatchObject({ role: 'owner' });
    const invited = await db
      .select({ participantId: invitations.participantId, email: invitations.email })
      .from(invitations);
    expect(
      Object.fromEntries(invited.map(({ participantId, email }) => [participantId, email])),
    ).toEqual({
      [people.zosiaInGdansk.id]: null,
      [people.kasiaInKrakow.id]: 'kasia@example.com',
      [people.tomekInLisbon.id]: 'tomek@example.com',
    });

    expect(() => runRequest(url, 'erase-account.sql', { email: 'ola@example.com' })).toThrow(
      'Nothing erased: no Account, Allowlist entry or Invitation has this email',
    );
  });

  it('erase-account.sql erases an email with no Account from the Allowlist and its Invitations', async () => {
    await db.insert(allowlist).values({ email: 'tomek@example.com' });

    runRequest(url, 'erase-account.sql', { email: 'tomek@example.com' });

    expect(
      await db.select({ email: allowlist.email }).from(allowlist).orderBy(allowlist.email),
    ).toEqual([{ email: 'kasia@example.com' }, { email: 'ola@example.com' }]);
    const [tomek] = await db
      .select({ email: invitations.email })
      .from(invitations)
      .where(eq(invitations.participantId, seeded.people.tomekInLisbon.id));
    expect(tomek).toEqual({ email: null });
  });

  it("export.sql exports an email's Account, its sessions and Trips, and its pending Invitations, with no one else's email and no token hash", async () => {
    const { output } = runRequest(url, 'export.sql', { email: 'Kasia@example.com' }, ['-At']);
    const exported = JSON.parse(output);

    expect(exported.account).toMatchObject({ email: 'kasia@example.com', name: 'kasia' });
    expect(exported.allowlist).toMatchObject({ email: 'kasia@example.com' });
    expect(exported.trips).toHaveLength(1);
    expect(exported.trips[0].trip).toMatchObject({ name: 'Lisbon' });
    expect(exported.trips[0].participants).toContainEqual(
      expect.objectContaining({ name: 'Kasia', account_id: seeded.accounts.kasia, role: 'admin' }),
    );
    expect(exported.trips[0].invitations).toEqual([
      expect.objectContaining({ participant_id: seeded.people.tomekInLisbon.id }),
    ]);
    expect(exported.invitations).toEqual([
      expect.objectContaining({ trip: 'Kraków', participant: 'Kasia K.' }),
    ]);
    for (const secret of ['ola@', 'piotr@', 'tomek@', 'token_hash', hash('tomek-token')]) {
      expect(output).not.toContain(secret);
    }
  });

  it('export.sql exports a Trip with its Invitations, and the subscriptions by push service only, with no email and no token hash', async () => {
    const { output } = runRequest(url, 'export.sql', { id: seeded.trips.lisbon }, ['-At']);
    const exported = JSON.parse(output);

    expect(exported.trip).toMatchObject({ name: 'Lisbon' });
    expect(exported.invitations).toHaveLength(1);
    expect(exported.notification_subscriptions).toEqual([
      expect.objectContaining({
        account_id: seeded.accounts.ola,
        push_service: 'https://fcm.googleapis.com',
      }),
    ]);
    for (const secret of ['@example.com', 'token_hash', 'ola-endpoint', 'ola-p256dh']) {
      expect(output).not.toContain(secret);
    }
  });

  it("find.sql names a Trip's Owner and Accounts, and the Participant a live Invitation's token is for", async () => {
    const { lisbon } = seeded.trips;

    const withToken = runRequest(url, 'find.sql', { id: lisbon, token: 'tomek-token' }).output;
    const withOtherToken = runRequest(url, 'find.sql', { id: lisbon, token: 'zosia-token' }).output;
    const withoutToken = runRequest(url, 'find.sql', { id: lisbon }).output;

    expect(withToken).toMatch(/^owner\s+\| ola@example\.com$/m);
    expect(withToken).toMatch(
      /^accounts\s+\| ola@example\.com, piotr@example\.com, kasia@example\.com$/m,
    );
    expect(withToken).toMatch(/^invitation\s+\| Tomek$/m);
    expect(withOtherToken).toMatch(/^invitation\s+\| $/m);
    expect(withoutToken).toMatch(/^invitation\s+\| $/m);
  });
});
