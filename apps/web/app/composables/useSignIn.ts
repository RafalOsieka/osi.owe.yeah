import {
  PROVIDERS,
  providersResponseSchema,
  signInRefusalSchema,
  type MeResponse,
  type Provider,
  type SignInRefusal,
} from '@osi/owe-yeah-domain';
import { z } from 'zod';

/**
 * Whether this device is signed in: `expired` once the server refused the session of a device
 * that was signed in (it expired, or the device lost it), which keeps its Trips and queued
 * changes until signing in again; `checking` while a device that wasn't asks the server, so
 * the app shows neither the sign-in screen nor a page yet.
 */
export type SignInStatus = 'signedIn' | 'expired' | 'signedOut' | 'checking';

// The server's last answer, so the app opens signed in, or expired, offline too: `true` or
// `expired`. Only a hint for the screens: the session itself is the HttpOnly cookie, which
// every request carries.
const SIGNED_IN_KEY = 'owe-yeah:signed-in';
// The page a sign-in started from, with the fragment of its address, which the server never
// sees: kept in this tab until the sign-in returns.
const STARTED_FROM_KEY = 'owe-yeah:sign-in-from';
const startedFromSchema = z.object({ path: z.string(), hash: z.string() });
// The providers the server last offered, so the sign-in screen has its buttons offline too.
const PROVIDERS_KEY = 'owe-yeah:providers';

const status = ref<SignInStatus>('checking');
// The Account the session is, as the server last said it during this run of the app.
const account = ref<MeResponse | null>(null);
const refusal = ref<SignInRefusal | null>(null);
const providers = ref<readonly Provider[]>([]);
let checked = false;

/**
 * The providers the server offered when last asked, or every one before it ever answered, so
 * the sign-in screen has buttons while it asks, and offline.
 */
function rememberedProviders(): readonly Provider[] {
  try {
    return providersResponseSchema.parse(JSON.parse(localStorage.getItem(PROVIDERS_KEY) ?? ''))
      .providers;
  } catch {
    return PROVIDERS;
  }
}

/** Asks the server which providers it offers (`/api/providers`), and remembers the answer. */
async function askProviders(): Promise<void> {
  const answer = providersResponseSchema.parse(await syncApi('/api/providers'));
  providers.value = answer.providers;
  localStorage.setItem(PROVIDERS_KEY, JSON.stringify(answer));
}

/** Whether the device was signed in, or expired, as the server last said. */
function rememberedStatus(): 'signedIn' | 'expired' | null {
  const remembered = localStorage.getItem(SIGNED_IN_KEY);
  if (remembered === 'true') return 'signedIn';
  return remembered === 'expired' ? 'expired' : null;
}

/** Notes that the server refused the session of a device that was signed in. */
function expire(): void {
  localStorage.setItem(SIGNED_IN_KEY, 'expired');
  status.value = 'expired';
}

/** The refusal the sign-in callback put in the address's fragment, if it did. */
function refusalIn(hash: string): SignInRefusal | null {
  const parsed = signInRefusalSchema.safeParse(
    Object.fromEntries(new URLSearchParams(hash.slice(1))),
  );
  return parsed.success ? parsed.data : null;
}

/** The page the sign-in that just returned started from, taken once. */
function takeStartedFrom(): z.infer<typeof startedFromSchema> | null {
  const kept = sessionStorage.getItem(STARTED_FROM_KEY);
  sessionStorage.removeItem(STARTED_FROM_KEY);
  try {
    return startedFromSchema.parse(JSON.parse(kept ?? ''));
  } catch {
    return null;
  }
}

/**
 * Checks the device once, on app open: takes a sign-in refusal from the address, and asks the
 * server whether the device is signed in, as which Account (`Device.checkAccount`), and which
 * providers it offers. Until it answers, the device is what it last heard, or `checking` the
 * first time; offline, or without an answer, it stays what it last heard. A device that was
 * signed in and is refused now is `expired`, as it is once the device's sync is refused later
 * on, and so is one asking what to do with another Account's unsent changes. Back from a
 * sign-in, the address gets the fragment it started with again.
 */
