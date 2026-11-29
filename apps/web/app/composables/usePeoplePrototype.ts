import type { Participant } from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';
import { accountPrototypeState } from './useAccountPrototype';

// PROTOTYPE, throw away (Accounts map: "How does managing a Trip's people look on a phone?").
// Stand-in Accounts, roles and Invitations over the open Trip's real Participants, kept in
// memory only: nothing here reaches the device store or the server. The claimed Participant is
// "you"; the others are dealt out in Trip order: an Account (Owner or Admin), an Account, an
// Invitation with an email, a link-only Invitation, then Participants without an Account.
// "View as" and "Online" come from the floating prototype bar.

export type Role = 'owner' | 'admin' | 'member';

export interface StubInvitation {
  email: string | null;
  /** Only known on the device that created or replaced it: the server keeps the hash. */
  link: string | null;
}

export interface Person {
  participant: Participant;
  you: boolean;
  account: boolean;
  /** `null` without an Account. */
  role: Role | null;
  invitation: StubInvitation | null;
}

export interface PendingInvitation {
  id: string;
  trip: string;
  as: string;
  faces: Participant[];
}

interface Stub {
  account: boolean;
  role: Role | null;
  invitation: StubInvitation | null;
}

const state = reactive({
  viewer: 'owner' as Role,
  online: true,
  seededFor: '' as string,
  stubs: new Map<string, Stub>(),
  extra: [] as Participant[],
  removed: new Set<string>(),
  pending: [
    {
      id: 'lisbon',
      trip: 'Lisbon 2027',
      as: 'Kasia',
      faces: [
        { id: '0193f0e0-0000-7000-8000-000000000001', name: 'Ola' },
        { id: '0193f0e0-0000-7000-8000-000000000002', name: 'Kasia' },
        { id: '0193f0e0-0000-7000-8000-000000000003', name: 'Bartek' },
      ],
    },
  ] as PendingInvitation[],
});

const fakeLink = () => `https://oweyeah.app/invitations/${uuidv7()}#${uuidv7().slice(-12)}`;

function seed(participants: readonly Participant[], youId: string | null, viewer: Role): void {
  state.stubs.clear();
  state.extra = [];
  state.removed.clear();
  const others = participants.filter(({ id }) => id !== youId);
  // Read-only through an Invitation, "you" is its Participant, still without an Account.
  const invitation = accountPrototypeState.invitation;
  if (youId && accountPrototypeState.readOnly && invitation) {
    state.stubs.set(youId, {
      account: false,
      role: null,
      invitation: { email: invitation.email, link: null },
    });
  } else if (youId) state.stubs.set(youId, { account: true, role: viewer, invitation: null });
  others.forEach((participant, index) => {
    const email = `${participant.name.toLocaleLowerCase().replace(/\s+/g, '.')}@gmail.com`;
    const stub: Stub =
      index === 0
        ? { account: true, role: viewer === 'owner' ? 'admin' : 'owner', invitation: null }
        : index === 1
          ? { account: true, role: viewer === 'member' ? 'admin' : 'member', invitation: null }
          : index === 2
            ? { account: false, role: null, invitation: { email, link: null } }
            : index === 3
              ? { account: false, role: null, invitation: { email: null, link: null } }
              : { account: false, role: null, invitation: null };
    state.stubs.set(participant.id, stub);
  });
}

