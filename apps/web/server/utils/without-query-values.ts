// How Drizzle words a failed query (`DrizzleQueryError`): its SQL, which names only tables and
// columns, then the values it was sent with.
const QUERY_VALUES = /\nparams: [\s\S]*$/;

// Where errors keep those values besides: Drizzle's the values a query was sent with, and
// PostgreSQL's the key a unique constraint refused.
const VALUE_PROPERTIES = ['params', 'detail'];

/**
 * Takes the values a failed query was sent with out of `error` and the errors it was caused by,
 * in place, so a log of it quotes no email, name, provider subject or token hash: each error
 * whose message quotes them keeps the SQL alone, in its message and its stack, and none keeps
 * them in a property of its own. Run by the server's first error handler
 * (`server/error/without-query-values.ts`), before any handler logs the error.
 */
export function withoutQueryValues(error: Error): void {
  for (let link: unknown = error; link instanceof Error; link = link.cause) {
    const values = QUERY_VALUES.exec(link.message);
    if (values) {
      const message = link.message.slice(0, values.index);
      const stack = link.stack?.replace(link.message, message);
      link.message = message;
      // A wrapping error may read its stack from the error it wraps, as h3's `createError` does.
      Object.defineProperty(link, 'stack', { value: stack, writable: true, configurable: true });
    }
    for (const property of VALUE_PROPERTIES) {
      Reflect.deleteProperty(link, property);
    }
  }
}
