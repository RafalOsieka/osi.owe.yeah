import { inspect } from 'node:util';
import { expect, it } from 'vitest';
import { accounts } from '../../server/db/schema';
import { withoutQueryValues } from '../../server/utils/without-query-values';
import { describeWithDocker } from '../e2e/harness/postgres';
import { useMigratedDatabase } from './database';

const describeDb = describeWithDocker();

describeDb('a failed query, as the server logs it', () => {
  const database = useMigratedDatabase();

  /** What the database throws for a second Account with the email of the first. */
  async function emailTaken(): Promise<Error> {
    const kasia = { issuer: 'https://accounts.google.com', email: 'kasia@example.com' };
    const db = database();
    await db.insert(accounts).values({ ...kasia, subject: 'kasia-subject', name: 'Kasia' });
    try {
      await db.insert(accounts).values({ ...kasia, subject: 'other-subject', name: 'Kasia N.' });
    } catch (error) {
      if (error instanceof Error) {
        return error;
      }
    }
    throw new Error('The second Account was saved');
  }

  it('keeps its SQL and the constraint it broke, but none of the values it was sent with', async () => {
    const error = await emailTaken();
    // As h3's `createError` wraps it for the error handlers: its message, and its stack read
    // from it, with the error it was caused by.
    const wrapped = new Error(error.message, { cause: error.cause });
    Object.defineProperty(wrapped, 'stack', { get: () => error.stack, configurable: true });
    expect(inspect(wrapped)).toContain('kasia@example.com');

    withoutQueryValues(wrapped);
    withoutQueryValues(error);

    for (const logged of [inspect(wrapped), inspect(error)]) {
      expect(logged).toContain('insert into "accounts"');
      expect(logged).toContain('accounts_email_unique');
      for (const value of ['kasia@example.com', 'other-subject', 'Kasia N.']) {
        expect(logged).not.toContain(value);
      }
    }
  });
});