/** The prototype's people, roles and actions for the open Trip. */
export function usePeoplePrototype() {
  const { trip, claim } = useOpenTrip();
  const toast = useToast();

  const key = computed(() => `${trip.value.id}:${claim.value?.id ?? ''}:${state.viewer}:${accountPrototypeState.readOnly}`);
  watch(
    key,
    (now) => {
      if (state.seededFor === now) return;
      seed(trip.value.participants, claim.value?.id ?? null, state.viewer);
      state.seededFor = now;
    },
    { immediate: true },
  );

  const people = computed<Person[]>(() =>
    [...trip.value.participants, ...state.extra]
      .filter(({ id }) => !state.removed.has(id))
      .map((participant) => {
        const stub = state.stubs.get(participant.id) ?? {
          account: false,
          role: null,
          invitation: null,
        };
        return { participant, you: participant.id === claim.value?.id, ...stub };
      }),
  );
  // Owner first, then Admins, then the other Accounts, then everyone without one.
  const rank = (person: Person) =>
    person.role === 'owner' ? 0 : person.role === 'admin' ? 1 : person.account ? 2 : 3;
  const sorted = computed(() => [...people.value].sort((a, b) => rank(a) - rank(b)));

  const me = computed(() => people.value.find(({ you }) => you) ?? null);
  const myRole = computed(() => me.value?.role ?? 'member');
  const isAdmin = computed(() => myRole.value !== 'member');
  const isOwner = computed(() => myRole.value === 'owner');
  const accounts = computed(() => people.value.filter(({ account }) => account));
  /** Who an Invitation can be for: Participants without an Account. */
  const invitable = computed(() => people.value.filter(({ account }) => !account));

  const stub = (id: string) => {
    const found = state.stubs.get(id);
    if (found) return found;
    const created: Stub = { account: false, role: null, invitation: null };
    state.stubs.set(id, created);
    return created;
  };
  const done = (title: string) => toast.add({ title, icon: 'i-lucide-check' });

  return {
    state,
    people,
    sorted,
    me,
    myRole,
    isAdmin,
    isOwner,
    accounts,
    invitable,
    online: computed(() => state.online),
    /** Creates (or, for a Participant who has one, replaces) the Invitation; returns its link. */
    invite(target: { id: string } | { name: string }, email: string | null): string {
      let id: string;
      if ('id' in target) id = target.id;
      else {
        id = uuidv7();
        state.extra.push({ id, name: target.name });
      }
      const link = fakeLink();
      stub(id).invitation = { email, link };
      return link;
    },
    replace(id: string): string {
      const link = fakeLink();
      const current = stub(id).invitation;
      stub(id).invitation = { email: current?.email ?? null, link };
      return link;
    },
    revoke(id: string): void {
      stub(id).invitation = null;
      done('Invitation revoked');
    },
    setEmail(id: string, email: string | null): void {
      const current = stub(id).invitation;
      if (current) current.email = email;
      done(email ? 'Email added to the Invitation' : 'Email removed');
    },
    makeAdmin(id: string): void {
      stub(id).role = 'admin';
      done('Now an Admin');
    },
    removeAdmin(id: string): void {
      stub(id).role = 'member';
      done('No longer an Admin');
    },
    handOver(id: string): void {
      const you = me.value;
      stub(id).role = 'owner';
      if (you) stub(you.participant.id).role = 'admin';
      state.viewer = 'admin';
      state.seededFor = key.value;
      done('Ownership handed over');
    },
    stepDown(): void {
      const you = me.value;
      if (you) stub(you.participant.id).role = 'member';
      state.viewer = 'member';
      state.seededFor = key.value;
      done('You are no longer an Admin');
    },
    removeAccount(id: string): void {
      Object.assign(stub(id), { account: false, role: null, invitation: null });
      done('Account removed from the Trip');
    },
    removeParticipant(id: string): void {
      state.removed.add(id);
      done('Participant removed');
    },
    leave(): void {
      done('Left the Trip (prototype: nothing happened)');
    },
  };
}

