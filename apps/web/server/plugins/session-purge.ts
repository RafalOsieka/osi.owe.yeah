import { accounts } from '../accounts';
import { DAY_MS } from '../accounts/accounts';

/** Deletes the expired sessions and their subscriptions, warning when it can't. */
function purge(): void {
  accounts()
    .purgeExpiredSessions()
    .catch((error: unknown) => console.warn('Expired sessions could not be purged', error));
}

// A scheduled job of the server's: on start and once a day after, it purges the sessions that
// have expired, with their Notification subscriptions, so none is kept more than a day past
// its expiry. Not while prerendering the app shell at build time, which has no
// database. The timer keeps no process alive.
export default () => {
  if (import.meta.prerender) {
    return;
  }
  purge();
  setInterval(purge, DAY_MS).unref();
};
