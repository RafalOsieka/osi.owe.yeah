import type {
  InvitationRequest,
  NewInvitation,
  Participant,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { accounts, allowlist, trips } from '../../../server/db/schema';
import { createInvitations } from '../../../server/trip/invitations';
import type { Invitations } from '../../../server/trip/invitations';
import { createTripMembers } from '../../../server/trip/members';
import type { TripMembers } from '../../../server/trip/members';
import { createRates } from '../../../server/trip/rates';
import { createTripSync } from '../../../server/trip/sync';
import type { TripSync } from '../../../server/trip/sync';
import { startFrankfurter } from '../../e2e/harness/frankfurter';
import { describeWithDocker } from '../../e2e/harness/postgres';
import {
  change,
  creation,
  newTrip,
  participant,
  participantChange,
  plainExpense,
} from '../../e2e/harness/trip-builders';
import { join, newAccount, useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

/** A Participant the Trip has, as an Invitation names them. */
const existing = ({ id }: Participant) => ({ kind: 'existing', id }) as const;

/** Someone new, as an Invitation names them for the Trip to add. */
const someoneNew = (named: Participant) => ({ kind: 'new', ...named }) as const;

// The rate provider the Trip sync's rates fetch from.
const frankfurter = await startFrankfurter();
afterAll(frankfurter.close);

/** An email no Account of this file's database has yet, lowercased as verified ones are. */
function newEmail(name: string): string {
  return `${name}-${uuidv7()}@example.com`;
}

describeDb('Invitations', () => {
  const db = useMigratedDatabase();
  let members: TripMembers;
  let sync: TripSync;
  let invitations: Invitations;

  beforeAll(() => {
    members = createTripMembers(db());
    sync = createTripSync(db(), createRates(db(), frankfurter.url), { async notifyAffected() {} });
    invitations = createInvitations(db());
  });

  /** Pushes changes as the Account `account`, as the push route does, expecting all accepted. */
  async function push(tripId: string, account: string, ...changes: ReturnType<typeof creation>) {
    const envelope = { changes };
    const membership = await members.openForPush(tripId, account, envelope);
    if (!membership || membership === 'tooManyTrips') {
      throw new Error('The push was refused');
    }
    const { results } = await sync.push(membership.trip.id, membership.you, envelope);
    expect(results.every(({ status }) => status === 'accepted')).toBe(true);
  }

  /** The Trip as the Account `account` pulls it, with who it says "you" is. */
  async function pulled(tripId: string, account: string) {
    const membership = await members.open(tripId, account);
    if (!membership) {
      throw new Error('The Account is not in the Trip');
    }
    const { trip, you } = await sync.pull(tripId, membership.you);
    return { ...trip!, you };
  }

  /** An Invitation the Admin `acting` makes, expecting it made. */
  async function invite(
    tripId: string,
    acting: string,
    request: InvitationRequest,
  ): Promise<NewInvitation> {
    const created = await invitations.create(tripId, acting, request);
    if ('refused' in created) {
      throw new Error(`The Invitation was refused: ${created.refused}`);
    }
    return created;
  }

  /** A new Account whose verified email is `email`: its id. */
  async function accountWith(email: string, name = 'Kasia'): Promise<string> {
    const account = await newAccount(db(), name);
    await db().update(accounts).set({ email }).where(eq(accounts.id, account));
    return account;
  }

  /**
   * "Croatia 2026" of Ania, its Owner through her Account (`anias`), and Kasia, a Participant
   * without an Account who paid an Expense Ania entered for her.
   */
  async function croatia() {
    const ania = participant('Ania');
    const kasia = participant('Kasia');
    const trip: TripWithParticipants = newTrip('Croatia 2026', [ania, kasia]);
    const anias = await newAccount(db(), 'Ania');
    const ferry = plainExpense(kasia, [ania, kasia], { title: 'Ferry' });
    await push(trip.id, anias, ...creation(trip), change(ferry));
    return { trip, anias, ania, kasia, ferry };
  }

  it('invites someone new, who joins the Trip at once, and shows the link to whoever holds it', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const before = (await pulled(trip.id, anias)).version;
    const bartek = participant('Bartek');
    const email = newEmail('bartek');

    const created = await invite(trip.id, ania.id, { participant: someoneNew(bartek), email });

    const onServer = await pulled(trip.id, anias);
    expect(onServer.participants).toEqual([ania, kasia, bartek]);
    expect(onServer.version).toBeGreaterThan(before);
    expect(await invitations.open(created.id, created.token)).toEqual({
      trip: { id: trip.id, name: 'Croatia 2026', currency: 'EUR' },
      you: bartek,
      participants: [ania, kasia, bartek],
      email,
    });
    // Invitations ignore the Allowlist, and never add to it.
    expect(await db().select().from(allowlist).where(eq(allowlist.email, email))).toEqual([]);
  });

  it('joins an Account with the email as the Participant, Expenses entered for them included', async () => {
    const { trip, anias, ania, kasia, ferry } = await croatia();
    const email = newEmail('kasia');
    const created = await invite(trip.id, ania.id, { participant: existing(kasia), email });
    const before = (await pulled(trip.id, anias)).version;
    const kasias = await accountWith(email);

    expect(await invitations.join(created.id, created.token, kasias)).toEqual({ tripId: trip.id });

    const asKasia = await pulled(trip.id, kasias);
    expect(asKasia.you).toBe(kasia.id);
    expect(asKasia.version).toBeGreaterThan(before);
    expect(asKasia.accounts).toContainEqual({ participantId: kasia.id, role: null });
    expect(asKasia.expenses).toMatchObject([{ id: ferry.id, mainPayerId: kasia.id }]);
    // Joined, the Invitation is dead.
    expect(await invitations.open(created.id, created.token)).toBeNull();
    expect(await invitations.join(created.id, created.token, kasias)).toBeNull();
  });

  it('joins only the email it names, keeping the Invitation for it', async () => {
    const { trip, ania, kasia } = await croatia();
    const named = await invite(trip.id, ania.id, {
      participant: existing(kasia),
      email: newEmail('kasia'),
    });
    const tomeks = await accountWith(newEmail('tomek'), 'Tomek');

    expect(await invitations.join(named.id, named.token, tomeks)).toEqual({
      refused: 'otherEmail',
    });
    expect(await members.open(trip.id, tomeks)).toBeNull();
    expect(await invitations.open(named.id, named.token)).toMatchObject({ you: kasia });

    const linkOnly = await invite(trip.id, ania.id, { participant: existing(kasia), email: null });
    expect(await invitations.join(linkOnly.id, linkOnly.token, tomeks)).toEqual({
      refused: 'otherEmail',
    });
  });

  it('opens the Trip for an Account in it already, as itself, keeping the Invitation', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const created = await invite(trip.id, ania.id, {
      participant: existing(kasia),
      email: newEmail('kasia'),
    });

    expect(await invitations.join(created.id, created.token, anias)).toEqual({ tripId: trip.id });
    expect((await pulled(trip.id, anias)).you).toBe(ania.id);
    expect(await invitations.open(created.id, created.token)).toMatchObject({ you: kasia });
  });

  it('shows the whole Trip read-only to whoever holds the link, as its Participant, without emails', async () => {
    const { trip, anias, ania, kasia, ferry } = await croatia();
    const email = newEmail('kasia');
    const created = await invite(trip.id, ania.id, { participant: existing(kasia), email });

    const seen = await invitations.readOnly(created.id, created.token);
    expect(seen).toEqual({ tripId: trip.id, you: kasia.id });
    // The Trip as its Accounts pull it, with the Invitation's Participant as you.
    const asKasia = await sync.pull(seen!.tripId, seen!.you);
    expect(asKasia.you).toBe(kasia.id);
    expect(asKasia.trip).toEqual((await sync.pull(trip.id, ania.id)).trip);
    expect(asKasia.trip?.expenses).toMatchObject([{ id: ferry.id, mainPayerId: kasia.id }]);
    expect(JSON.stringify(asKasia)).not.toContain('@');

    // Joined, the link shows nothing more, as it shows nothing for any Invitation that died.
    await invitations.join(created.id, created.token, await accountWith(email));
    expect(await invitations.readOnly(created.id, created.token)).toBeNull();
    const linkOnly = await invite(trip.id, ania.id, {
      participant: someoneNew(participant('Bartek')),
      email: null,
    });
    expect(await invitations.readOnly(linkOnly.id, linkOnly.token)).toMatchObject({
      tripId: trip.id,
    });
    await invitations.revoke(trip.id, ania.id, linkOnly.id);
    expect(await invitations.readOnly(linkOnly.id, linkOnly.token)).toBeNull();
    expect((await pulled(trip.id, anias)).you).toBe(ania.id);
  });

  it('lets only an Admin invite, and only a Participant of the Trip without an Account', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const ola = participant('Ola');
    await push(trip.id, anias, participantChange(ola));
    await join(db(), await newAccount(db(), 'Ola'), ola.id);
    const create = (acting: Participant, participant: InvitationRequest['participant']) =>
      invitations.create(trip.id, acting.id, { participant, email: null });

    expect(await create(ola, existing(kasia))).toEqual({ refused: 'notAdmin' });
    expect(await create(ania, existing(ola))).toEqual({ refused: 'participantHasAccount' });
    expect(await create(ania, existing(participant('Marta')))).toEqual({
      refused: 'noSuchParticipant',
    });
    const { trip: tatry, ania: tatrysAdmin } = await croatia();
    expect(
      await invitations.create(tatry.id, tatrysAdmin.id, {
        participant: someoneNew(kasia),
        email: null,
      }),
    ).toEqual({ refused: 'participantIdTaken' });
  });

  it('lets a new Invitation for a Participant, and their removal, end the one they had', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const first = await invite(trip.id, ania.id, { participant: existing(kasia), email: null });
    const second = await invite(trip.id, ania.id, { participant: existing(kasia), email: null });

    expect(await invitations.open(first.id, first.token)).toBeNull();
    expect(await invitations.open(second.id, second.token)).toMatchObject({ you: kasia });

    // Bartek is on no Expense, so he can be removed.
    const bartek = participant('Bartek');
    const third = await invite(trip.id, ania.id, { participant: someoneNew(bartek), email: null });
    await push(trip.id, anias, participantChange(bartek, true));
    expect(await invitations.open(third.id, third.token)).toBeNull();
  });

  it("lists the Trip's live Invitations with their emails for its Admins only", async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const email = newEmail('kasia');
    const kasiasInvitation = await invite(trip.id, ania.id, {
      participant: existing(kasia),
      email,
    });
    const bartek = participant('Bartek');
    const barteksInvitation = await invite(trip.id, ania.id, {
      participant: someoneNew(bartek),
      email: null,
    });
    const ola = participant('Ola');
    await push(trip.id, anias, participantChange(ola));
    await join(db(), await newAccount(db(), 'Ola'), ola.id);

    expect(await invitations.list(trip.id, ania.id)).toEqual([
      { id: kasiasInvitation.id, participantId: kasia.id, email },
      { id: barteksInvitation.id, participantId: bartek.id, email: null },
    ]);
    expect(await invitations.list(trip.id, ola.id)).toEqual({ refused: 'notAdmin' });
    // Nor does the pull carry them.
    expect(JSON.stringify(await pulled(trip.id, anias))).not.toContain(email);
  });

  it('replaces the link: a new token for the same email, and the old link dead', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const email = newEmail('kasia');
    const old = await invite(trip.id, ania.id, { participant: existing(kasia), email });
    const before = (await pulled(trip.id, anias)).version;

    const replaced = await invitations.replace(trip.id, ania.id, old.id);
    if (!replaced || 'refused' in replaced) {
      throw new Error('The link was not replaced');
    }

    expect(replaced.token).not.toBe(old.token);
    expect(await invitations.open(old.id, old.token)).toBeNull();
    expect(await invitations.open(replaced.id, replaced.token)).toMatchObject({
      you: kasia,
      email,
    });
    expect((await pulled(trip.id, anias)).version).toBeGreaterThan(before);
    // The old Invitation is gone, so it can't be replaced again.
    expect(await invitations.replace(trip.id, ania.id, old.id)).toBeNull();
  });

  it('adds an email to a link without one, and changes it, keeping the link', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    // Without an email, as a declined Invitation is too.
    const created = await invite(trip.id, ania.id, { participant: existing(kasia), email: null });
    const typo = newEmail('kasia');
    const before = (await pulled(trip.id, anias)).version;

    expect(await invitations.changeEmail(trip.id, ania.id, created.id, { email: typo })).toEqual({
      id: created.id,
      participantId: kasia.id,
      email: typo,
    });
    expect((await pulled(trip.id, anias)).version).toBeGreaterThan(before);
    const email = newEmail('kasia');
    await invitations.changeEmail(trip.id, ania.id, created.id, { email });

    // The same link now joins with the new email, and no longer with the old one.
    expect(await invitations.open(created.id, created.token)).toMatchObject({ email });
    const typos = await accountWith(typo);
    expect(await invitations.join(created.id, created.token, typos)).toEqual({
      refused: 'otherEmail',
    });
    const kasias = await accountWith(email);
    expect(await invitations.join(created.id, created.token, kasias)).toEqual({ tripId: trip.id });
  });

  it('revokes an Invitation: its link stops working', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const created = await invite(trip.id, ania.id, {
      participant: existing(kasia),
      email: newEmail('kasia'),
    });
    const before = (await pulled(trip.id, anias)).version;

    expect(await invitations.revoke(trip.id, ania.id, created.id)).toEqual({ id: created.id });

    expect(await invitations.open(created.id, created.token)).toBeNull();
    expect(await invitations.list(trip.id, ania.id)).toEqual([]);
    expect((await pulled(trip.id, anias)).version).toBeGreaterThan(before);
    expect(await invitations.revoke(trip.id, ania.id, created.id)).toBeNull();
  });

  it("lets only an Admin replace, change or revoke an Invitation, and only of the Admin's Trip", async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const email = newEmail('kasia');
    const created = await invite(trip.id, ania.id, { participant: existing(kasia), email });
    const ola = participant('Ola');
    await push(trip.id, anias, participantChange(ola));
    await join(db(), await newAccount(db(), 'Ola'), ola.id);
    const { trip: tatry, ania: tatrysAdmin } = await croatia();

    for (const [tripId, acting, refused] of [
      [trip.id, ola.id, { refused: 'notAdmin' }],
      [tatry.id, tatrysAdmin.id, null],
    ] as const) {
      expect(await invitations.replace(tripId, acting, created.id)).toEqual(refused);
      expect(await invitations.changeEmail(tripId, acting, created.id, { email: null })).toEqual(
        refused,
      );
      expect(await invitations.revoke(tripId, acting, created.id)).toEqual(refused);
    }
    expect(await invitations.open(created.id, created.token)).toMatchObject({ email });
  });

  it("lists the Invitations to an Account's email for its My Trips, with their Trips' Participants", async () => {
    const { trip, ania, kasia } = await croatia();
    const email = newEmail('kasia');
    const croatias = await invite(trip.id, ania.id, { participant: existing(kasia), email });
    const { trip: tatry, ania: tatrysAdmin } = await croatia();
    const kasiaInTatry = participant('Kasia');
    const tatrys = await invite(tatry.id, tatrysAdmin.id, {
      participant: someoneNew(kasiaInTatry),
      email,
    });
    const kasias = await accountWith(email);
    // Not someone else's Invitation, nor one that names no email.
    await invite(trip.id, ania.id, { participant: someoneNew(participant('Ola')), email: null });
    await invite(tatry.id, tatrysAdmin.id, {
      participant: someoneNew(participant('Tomek')),
      email: newEmail('tomek'),
    });

    expect(await invitations.pending(kasias)).toEqual([
      {
        id: croatias.id,
        trip: { id: trip.id, name: 'Croatia 2026', currency: 'EUR' },
        you: kasia,
        participants: [ania, kasia, expect.objectContaining({ name: 'Ola' })],
      },
      {
        id: tatrys.id,
        trip: { id: tatry.id, name: 'Croatia 2026', currency: 'EUR' },
        you: kasiaInTatry,
        participants: [
          tatrysAdmin,
          expect.objectContaining({ name: 'Kasia' }),
          kasiaInTatry,
          expect.objectContaining({ name: 'Tomek' }),
        ],
      },
    ]);
    // Neither of a Trip the Account is in already, nor of a blocked one.
    await join(db(), kasias, kasia.id);
    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, tatry.id));
    expect(await invitations.pending(kasias)).toEqual([]);
  });

  it('joins an Account through an Invitation to its email from My Trips, without the link', async () => {
    const { trip, anias, ania, kasia, ferry } = await croatia();
    const email = newEmail('kasia');
    const created = await invite(trip.id, ania.id, { participant: existing(kasia), email });
    const before = (await pulled(trip.id, anias)).version;
    const kasias = await accountWith(email);
    const tomeks = await accountWith(newEmail('tomek'), 'Tomek');

    expect(await invitations.joinPending(created.id, tomeks)).toBeNull();
    expect(await invitations.joinPending(created.id, kasias)).toEqual({ tripId: trip.id });

    const asKasia = await pulled(trip.id, kasias);
    expect(asKasia.you).toBe(kasia.id);
    expect(asKasia.version).toBeGreaterThan(before);
    expect(asKasia.expenses).toMatchObject([{ id: ferry.id, mainPayerId: kasia.id }]);
    // Joined, the Invitation is dead, and leaves My Trips.
    expect(await invitations.open(created.id, created.token)).toBeNull();
    expect(await invitations.pending(kasias)).toEqual([]);
    expect(await invitations.joinPending(created.id, kasias)).toBeNull();
  });

  it('declines an Invitation from My Trips: its email goes, and its link stays read-only', async () => {
    const { trip, anias, ania, kasia } = await croatia();
    const email = newEmail('kasia');
    const created = await invite(trip.id, ania.id, { participant: existing(kasia), email });
    const before = (await pulled(trip.id, anias)).version;
    const kasias = await accountWith(email);
    const tomeks = await accountWith(newEmail('tomek'), 'Tomek');

    expect(await invitations.decline(created.id, tomeks)).toBeNull();
    expect(await invitations.decline(created.id, kasias)).toEqual({ id: created.id });

    expect(await invitations.pending(kasias)).toEqual([]);
    expect(await invitations.list(trip.id, ania.id)).toEqual([
      { id: created.id, participantId: kasia.id, email: null },
    ]);
    expect(await invitations.readOnly(created.id, created.token)).toEqual({
      tripId: trip.id,
      you: kasia.id,
    });
    expect(await invitations.join(created.id, created.token, kasias)).toEqual({
      refused: 'otherEmail',
    });
    expect(await invitations.joinPending(created.id, kasias)).toBeNull();
    expect((await pulled(trip.id, anias)).version).toBeGreaterThan(before);
    expect(await invitations.decline(created.id, kasias)).toBeNull();
  });

  it("shows nothing for a wrong token, an id that isn't one, or a blocked Trip's Invitation", async () => {
    const { trip, ania, kasia } = await croatia();
    const email = newEmail('kasia');
    const created = await invite(trip.id, ania.id, { participant: existing(kasia), email });
    const kasias = await accountWith(email);

    expect(await invitations.open(created.id, 'a'.repeat(43))).toBeNull();
    expect(await invitations.open(uuidv7(), created.token)).toBeNull();
    expect(await invitations.open('not-an-id', created.token)).toBeNull();
    expect(await invitations.readOnly(created.id, 'a'.repeat(43))).toBeNull();
    expect(await invitations.readOnly('not-an-id', created.token)).toBeNull();

    await db().update(trips).set({ blockedAt: new Date() }).where(eq(trips.id, trip.id));
    expect(await invitations.open(created.id, created.token)).toBeNull();
    expect(await invitations.readOnly(created.id, created.token)).toBeNull();
    expect(await invitations.join(created.id, created.token, kasias)).toBeNull();
  });
});
