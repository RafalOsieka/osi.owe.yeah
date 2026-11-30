import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { participants } from './participants';
import { trips } from './trips';

/**
 * An Invitation: a link an Admin made for one Participant without an Account, at most one live
 * per Participant. Signing in with its email, if it names one, joins the Trip as that
 * Participant. The link carries a random token; only its SHA-256 is kept, so the link shows
 * once. It has no expiry: a dead one (revoked, replaced, joined, its Participant removed) is
 * deleted with its email and token hash.
 */
export const invitations = pgTable(
  'invitations',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    participantId: uuid()
      .notNull()
      .unique()
      .references(() => participants.id, { onDelete: 'cascade' }),
    // Lowercased, as verified emails are compared; `null` for a link that only shows the Trip.
    email: text(),
    tokenHash: text().notNull().unique(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index().on(table.tripId),
    check('invitations_email_lowercase', sql`${table.email} = lower(${table.email})`),
  ],
);
