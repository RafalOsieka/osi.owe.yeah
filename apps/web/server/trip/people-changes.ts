import type { Role } from '@osi/owe-yeah-domain';
import { and, eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client';
import { participants, trips } from '../db/schema';

// What the changes of a Trip's people share: the one Admin check, which Trip sync applies too,
// and how a refusal reads. The online-only ones (Invitations, Admins, Accounts) each run in a
// transaction that locks the Trip first (`lockTrip` of the store), and raise the Trip version
// once they changed it.

/** A change the module refused, and why (`R`), as the Trip modules answer it. */
export type Refused<R> = { refused: R };

/** A change refused as the acting Participant isn't the Trip's Owner or one of its Admins. */
export type NotAdmin = Refused<'notAdmin'>;

/** Whether the Participant `acting`, among the Trip's `people`, is its Owner or an Admin. */
export function isAdminIn(
  people: ReadonlyArray<{ id: string; role: Role | null }>,
  acting: string,
): boolean {
  return people.some(({ id, role }) => id === acting && role !== null);
}

/** `isAdminIn`, for a change that hasn't read the Trip's people: it reads only `acting`. */
export async function isAdmin(
  tx: Database | Transaction,
  tripId: string,
  acting: string,
): Promise<boolean> {
  const found = await tx
    .select({ id: participants.id, role: participants.role })
    .from(participants)
    .where(and(eq(participants.id, acting), eq(participants.tripId, tripId)));
  return isAdminIn(found, acting);
}

/** Raises the Trip version, so every device's next pull brings the Trip's people as they are. */
export async function raiseVersion(tx: Transaction, tripId: string): Promise<void> {
  await tx
    .update(trips)
    .set({ version: sql`${trips.version} + 1` })
    .where(eq(trips.id, tripId));
}
