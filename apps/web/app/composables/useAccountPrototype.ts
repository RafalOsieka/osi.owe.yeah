import type { Participant } from '@osi/owe-yeah-domain';

// PROTOTYPE, throw away (Accounts map: "How do signing in and the read-only view look on a
// phone?"). Stand-in Accounts, sessions and Invitations, kept in memory and in this tab's
// sessionStorage: nothing here reaches the device store or the server. The floating bar (`PrototypeAccountBar`) picks the
// variant and the scenario: signed out, signed in or session expired; what the next sign-in
// does (allowed, refused by the Allowlist, or a different Account); unsent and held changes.
// Online comes from the people prototype's state, so both prototypes share one switch.

export type Variant = 'A' | 'B' | 'C';
export type Auth = 'signedOut' | 'signedIn' | 'expired';
export type Outcome = 'allowed' | 'refused' | 'otherAccount';
export type Provider = 'google' | 'microsoft';

export const VARIANTS = [
  { key: 'A', name: 'Pages' },
  { key: 'B', name: 'Trip first' },
  { key: 'C', name: 'Sheets' },
] as const;

export interface StubAccount {
  name: string;
  email: string;
  provider: Provider;
}

/** The Invitation someone opened: its Trip, its Participant and its email, if any. */
export interface OpenedInvitation {
  tripId: string;
  tripName: string;
  participant: Participant;
  email: string | null;
  faces: Participant[];
}

const ANIA: StubAccount = { name: 'Ania Nowak', email: 'ania.nowak@gmail.com', provider: 'google' };
const TOMEK: StubAccount = {
  name: 'Tomek Wiśniewski',
  email: 'tomek.w@outlook.com',
  provider: 'microsoft',
};

/** Read by the people prototype, so "you" has no Account in the read-only view. */
export const accountPrototypeState = reactive({
  variant: 'A' as Variant,
  auth: 'signedOut' as Auth,
  outcome: 'allowed' as Outcome,
  unsent: 3,
  held: 0,
  account: ANIA as StubAccount,
  /** The Invitation being looked at or answered. */
  invitation: null as OpenedInvitation | null,
  /** Set while the Invitation's Trip is open read-only, without an Account. */
  readOnly: false,
  /** The Participant who is "you" after joining through the Invitation. */
  joinedAs: null as { tripId: string; participant: Participant } | null,
  /** The refused sign-in screen, shown instead of the page. */
  refused: null as { email: string } | null,
  signingIn: null as Provider | null,
  signInSheet: false,
  otherAccountSheet: false,
  signOutSheet: false,
  /** Variant C opens the read-only Trip with its Join sheet once. */
  joinSheetShown: false,
  /** My Trips' Notice for a Trip the Account is no longer in. */
  noLongerIn: false,
});

const state = accountPrototypeState;
let initialised = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The prototype's Account, session and Invitation, and the actions on them. */
export function useAccountPrototype() {
  const route = useRoute();
  const router = useRouter();
  const toast = useToast();
  const people = usePeoplePrototypeState();

  if (!initialised) {
    initialised = true;
    // The scenario survives a reload (this tab only), so trying it by hand doesn't sign out.
    const KEPT = ['variant', 'auth', 'outcome', 'unsent', 'held', 'account', 'invitation', 'readOnly', 'joinedAs', 'noLongerIn'] as const;
    try {
      const kept = sessionStorage.getItem('prototype-account');
      if (kept) Object.assign(state, JSON.parse(kept));
    } catch {}
    watch(
      () => JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, state[key]]))),
      (json) => {
        try {
          sessionStorage.setItem('prototype-account', json);
        } catch {}
      },
    );
    Object.assign(window, { __accountPrototype: state });
    const asked = VARIANTS.find(({ key }) => key === route.query.variant);
    if (asked) state.variant = asked.key;
  }

  const online = computed({
    get: () => people.state.online,
    set: (value: boolean) => (people.state.online = value),
  });

  /** Whether the open Trip is the Invitation's, seen without an Account. */
  const isReadOnly = computed(
    () =>
      state.readOnly &&
      state.invitation !== null &&
      route.params.id === state.invitation.tripId,
  );

  function setVariant(variant: Variant): void {
    state.variant = variant;
    void router.replace({ query: { ...route.query, variant } });
  }

  function finishSignIn(account: StubAccount): void {
    state.account = account;
    state.auth = 'signedIn';
    state.refused = null;
    state.signInSheet = false;
    const invitation = state.invitation;
    if (invitation && (state.readOnly || route.path.startsWith('/prototype-invitations'))) {
      // Another email than the Invitation's keeps the read-only view, now signed in.
      if (account === TOMEK || !invitation.email) {
        toast.add({
          title: `${account.email} isn't the email this Invitation is for`,
          description: `You still see ${invitation.tripName} read-only.`,
          icon: 'i-lucide-eye',
        });
        if (!state.readOnly) continueWithout();
        return;
      }
      state.account = { name: 'Kasia Nowak', email: invitation.email, provider: account.provider };
      state.readOnly = false;
      state.joinedAs = { tripId: invitation.tripId, participant: invitation.participant };
      people.state.viewer = 'member';
      people.state.seededFor = '';
      toast.add({
        title: `You joined ${invitation.tripName} as ${invitation.participant.name}`,
        icon: 'i-lucide-check',
      });
      void router.replace(`/trips/${invitation.tripId}`);
      return;
    }
    toast.add({ title: `Signed in as ${account.name}`, icon: 'i-lucide-check' });
  }

  /** The provider round trip, stood in by a short wait, then what the scenario says. */
  async function signIn(provider: Provider): Promise<void> {
    if (!online.value || state.signingIn) return;
    state.signingIn = provider;
    await sleep(800);
    state.signingIn = null;
    if (state.outcome === 'refused') {
      state.signInSheet = false;
      state.refused = { email: 'kasia.nowak@o2.pl' };
      return;
    }
    if (state.outcome === 'otherAccount' && state.auth === 'expired' && state.unsent > 0) {
      state.signInSheet = false;
      state.otherAccountSheet = true;
      return;
    }
    finishSignIn(state.outcome === 'otherAccount' ? TOMEK : { ...ANIA, provider });
  }

  /** Sees the Invitation's Trip read-only, without an Account. */
  function continueWithout(): void {
    const invitation = state.invitation;
    if (!invitation) return;
    state.refused = null;
    state.signInSheet = false;
    state.readOnly = true;
    people.state.viewer = 'member';
    people.state.seededFor = '';
    void router.replace(`/trips/${invitation.tripId}`);
  }

  return {
    state,
    online,
    isReadOnly,
    setVariant,
    signIn,
    /** Continues after the different-Account prompt: the device's unsent changes go. */
    deleteAndContinue(): void {
      state.otherAccountSheet = false;
      state.unsent = 0;
      finishSignIn(TOMEK);
    },
    /** Cancels the different-Account prompt: signs out again and keeps the device's data. */
    keepData(): void {
      state.otherAccountSheet = false;
      state.auth = 'expired';
    },
    /** From the refused screen: back to the sign-in buttons. */
    anotherAccount(): void {
      state.refused = null;
      if (state.readOnly || state.invitation) state.signInSheet = state.readOnly;
    },
    continueWithout,
    signedOut(): void {
      state.auth = 'signedOut';
      state.signOutSheet = false;
      state.unsent = 0;
      state.held = 0;
      state.joinedAs = null;
      void router.replace('/');
    },
  };
}
