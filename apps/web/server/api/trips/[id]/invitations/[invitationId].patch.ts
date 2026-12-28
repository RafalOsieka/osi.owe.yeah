import { invitationEmailRequestSchema } from '@osi/owe-yeah-domain';
import type { TripInvitation } from '@osi/owe-yeah-domain';
import { defineEventHandler, getRouterParam, readValidatedBody } from 'nuxt/server';
import { invitations } from '../../../../trip';
import { managed } from '../../../../utils/invitation-access';
import { requireTrip } from '../../../../utils/trip-access';

/**
 * Changes an Invitation's email, keeping its link (`Invitations.changeEmail`), online only. 403
 * for an Account that isn't an Admin; one 404 for an Invitation the Trip doesn't have.
 */
export default defineEventHandler(async (event): Promise<TripInvitation> => {
  const request = await readValidatedBody(event, invitationEmailRequestSchema);
  const { trip, you } = await requireTrip(event);
  const id = getRouterParam(event, 'invitationId') ?? '';
  return managed(await invitations().changeEmail(trip.id, you, id, request));
});
