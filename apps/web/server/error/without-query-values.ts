import { defineNitroErrorHandler } from 'nitropack/runtime';
import { withoutQueryValues } from '../utils/without-query-values';

/**
 * The first of the server's error handlers (`nuxt.config.ts`): takes a failed query's values out
 * of the error (`withoutQueryValues`), so the handler that logs an unhandled error, Nuxt's own,
 * logs no email, name or token hash. Answers nothing itself.
 */
export default defineNitroErrorHandler((error) => {
  withoutQueryValues(error);
});