/** The prototype bar's controls and My Trips' pending Invitations, outside an open Trip. */
export function usePeoplePrototypeState() {
  const toast = useToast();
  return {
    state,
    answer(id: string, joined: boolean): void {
      const pending = state.pending.find((invitation) => invitation.id === id);
      state.pending = state.pending.filter((invitation) => invitation.id !== id);
      if (pending) {
        toast.add({
          title: joined ? `Joined ${pending.trip} as ${pending.as}` : 'Invitation declined',
          icon: 'i-lucide-check',
        });
      }
    },
    resetPending(): void {
      state.pending = [
        {
          id: 'lisbon',
          trip: 'Lisbon 2027',
          as: 'Kasia',
          faces: [
            { id: '0193f0e0-0000-7000-8000-000000000001', name: 'Ola' },
            { id: '0193f0e0-0000-7000-8000-000000000002', name: 'Kasia' },
            { id: '0193f0e0-0000-7000-8000-000000000003', name: 'Bartek' },
          ],
        },
      ];
    },
  };
}

/** A confirmation the prototype asks before an action that needs one. */
export interface Confirm {
  title: string;
  description: string;
  label: string;
  danger?: boolean;
  /** Why it can't be done now; shown in place of the button. */
  blocked?: string | null;
  note?: string | null;
  run: () => void;
}

const sheets = reactive({
  confirm: null as Confirm | null,
  /** The Invitation link just made, shown this once. */
  link: null as { name: string; link: string; email: string | null } | null,
});

/** The prototype's shared sheets: a confirmation, and the link of a new Invitation. */
export function usePrototypeSheets() {
  return {
    sheets,
    ask(confirm: Confirm): void {
      sheets.confirm = confirm;
    },
    showLink(name: string, link: string, email: string | null): void {
      sheets.link = { name, link, email };
    },
  };
}

/** One thing you can do to a person, as every variant lists it. */
export interface PersonAction {
  id: string;
  label: string;
  icon: string;
  danger?: boolean;
  /** Online only, never queued. */
  online: boolean;
  /** `invite` and `email` open the variant's own Invitation form instead of running. */
  form?: 'invite' | 'email';
  run?: () => void;
}

/**
 * What the viewer can do to `person`, by the rules in "What can the creator, an admin and
 * everyone else in a Trip do?" and "How does an account get into a Trip?". Correcting a name is
 * left out: everyone can, and every variant shows it its own way.
 */
