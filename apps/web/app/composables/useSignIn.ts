import {
  PROVIDERS,
  meResponseSchema,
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
// The signed-in Account as the server last said it during this run of the app.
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
 * server (`/api/me`) whether the device is signed in, and which providers it offers. Until it
 * answers, the device is what it last heard, or `checking` the first time; offline, or without
 * an answer, it stays what it last heard. A device that was signed in and is refused now is
 * `expired`, as it is once the device's sync is refused later on. Back from a sign-in, the
 * address gets the fragment it started with again.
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

  // A connection that hangs counts as none, so a first open isn't blank for minutes.
  const response = await syncApi
    .raw('/api/me', { ignoreResponseError: true, timeout: 10_000 })
    .catch(() => null);
  if (response?.status === 401) {
    if (remembered) return expire();
    localStorage.removeItem(SIGNED_IN_KEY);
    status.value = 'signedOut';
    return;
  }
  if (!response?.ok) {
    status.value = remembered ?? 'signedOut';
    return;
  }
  localStorage.setItem(SIGNED_IN_KEY, 'true');
  account.value = meResponseSchema.safeParse(response._data).data ?? null;
  status.value = 'signedIn';
}

/**
 * Signing in, for the app's screens: whether the device is signed in (`SignInStatus`), the
 * signed-in Account once the server has said it in this run of the app (`null` before, and
 * offline), why the last sign-in was refused, the providers the server offers, and where a
 * provider's button starts a sign-in. The first call checks the device (`check`); the app
 * makes it as it opens.
 */
export function useSignIn() {
  if (!checked) {
    checked = true;
    void check();
  }
  const route = useRoute();
  const router = useRouter();

  return {
    status: readonly(status),
    account: readonly(account),
    refusal: readonly(refusal),
    providers: readonly(providers),

    /** The address that starts a sign-in with `provider`, returning to the page shown now. */
    startHref(provider: Provider): string {
      const returnTo = router.resolve({ path: route.path, query: route.query }).fullPath;
      return `/auth/${provider}?${new URLSearchParams({ returnTo })}`;
    },

    /** Forgets why the last sign-in was refused, so the sign-in screen offers every provider. */
    dismissRefusal(): void {
      refusal.value = null;
    },

    /** Keeps the fragment of the page shown now for when the sign-in returns to it. */
    keepFragment(): void {
      if (!route.hash) return;
      const startedFrom = { path: route.path, hash: route.hash };
      sessionStorage.setItem(STARTED_FROM_KEY, JSON.stringify(startedFrom));
    },
  };
}
