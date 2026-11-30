import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import App from '../../app/app.vue';

describe('an unknown path', () => {
  // Signed in, so the app shows its pages rather than the sign-in screen.
  beforeAll(() => {
    registerEndpoint('/api/me', () => ({
      id: '019a0000-0000-7000-8000-000000000001',
      name: 'Alex',
      email: 'alex@example.com',
      provider: 'google',
    }));
  });

  afterEach(async () => {
    await useNuxtApp().$i18n.setLocale('en');
  });

  it('says the page does not exist, in the app layout, with a way to My Trips', async () => {
    const wrapper = await mountSuspended(App, { route: '/nonexistent-page' });

    await vi.waitFor(() => expect(wrapper.find('main h1').exists()).toBe(true));
    expect(wrapper.find('header').text()).toContain('Owe Yeah');
    expect(wrapper.find('main h1').text()).toBe("This page doesn't exist.");
    expect(wrapper.find('main a[href="/"]').text()).toBe('My Trips');
  });

  it("says so in the device language, also under a real page's path", async () => {
    await useNuxtApp().$i18n.setLocale('pl');

    const wrapper = await mountSuspended(App, { route: '/trips/new/nonexistent' });

    await vi.waitFor(() => expect(wrapper.find('main h1').exists()).toBe(true));
    expect(wrapper.find('main h1').text()).toBe('Ta strona nie istnieje.');
    expect(wrapper.find('main a[href="/"]').text()).toBe('Moje podróże');
  });
});
