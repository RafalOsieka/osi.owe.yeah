import { invitationRequestSchema } from '@osi/owe-yeah-domain';
import type { NewInvitation } from '@osi/owe-yeah-domain';
import { createError, defineEventHandler, readValidatedBody } from 'nuxt/server';
import { invitations } from '../../../trip';
import { notAdminError, requireTrip } from '../../../utils/trip-access';

/**
 * An Admin's new Invitation to the Trip (`Invitations.create`), online only: its id and token,
 * which make the link the app shows once. Refused with 403 for an Account that isn't the Trip's
 * Owner or an Admin, and with 409 for a Participant it can't be for, saying why.
 */
export default defineEventHandler(async (event): Promise<NewInvitation> => {
  const request = await readValidatedBody(event, invitationRequestSchema);
  const { trip, you } = await requireTrip(event);
  const created = await invitations().create(trip.id, you, request);
  if (!('refused' in created)) {
    return created;
  }
  if (created.refused === 'notAdmin') {
    throw notAdminError();
  }
  throw createError({ status: 409, statusText: created.refused });
});
