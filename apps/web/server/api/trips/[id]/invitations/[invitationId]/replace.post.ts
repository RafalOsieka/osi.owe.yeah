import type { NewInvitation } from '@osi/owe-yeah-domain';
import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { invitations } from '../../../../../trip';
import { managed } from '../../../../../utils/invitation-access';
import { requireTrip } from '../../../../../utils/trip-access';

/**
 * Replaces an Invitation's link (`Invitations.replace`), online only: the new Invitation's id and
 * token, which make the link the app shows once. 403 for an Account that isn't an Admin; one 404
 * for an Invitation the Trip doesn't have.
 */
export default defineEventHandler(async (event): Promise<NewInvitation> => {
  const { trip, you } = await requireTrip(event);
  const id = getRouterParam(event, 'invitationId') ?? '';
  return managed(await invitations().replace(trip.id, you, id));
});
