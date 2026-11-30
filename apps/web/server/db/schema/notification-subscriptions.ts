import { index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sessions } from './accounts';
import { trips } from './trips';

/**
 * A session's subscription to Notifications in one Trip (#41): one per session per Trip,
 * replaced when its device registers it again, and deleted when it turns notifications off,
 * forgets the Trip, the push service says the endpoint is gone, its keys can't encrypt a
 * message, the session ends, or its Account leaves the Trip or is removed from it. It is the
 * session's Account's, so it reaches whichever Participant that Account is in the Trip. One
 * browser has one endpoint, so its Trips share it.
 */
export const notificationSubscriptions = pgTable(
  'notification_subscriptions',
  {
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    endpoint: text().notNull(),
    // The browser's keys that encrypt what is sent to the endpoint.
    p256dh: text().notNull(),
    auth: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Bumped by Drizzle on every update made through the schema.
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.tripId, table.sessionId] }),
    // For the cascade from a session that ends.
    index().on(table.sessionId),
  ],
);
