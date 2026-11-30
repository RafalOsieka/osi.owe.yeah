import { fileURLToPath } from 'node:url';

/**
 * Where the ui suite keeps the browser state of `DEFAULT_PERSON` signed in, which
 * `ui/signed-in.setup.ts` stores and every journey starts from (`playwright.config.ts`).
 */
export const SIGNED_IN = fileURLToPath(
  new URL('../../../playwright/.auth/signed-in.json', import.meta.url),
);

/** The browser state of a device that never signed in, for journeys of signing in. */
export const SIGNED_OUT = { cookies: [], origins: [] };
