// Whether the Sign in again sheet is open, shared by every place that opens it.
const sheetOpen = ref(false);

/**
 * An expired session, for the screens that say so (#317 B-13 to B-15): whether the server
 * refused the session, how many changes on this device wait for signing in again, kept
 * current, and whether the Sign in again sheet is open.
 */
export function useExpiredSession() {
  const { status } = useSignIn();
  const device = useDevice();
  const waiting = useLiveQuery(() => device.unsynced());
  return {
    expired: computed(() => status.value === 'expired'),
    waiting: computed(() => waiting.value ?? 0),
    sheetOpen,
  };
}
