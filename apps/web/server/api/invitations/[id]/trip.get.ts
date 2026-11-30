import type { PullResponse } from '@osi/owe-yeah-domain';
import { defineEventHandler } from 'nuxt/server';
import { tripSync } from '../../../trip';
import { requireReadOnly } from '../../../utils/invitation-access';

/**
 * The Trip an Invitation shows read-only, whole, as the pull gives it (`TripSync.pull`), with
 * the Invitation's Participant as `you`: to whoever holds its token (`requireReadOnly`).
 */
export default defineEventHandler(async (event): Promise<PullResponse> => {
  const { tripId, you } = await requireReadOnly(event);
  return tripSync().pull(tripId, you);
});
