import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

/**
 * An Account: a person's sign-in through an external provider, keyed on the provider's issuer
 * and subject (ADR 0007). Its email is the one the provider verified, lowercased and unique
 * across Accounts; it and the name are refreshed on every sign-in. No picture and no provider
 * tokens are kept.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    issuer: text().notNull(),
    subject: text().notNull(),
    email: text().notNull().unique(),
    name: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSignedInAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.issuer, table.subject)],
);

/**
 * A session: one sign-in of an Account on one device. The device holds a random token in an
 * HttpOnly cookie; only its SHA-256 is kept. It slides: in use, it lasts until `expiresAt`.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    tokenHash: text().notNull().unique(),
    accountId: uuid()
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index().on(table.accountId)],
);

/**
 * The Allowlist: the emails the operator lets create an Account
 * (`deploy/osieka-dev/requests/allow.sql`). Exact and lowercased, as verified emails are
 * compared. An entry stays once its Account exists.
 */
export const allowlist = pgTable(
  'allowlist',
  {
    email: text().primaryKey(),
    addedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('allowlist_email_lowercase', sql`${table.email} = lower(${table.email})`)],
);
