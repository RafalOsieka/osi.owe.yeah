/**
 * `make`'s value, made on first use and kept for the process: how the composition roots
 * (`server/trip/index.ts`, `server/accounts/index.ts`) build their modules, so nothing touches
 * the database or the runtime config before a request needs it. A `make` that throws is tried
 * again on the next use.
 */
export function lazy<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
}