export function usePersonActions() {
  const people = usePeoplePrototype();
  const { ask, showLink } = usePrototypeSheets();
  const { trip } = useOpenTrip();

  function actionsFor(person: Person): PersonAction[] {
    const name = person.participant.name;
    const id = person.participant.id;
    const actions: PersonAction[] = [];
    if (person.you) {
      if (people.isOwner.value) {
        actions.push({
          id: 'handOver',
          label: 'Hand over ownership',
          icon: 'i-lucide-crown',
          online: true,
          form: 'invite',
        });
      } else if (people.isAdmin.value) {
        actions.push({
          id: 'stepDown',
          label: 'Step down as Admin',
          icon: 'i-lucide-shield-off',
          online: true,
          run: () =>
            ask({
              title: 'Step down as Admin?',
              description:
                'You stay in the Trip and keep editing every Expense. Another Admin can make you an Admin again.',
              label: 'Step down',
              run: people.stepDown,
            }),
        });
      }
      const onlyAccount = people.accounts.value.length === 1;
      actions.push({
        id: 'leave',
        label: 'Leave Trip',
        icon: 'i-lucide-log-out',
        danger: true,
        online: true,
        run: () =>
          ask({
            title: `Leave ${trip.value.name}?`,
            description: `You stay in the Trip as ${name}, with your Expenses and Balance, but without your Account. The Trip leaves this device and My Trips. Coming back takes a new Invitation from an Admin.`,
            label: 'Leave Trip',
            danger: true,
            blocked: !people.isOwner.value
              ? null
              : onlyAccount
                ? "You're the only one with an Account in this Trip, so you can't leave it."
                : "You're the Owner. Hand over ownership to someone first, then you can leave.",
            run: people.leave,
          }),
      });
      return actions;
    }
    if (!people.isAdmin.value) return actions;

    if (!person.account) {
      if (!person.invitation) {
        actions.push({ id: 'invite', label: 'Invite', icon: 'i-lucide-send', online: true, form: 'invite' });
      } else {
        actions.push({
          id: 'replace',
          label: 'Replace link',
          icon: 'i-lucide-refresh-cw',
          online: true,
          run: () =>
            ask({
              title: 'Replace the link?',
              description: `The current link to ${name}'s Invitation stops working, and you get a new one to send.`,
              label: 'Replace link',
              run: () => showLink(name, people.replace(id), person.invitation?.email ?? null),
            }),
        });
        actions.push({
          id: 'email',
          label: person.invitation.email ? 'Change email' : 'Add email',
          icon: 'i-lucide-mail',
          online: true,
          form: 'email',
        });
        actions.push({
          id: 'revoke',
          label: 'Revoke Invitation',
          icon: 'i-lucide-link-2-off',
          online: true,
          run: () =>
            ask({
              title: `Revoke ${name}'s Invitation?`,
              description: `The link stops working: no one can join as ${name} or see the Trip through it.`,
              label: 'Revoke',
              danger: true,
              run: () => people.revoke(id),
            }),
        });
      }
      actions.push({
        id: 'removeParticipant',
        label: 'Remove from Trip',
        icon: 'i-lucide-user-minus',
        danger: true,
        online: false,
        run: () =>
          ask({
            title: `Remove ${name}?`,
            description: person.invitation
              ? `${name} is removed from the Trip, and their Invitation stops working.`
              : `${name} is removed from the Trip.`,
            label: 'Remove',
            danger: true,
            run: () => people.removeParticipant(id),
          }),
      });
      return actions;
    }

    if (person.role === 'member') {
      actions.push({
        id: 'makeAdmin',
        label: 'Make Admin',
        icon: 'i-lucide-shield-check',
        online: true,
        run: () =>
          ask({
            title: `Make ${name} an Admin?`,
            description: `${name} can then invite people, remove them, make Admins, and change the Trip name and Trip currency.`,
            label: 'Make Admin',
            run: () => people.makeAdmin(id),
          }),
      });
    } else if (person.role === 'admin') {
      actions.push({
        id: 'removeAdmin',
        label: 'Remove Admin',
        icon: 'i-lucide-shield-off',
        online: true,
        run: () =>
          ask({
            title: `Remove ${name} as Admin?`,
            description: `${name} stays in the Trip and keeps editing every Expense.`,
            label: 'Remove Admin',
            run: () => people.removeAdmin(id),
          }),
      });
    }
    if (people.isOwner.value) {
      actions.push({
        id: 'handOverTo',
        label: `Make ${name} the Owner`,
        icon: 'i-lucide-crown',
        online: true,
        run: () =>
          ask({
            title: `Make ${name} the Owner?`,
            description: `It takes effect at once, and ${name} doesn't have to accept. You stay an Admin, and can then step down or leave.`,
            label: 'Hand over ownership',
            run: () => people.handOver(id),
          }),
      });
    }
    if (person.role !== 'owner') {
      actions.push({
        id: 'removeAccount',
        label: 'Remove from Trip',
        icon: 'i-lucide-user-minus',
        danger: true,
        online: true,
        run: () =>
          ask({
            title: `Remove ${name}'s Account?`,
            description: `${name} stays in the Trip with their Expenses and Balance, as a Participant without an Account. The Trip leaves their devices. They can come back with a new Invitation.`,
            label: 'Remove',
            danger: true,
            run: () => people.removeAccount(id),
          }),
      });
    }
    return actions;
  }

  /** The line under a person's name: what everyone sees, plus the Invitation for Admins. */
  function statusOf(person: Person): string | null {
    if (person.account) return null;
    if (!people.isAdmin.value) return 'No Account';
    if (!people.online.value) return 'No Account · Invitation needs a connection';
    if (!person.invitation) return 'No Account';
    return person.invitation.email ? `Invited · ${person.invitation.email}` : 'Invited · read-only link';
  }

  return { ...people, ask, showLink, actionsFor, statusOf };
}
