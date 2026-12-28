import { runMigrations } from '@osi/owe-yeah-migrator';
import { and, eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll } from 'vitest';
import { createAccounts } from '../../server/accounts/accounts';
import type { VerifiedIdentity } from '../../server/accounts/identity';
import { createDatabaseClient } from '../../server/db/client';
import type { Database, DatabaseClient } from '../../server/db/client';
import { accounts, allowlist, participants, trips } from '../../server/db/schema';
import { provisionEmptyDatabase } from '../e2e/harness/postgres';

/**
 * A fresh database with every committed migration applied, for the test file calling this:
 * created before its first test and closed after its last. Call it inside the file's
 * `describeWithDocker()` block, so it is skipped with the tests. Returns the database to use
 * once the tests run.
 */
export function useMigratedDatabase(): () => Database {
  let client: DatabaseClient | undefined;

  beforeAll(async () => {
    const url = await provisionEmptyDatabase();
    await runMigrations(url);
    client = createDatabaseClient(url, 4);
  });

  afterAll(async () => {
    await client?.sql.end({ timeout: 5 });
  });

  return () => {
    if (!client) {
      throw new Error('The database is ready only once the tests run');
    }
    return client.db;
  };
}

/** A signed-in Account: its id, its session's id, and the token a device's requests carry. */
type SignedIn = { accountId: string; sessionId: string; session: string };

/** Signs `identity` in, expecting it to be let in, with a new session. */
async function signIn(db: Database, identity: VerifiedIdentity): Promise<SignedIn> {
  const accountsOf = createAccounts(db);
  const signedIn = await accountsOf.signIn(identity);
  if (signedIn === 'notAllowed' || 'emailTakenBy' in signedIn) {
    throw new Error('Not signed in');
  }
  const session = await accountsOf.session(signedIn.token);
  if (!session) {
    throw new Error('No session');
  }
  return { accountId: session.accountId, sessionId: session.id, session: signedIn.token };
}

/** A new Account, as its first sign-in creates it, signed in with a session of its own. */
export async function signedInAccount(db: Database, name = 'Alex'): Promise<SignedIn> {
  const subject = uuidv7();
  const email = `${subject}@example.com`;
  await db.insert(allowlist).values({ email });
  return signIn(db, { issuer: 'https://accounts.google.com', subject, email, name });
}

/** The Account `accountId` signed in again, as on another device: a session of its own. */
export async function signedInAgain(db: Database, accountId: string): Promise<SignedIn> {
  const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId));
  if (!account) {
    throw new Error(`No Account ${accountId}`);
  }
  const { issuer, subject, email, name } = account;
  return signIn(db, { issuer, subject, email, name });
}

/** A new Account, signed in (`signedInAccount`): its id. */
export async function newAccount(db: Database, name?: string): Promise<string> {
  return (await signedInAccount(db, name)).accountId;
}

/**
 * Makes the Account `accountId` the Participant `participantId`, joining that Participant's Trip
 * as them and raising its version, as an Invitation does, for a test that isn't about
 * Invitations.
 */
export async function join(db: Database, accountId: string, participantId: string): Promise<void> {
  const [joined] = await db
    .update(participants)
    .set({ accountId, joinedAt: new Date() })
    .where(eq(participants.id, participantId))
    .returning({ tripId: participants.tripId });
  if (!joined) {
    throw new Error(`No Participant ${participantId}`);
  }
  await db
    .update(trips)
    .set({ version: sql`${trips.version} + 1` })
    .where(eq(trips.id, joined.tripId));
}

/**
 * Takes the Account `accountId` out of the Trip `tripId`, as removal does
 * (`TripAccounts.removeAccount`), for a test that isn't about removal: its Participant stays, as
 * one without an Account.
 */
export async function removeFromTrip(
  db: Database,
  accountId: string,
  tripId: string,
): Promise<void> {
  await db
    .update(participants)
    .set({ accountId: null, role: null, joinedAt: null })
    .where(and(eq(participants.tripId, tripId), eq(participants.accountId, accountId)));
}
