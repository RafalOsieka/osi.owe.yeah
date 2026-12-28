import { expenseIdSchema } from '@osi/owe-yeah-domain';
import type { RevisionsResponse } from '@osi/owe-yeah-domain';
import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { tripStore } from '../../../../../trip';
import { requireReadOnly } from '../../../../../utils/invitation-access';

/**
 * An Expense's Revisions, newest first, for its History in the read-only view: to whoever holds
 * the Invitation's token (`requireReadOnly`), as the member route gives them.
 */
export default defineEventHandler(async (event): Promise<RevisionsResponse> => {
  const { tripId } = await requireReadOnly(event);
  const expenseId = expenseIdSchema.safeParse(getRouterParam(event, 'expenseId')).data;
  if (!expenseId) {
    return { revisions: [] };
  }
  return { revisions: await tripStore().revisions(tripId, expenseId) };
});
