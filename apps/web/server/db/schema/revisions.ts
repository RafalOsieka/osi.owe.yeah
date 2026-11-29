import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { expenses } from './expenses';
import { participants } from './participants';
import { trips } from './trips';

/**
 * Every version an Expense has had: each accepted edit, delete or restore adds one, in the
 * transaction that applied it. Rows are only ever inserted, never changed or removed. Who made
 * it is kept too: the Participant of the Account that pushed its change.
 */
export const revisions = pgTable(
  'revisions',
  {
    expenseId: uuid()
      .notNull()
      .references(() => expenses.id, { onDelete: 'cascade' }),
    // The Expense version this Revision is.
    version: integer().notNull(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    // The whole Expense as the change left it, without its id, in the shape of its time: read
    // it with `expenseStateSchema`, like `expenses.state`.
    state: jsonb().notNull(),
    deleted: boolean().notNull(),
    // The acting Participant: the one of the session's Account in the Trip (ADR 0007).
    // No cascade: a Participant is never deleted apart from its Trip, and History must not lose
    // who made a change.
    participantId: uuid()
      .notNull()
      .references(() => participants.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.expenseId, table.version] }), index().on(table.tripId)],
);
