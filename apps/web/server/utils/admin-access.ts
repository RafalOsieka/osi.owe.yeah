import type { TripAccount } from '@osi/owe-yeah-domain';
import { createError } from 'nuxt/server';
import type { AdminRefusal } from '../trip/admins';

/**
 * What an Admin's change of someone's Admin answers (`TripAdmins`): refused with 403 for an
 * Account that isn't the Trip's Owner or an Admin, with 409 for the Owner, who is always an
 * Admin, and with 404 for a Participant without an Account in the Trip.
 */
export function changedAdmin(result: TripAccount | { refused: AdminRefusal } | null): void {
  if (result === null) throw createError({ status: 404, statusText: 'No such Account' });
  if (!('refused' in result)) return;
  if (result.refused === 'notAdmin') throw createError({ status: 403, statusText: 'Not an Admin' });
  throw createError({ status: 409, statusText: 'The Owner is always an Admin' });
}
