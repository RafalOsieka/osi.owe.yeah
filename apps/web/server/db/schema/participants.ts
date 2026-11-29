import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts } from './accounts';
import { trips } from './trips';

/** What an Account may do in a Trip beyond what every Account in it may (`roleSchema`). */
export const role = pgEnum('role', ['owner', 'admin']);

/**
 * A Participant of a Trip. The id is a UUIDv7, normally generated on the client so a
 * retried addition is recognised; Postgres 18's `uuidv7()` fills it in when an insert
 * omits it. Names need not be unique within a Trip, and are the Trip's own: never the
 * Account's. A Participant has at most one Account, and an Account is one Participant in each
 * Trip it is in (ADR 0007): the Trip's members are its Participants with an Account. Exactly
 * one of them is the Trip's Owner.
 */
export const participants = pgTable(
  'participants',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    // Removed softly: kept, so older versions and deleted Expenses still name them, and
    // brought back when an accepted Expense references them again.
    removed: boolean().notNull().default(false),
    // The Account that is this Participant in the Trip, if any; it lets go of the Participant,
    // which stays, when the Account is erased.
    accountId: uuid().references(() => accounts.id, { onDelete: 'set null' }),
    // Owner or Admin, or neither (`null`); only for a Participant with an Account.
    role: role(),
    // When the Account became this Participant: by creating the Trip, or joining it.
    joinedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Bumped by Drizzle on every update made through the schema.
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index().on(table.tripId),
    unique().on(table.tripId, table.accountId),
    uniqueIndex('participants_one_owner_per_trip')
      .on(table.tripId)
      .where(sql`${table.role} = 'owner'`),
  ],
);
