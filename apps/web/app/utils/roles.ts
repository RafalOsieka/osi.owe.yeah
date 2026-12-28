import type { Participant, Role, TripAccount } from '@osi/owe-yeah-domain';

/**
 * Whether the Participant `participantId` is an Admin of the Trip whose Accounts are `accounts`:
 * its Owner, always an Admin too, or an Admin. Admins manage the Trip's people.
 */
export function isAdmin(accounts: ReadonlyArray<TripAccount>, participantId: string | undefined) {
  return accounts.some((account) => account.participantId === participantId && account.role);
}

/** Whether the Participant `participantId` is the Owner of the Trip whose Accounts are `accounts`. */
export function isOwner(accounts: ReadonlyArray<TripAccount>, participantId: string | undefined) {
  return accounts.some(
    (account) => account.participantId === participantId && account.role === 'owner',
  );
}

/** Where a role puts its Account on the People page: the Owner, then Admins, then the rest. */
const RANK = { owner: 0, admin: 1, none: 2 } satisfies Record<Role | 'none', number>;

/**
 * A Trip's live Participants as the People page groups them: those with an Account, with their
 * role, the Owner first, then the Admins, then everyone else; and those without one. Each group
 * keeps the Trip's order.
 */
export function peopleOf(trip: {
  participants: ReadonlyArray<Participant>;
  accounts: ReadonlyArray<TripAccount>;
}) {
  const roles = new Map(trip.accounts.map(({ participantId, role }) => [participantId, role]));
  const withAccount = trip.participants
    .filter(({ id }) => roles.has(id))
    .map((participant) => ({ participant, role: roles.get(participant.id) ?? null }))
    .toSorted((a, b) => RANK[a.role ?? 'none'] - RANK[b.role ?? 'none']);
  const withoutAccount = trip.participants.filter(({ id }) => !roles.has(id));
  return { withAccount, withoutAccount };
}
