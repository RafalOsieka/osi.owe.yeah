// The app's service worker registration, as `$swRegistration`, for the "New version" toast
// (`useAppUpdatePrompt`) to look for a new version or drop the old one. The PWA module hands it
// over only through its `service-worker:registered` hook, once; this plugin runs before the
// module's (`enforce: 'post'`), so it can't miss it. Stays empty where the PWA is off (Vitest).
export default defineNuxtPlugin((nuxtApp) => {
  const registration = shallowRef<ServiceWorkerRegistration>();
  nuxtApp.hook('service-worker:registered', (data) => {
    registration.value = data.registration;
  });
  return { provide: { swRegistration: registration } };
});
