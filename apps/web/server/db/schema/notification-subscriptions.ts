import { pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { participants } from './participants';
import { trips } from './trips';

/**
 * A device's subscription to Notifications in one Trip (#41): one per device per Trip,
 * replaced when the device registers it again, and deleted when it turns notifications off,
 * forgets the Trip, the push service says the endpoint is gone, or its keys can't encrypt a
 * message. One browser has one endpoint, so its Trips share it.
 */
export const notificationSubscriptions = pgTable(
  'notification_subscriptions',
  {
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    // The device's opaque id, the one its changes carry.
    deviceId: text().notNull(),
    endpoint: text().notNull(),
    // The browser's keys that encrypt what is sent to the endpoint.
    p256dh: text().notNull(),
    auth: text().notNull(),
    // The Participant of the Account that registered it: it is told about changes that
    // affect them and that someone else made.
    participantId: uuid()
      .notNull()
      .references(() => participants.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Bumped by Drizzle on every update made through the schema.
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [primaryKey({ columns: [table.tripId, table.deviceId] })],
);
