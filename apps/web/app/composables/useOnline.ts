/** Whether the browser says it is online, kept current while the calling component is mounted. */
export function useOnline(): Readonly<Ref<boolean>> {
  const online = ref(navigator.onLine);
  const goneOnline = () => (online.value = true);
  const goneOffline = () => (online.value = false);
  onMounted(() => {
    window.addEventListener('online', goneOnline);
    window.addEventListener('offline', goneOffline);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('online', goneOnline);
    window.removeEventListener('offline', goneOffline);
  });
  return readonly(online);
}
