import { defineEventHandler } from 'nuxt/server';
import { endSession } from '../utils/account-access';

/** Signs the device out: ends its session, if any, and deletes the session cookie. */
export default defineEventHandler(async (event): Promise<void> => {
  await endSession(event);
  event.res.status = 204;
});
