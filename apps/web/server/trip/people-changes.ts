import { and, eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client';
import { participants, trips } from '../db/schema';

// What the online-only changes of a Trip's people share (Invitations, Admins): each runs in a
// transaction that locks the Trip first, and raises the Trip version once it changed it.

/** Whether the Participant `acting` is the Trip's Owner or one of its Admins. */
export async function isAdmin(
  tx: Database | Transaction,
  tripId: string,
  acting: string,
): Promise<boolean> {
  const [found] = await tx
    .select({ role: participants.role })
    .from(participants)
    .where(and(eq(participants.id, acting), eq(participants.tripId, tripId)));
  return Boolean(found?.role);
}

/** Locks the Trip until the transaction ends, as Trip sync does before any change of it. */
export async function lockTrip(tx: Transaction, tripId: string): Promise<void> {
  await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for('update');
}

/** Raises the Trip version, so every device's next pull brings the Trip's people as they are. */
export async function raiseVersion(tx: Transaction, tripId: string): Promise<void> {
  await tx
    .update(trips)
    .set({ version: sql`${trips.version} + 1` })
    .where(eq(trips.id, tripId));
}
