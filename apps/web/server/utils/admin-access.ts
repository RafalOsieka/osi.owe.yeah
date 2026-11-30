import { createError } from 'nuxt/server';
import type { TripAdmins } from '../trip/admins';

/**
 * Throws the HTTP answer to an Admin's change of someone's Admin that didn't happen: 403 for an
 * Account that isn't the Trip's Owner or an Admin, 409 for the Owner, who is always an Admin,
 * and 404 for a Participant without an Account in the Trip.
 */
export function refuseUnlessChanged(result: Awaited<ReturnType<TripAdmins['makeAdmin']>>): void {
  if (result === null) throw createError({ status: 404, statusText: 'No such Account' });
  if (!('refused' in result)) return;
  if (result.refused === 'notAdmin') throw createError({ status: 403, statusText: 'Not an Admin' });
  throw createError({ status: 409, statusText: 'The Owner is always an Admin' });
}
