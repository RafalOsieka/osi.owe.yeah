const visible = () => document.visibilityState === 'visible';

// Syncs on its own (ADR 0002): on app open and on reconnect, My Trips from the server
// (`refreshTrips`), which brings the Trips new to this device and pulls those that changed; on
// open, on focus, on reconnect and about every 30 s while visible, the open Trip and any Trip
// with changes not synced yet. A change syncs its Trip by itself, and so does opening a Trip
// (the device); pages sync only on pull-to-refresh, and My Trips refreshes as it opens.
export default defineNuxtPlugin(() => {
  const device = useDevice();
  const router = useRouter();

  async function syncTrips(): Promise<void> {
    const open = router.currentRoute.value.params.id;
    for (const { id, unsynced } of await device.readAll()) {
      if (unsynced > 0 || id === open) {
        void device.sync(id);
      }
    }
  }
  const syncSome = () => void syncTrips();
  const refresh = () => {
    void device.refreshTrips();
    syncSome();
  };

  refresh();
  window.addEventListener('online', refresh);
  window.addEventListener('focus', syncSome);
  document.addEventListener('visibilitychange', () => visible() && syncSome());
  setInterval(() => visible() && syncSome(), 30_000);
});