async function check(): Promise<void> {
  const router = useRouter();
  providers.value = rememberedProviders();
  // Offline, or a server that can't answer: the remembered providers stand.
  void askProviders().catch(() => {});
  const remembered = rememberedStatus();
  status.value = remembered ?? (navigator.onLine ? 'checking' : 'signedOut');
  watch(
    useDevice().signedOut,
    (signedOut) => {
      if (signedOut && status.value === 'signedIn') expire();
    },
    { immediate: true },
  );

  await router.isReady();
  const opened = router.currentRoute.value;
  refusal.value = refusalIn(opened.hash);
  // Back from a sign-in, refused or not, the address gets the fragment it started with again,
  // e.g. an Invitation's token, in place of the refusal's.
  const startedFrom = takeStartedFrom();
  const hash = startedFrom?.path === opened.path ? startedFrom.hash : '';
  if (refusal.value || (hash && !opened.hash)) {
    await router.replace({ path: opened.path, query: opened.query, hash });
  }

  const checked = await useDevice().checkAccount();
  if (checked === 'signedOut') {
    if (remembered) return expire();
    signedOut();
    return;
  }
  if (checked === 'unreachable') {
    status.value = remembered ?? 'signedOut';
    return;
  }
  account.value = checked.account;
  if (checked.status === 'otherAccount') return expire();
  signedIn();
}

function signedIn(): void {
  localStorage.setItem(SIGNED_IN_KEY, 'true');
  status.value = 'signedIn';
}

function signedOut(): void {
  localStorage.removeItem(SIGNED_IN_KEY);
  account.value = null;
  status.value = 'signedOut';
}

/**
 * Signing in and out, for the app's screens: whether the device is signed in (`SignInStatus`),
 * the Account the session is once the server has said it in this run of the app (`null` before,
 * and offline; the Account whose data the device holds is `Device.readAccount`), why the last
 * sign-in was refused, the providers the server offers, where a provider's button starts a
 * sign-in, signing out, and the answers to another Account's unsent changes. The first call
 * checks the device (`check`); the app makes it as it opens.
 */
export function useSignIn() {
  if (!checked) {
    checked = true;
    void check();
  }
  const router = useRouter();
  // The router's own route rather than `useRoute()`, which outside a page (the sign-in screen
  // in place of one) only follows a page that finished rendering.
  const route = router.currentRoute;

  return {
    status: readonly(status),
    account: readonly(account),
    refusal: readonly(refusal),
    providers: readonly(providers),

    /** The address that starts a sign-in with `provider`, returning to the page shown now. */
    startHref(provider: Provider): string {
      const { path, query } = route.value;
      const returnTo = router.resolve({ path, query }).fullPath;
      return `/auth/${provider}?${new URLSearchParams({ returnTo })}`;
    },

    /** Forgets why the last sign-in was refused, so the sign-in screen offers every provider. */
    dismissRefusal(): void {
      refusal.value = null;
    },

    /**
     * Signs out (`Device.signOut`), resolving to how it went: once signed out, the device shows
     * the sign-in screen.
     */
    async signOut(options?: { discardHeld?: boolean }): Promise<'signedOut' | 'held'> {
      const result = await useDevice().signOut(options);
      if (result === 'signedOut') signedOut();
      return result;
    },

    /**
     * Delete and continue, over another Account's unsent changes (`Device.otherAccount`): the
     * device forgets them and syncs as the Account signed in now.
     */
    async continueAsOtherAccount(): Promise<void> {
      await useDevice().continueAsOtherAccount();
      signedIn();
    },

    /**
     * Cancel, over another Account's unsent changes: the device signs the Account signed in now
     * out again and keeps them, waiting for their own Account as for an expired session.
     */
    async keepPreviousAccount(): Promise<void> {
      await useDevice().keepPreviousAccount();
      account.value = null;
    },

    /** Keeps the fragment of the page shown now for when the sign-in returns to it. */
    keepFragment(): void {
      const { path, hash } = route.value;
      if (!hash) return;
      const startedFrom = { path, hash };
      sessionStorage.setItem(STARTED_FROM_KEY, JSON.stringify(startedFrom));
    },
  };
}
