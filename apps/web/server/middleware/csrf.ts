import { SYNC_SCHEMA_HEADER } from '@osi/owe-yeah-domain';
import {
  createError,
  defineEventHandler,
  getRequestHeader,
  getRequestURL,
  useRuntimeConfig,
} from 'nuxt/server';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection, as the session is a cookie (ADR 0007): a request that changes anything must
 * come from the app's own pages. Refused with 403 when the browser says it came from another
 * site (`Sec-Fetch-Site`, or `Origin` where a browser sends no `Sec-Fetch-Site`), or when it
 * lacks the sync schema header the app sends: a form on another site can't send a header, and
 * a script there can't without a CORS preflight this server never answers. Under `/api/` the
 * sync schema middleware refuses a request without the header already, with "update needed"
 * for an app from before it sent one. A client that is no browser sends neither header, and
 * holds no one else's cookie. The session cookie's `SameSite=Strict` stands behind this.
 */
export default defineEventHandler((event) => {
  if (SAFE_METHODS.has(event.req.method)) {
    return;
  }
  const site = getRequestHeader(event, 'sec-fetch-site');
  const origin = getRequestHeader(event, 'origin');
  const crossSite =
    site !== undefined
      ? site !== 'same-origin'
      : origin !== undefined && origin !== useRuntimeConfig().origin;
  const withoutHeader =
    getRequestHeader(event, SYNC_SCHEMA_HEADER) === undefined &&
    !getRequestURL(event).pathname.startsWith('/api/');
  if (crossSite || withoutHeader) {
    throw createError({ status: 403, statusText: 'Not from this app' });
  }
});
