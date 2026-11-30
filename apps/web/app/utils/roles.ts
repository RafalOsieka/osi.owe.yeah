import type { TripAccount } from '@osi/owe-yeah-domain';

/**
 * Whether the Participant `participantId` is an Admin of the Trip whose Accounts are `accounts`:
 * its Owner, always an Admin too, or an Admin. Admins manage the Trip's people.
 */
export function isAdmin(accounts: readonly TripAccount[], participantId: string | undefined) {
  return accounts.some((account) => account.participantId === participantId && account.role);
}
