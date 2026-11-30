import type { ProvidersResponse } from '@osi/owe-yeah-domain';
import { defineEventHandler } from 'nuxt/server';
import { signIn } from '../accounts';

/**
 * The providers this server offers, for the sign-in screen's buttons: those it is configured
 * with. Asked at runtime, as the prerendered app can't carry them.
 */
export default defineEventHandler((): ProvidersResponse => ({
  providers: [...signIn().providers],
}));
