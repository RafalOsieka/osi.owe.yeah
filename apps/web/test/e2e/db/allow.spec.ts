import { runMigrations } from '@osi/owe-yeah-migrator';
import { expect, it } from 'vitest';
import { createDatabaseClient } from '../../../server/db/client';
import { allowlist } from '../../../server/db/schema';
import { allow, describeWithDocker, provisionEmptyDatabase } from '../harness/postgres';

const describeDb = describeWithDocker();

describeDb("the operator's allow.sql", () => {
  it('puts an email on the Allowlist lowercased, once however often it runs', async () => {
    const databaseUrl = await provisionEmptyDatabase();
    await runMigrations(databaseUrl);

    expect(allow(databaseUrl, ' Kasia.Nowak@O2.pl ')).toBe('INSERT 0 1');
    expect(allow(databaseUrl, 'kasia.nowak@o2.pl')).toBe('INSERT 0 0');

    const { db, sql } = createDatabaseClient(databaseUrl, 1);
    try {
      expect(await db.select({ email: allowlist.email }).from(allowlist)).toEqual([
        { email: 'kasia.nowak@o2.pl' },
      ]);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });
});
