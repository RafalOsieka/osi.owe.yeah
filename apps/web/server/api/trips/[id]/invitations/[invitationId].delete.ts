import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { invitations } from '../../../../trip';
import { managed } from '../../../../utils/invitation-access';
import { requireTrip } from '../../../../utils/trip-access';

/**
 * Revokes an Invitation (`Invitations.revoke`), online only: its link stops working. 403 for an
 * Account that isn't an Admin; one 404 for an Invitation the Trip doesn't have.
 */
export default defineEventHandler(async (event): Promise<void> => {
  const { trip, you } = await requireTrip(event);
  const id = getRouterParam(event, 'invitationId') ?? '';
  managed(await invitations().revoke(trip.id, you, id));
  event.res.status = 204;
});
