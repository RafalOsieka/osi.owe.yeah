import { runMigrations } from '@osi/owe-yeah-migrator';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll } from 'vitest';
import { createAccounts } from '../../server/accounts/accounts';
import { createDatabaseClient, type Database, type DatabaseClient } from '../../server/db/client';
import { allowlist, participants } from '../../server/db/schema';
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
    if (!client) throw new Error('The database is ready only once the tests run');
    return client.db;
  };
}

/**
 * A new Account, as its first sign-in creates it, signed in with a session of its own: the
 * Account's id, and the session's token, which a device's requests carry.
 */
export async function signedInAccount(
  db: Database,
  name = 'Alex',
): Promise<{ accountId: string; session: string }> {
  const subject = uuidv7();
  const email = `${subject}@example.com`;
  await db.insert(allowlist).values({ email });
  const accounts = createAccounts(db);
  const signIn = await accounts.signIn({
    issuer: 'https://accounts.google.com',
    subject,
    email,
    name,
  });
  if (signIn === 'notAllowed' || 'emailTakenBy' in signIn) throw new Error('Not signed in');
  const session = await accounts.session(signIn.token);
  if (!session) throw new Error('No session');
  return { accountId: session.accountId, session: signIn.token };
}

/** A new Account, signed in (`signedInAccount`): its id. */
export async function newAccount(db: Database, name?: string): Promise<string> {
  return (await signedInAccount(db, name)).accountId;
}

/**
 * Makes the Account `accountId` the Participant `participantId`, joining that Participant's Trip
 * as them, as an Invitation will.
 */
export async function join(db: Database, accountId: string, participantId: string): Promise<void> {
  await db
    .update(participants)
    .set({ accountId, joinedAt: new Date() })
    .where(eq(participants.id, participantId));
}
