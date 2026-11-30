import { sql } from 'drizzle-orm';
import { index, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { participants } from './participants';
import { trips } from './trips';

/**
 * Every change the push has applied, by the id the device gave it (ADR 0002). A retried
 * change is found here and answered as the first time, so it is never applied twice. Each
 * row also keeps who made the change: the Participant of the Account that pushed it.
 */
export const changes = pgTable(
  'changes',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    // The Trip, Participant or Expense the change was to.
    subjectId: uuid().notNull(),
    // The Expense version the change produced; null for Trip and Participant changes.
    version: integer(),
    // The removed Participants an Expense change brought back; null when it brought back
    // nobody. A retry answers with them, as the first time did.
    restored: uuid().array(),
    // The acting Participant: the one of the session's Account in the Trip (ADR 0007).
    // No cascade: a Participant is never deleted apart from its Trip, and History must not lose
    // who made a change.
    participantId: uuid()
      .notNull()
      .references(() => participants.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.tripId)],
);
