import { createError } from 'nuxt/server';
import type { AccountRefusal } from '../trip/accounts';
import type { Refused } from '../trip/people-changes';
import { notAdminError } from './trip-access';

/**
 * Throws the HTTP answer to a change of an Account in the Trip that didn't happen
 * (`TripAccounts`): 403 for an Account that isn't the Trip's Owner or an Admin, or isn't its
 * Owner for handing it over, 409 for a change the Owner's role forbids, and 404 for a
 * Participant without an Account in the Trip.
 */
export function refuseUnlessChanged(
  result: { participantId: string } | Refused<AccountRefusal> | null,
): void {
  if (result === null) {
    throw createError({ status: 404, statusText: 'No such Account' });
  }
  if (!('refused' in result)) {
    return;
  }
  if (result.refused === 'notAdmin') {
    throw notAdminError();
  }
  if (result.refused === 'notOwner') {
    throw createError({ status: 403, statusText: 'Not the Owner' });
  }
  throw createError({ status: 409, statusText: "Not for the Trip's Owner" });
}
