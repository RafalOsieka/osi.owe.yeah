import { EXPENSE_LIMIT, PARTICIPANT_LIMIT, PUSH_LIMIT } from '@osi/owe-yeah-domain';
import type {
  ChangeResult,
  Expense,
  Participant,
  PullResponse,
  PushEnvelope,
  RateEntry,
  ServerTrip,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import {
  expenses as expenseRows,
  participants as participantRows,
} from '../../../server/db/schema';
import { createTripAccounts } from '../../../server/trip/accounts';
import { createTripMembers } from '../../../server/trip/members';
import type { TripMembers } from '../../../server/trip/members';
import { createRates } from '../../../server/trip/rates';
import type { Rates } from '../../../server/trip/rates';
import { createTripStore } from '../../../server/trip/store';
import { createTripSync } from '../../../server/trip/sync';
import type { AppliedExpenseChange, Notifier, TripSync } from '../../../server/trip/sync';
import { startFrankfurter } from '../../e2e/harness/frankfurter';
import { describeWithDocker } from '../../e2e/harness/postgres';
import {
  change,
  creation,
  deletion,
  newTrip,
  participant,
  participantChange,
  plainExpense,
  stored,
  tripChange,
} from '../../e2e/harness/trip-builders';
import { join, newAccount, useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

// The rate provider the Trip sync's rates fetch from.
const frankfurter = await startFrankfurter();
afterAll(frankfurter.close);

/** Waits until `check` passes, e.g. for a rate the server fills in after a pull. */
async function eventually(check: () => void | Promise<void>): Promise<void> {
  await vi.waitFor(check, { timeout: 5000, interval: 20 });
}

const iso = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);

describeDb('Trip sync', () => {
  const db = useMigratedDatabase();
  // What the notifier was told, push by push.
  const notified: Array<{ tripId: string; applied: Array<AppliedExpenseChange> }> = [];
  const recorder: Notifier = {
    async notifyAffected(tripId, applied) {
      notified.push({ tripId, applied: [...applied] });
    },
  };
  let members: TripMembers;
  let sync: TripSync;
  let rates: Rates;

  beforeAll(() => {
    members = createTripMembers(db());
    sync = createTripSync(db(), (rates = createRates(db(), frankfurter.url)), recorder);
  });

  /**
   * Pushes changes as the Account `account`, as the push route does, and returns their results,
   * expecting the push to be taken.
   */
  async function push(tripId: string, account: string, ...changes: PushEnvelope['changes']) {
    const envelope = { changes };
    const membership = await members.openForPush(tripId, account, envelope);
    if (!membership || membership === 'tooManyTrips') {
      throw new Error(`The push was refused: ${membership}`);
    }
    return (await sync.push(membership.trip.id, membership.you, envelope)).results;
  }

  /** Pulls the Trip as the Account `account`, expecting it to be in the Trip. */
  async function pull(tripId: string, account: string, since?: number): Promise<PullResponse> {
    const membership = await members.open(tripId, account);
    if (!membership) {
      throw new Error('The Account is not in the Trip');
    }
    return sync.pull(membership.trip.id, membership.you, since);
  }

  async function pulled(tripId: string, kasias: string): Promise<ServerTrip> {
    // Without `since`, the pull always carries the Trip.
    return (await pull(tripId, kasias)).trip!;
  }

  async function pulledParticipants(tripId: string, kasias: string): Promise<Array<Participant>> {
    return (await pulled(tripId, kasias)).participants;
  }

  /**
   * Creates a Trip by its first push from a new Account, as a device does, its first
   * Participant the creator, and returns the Account.
   */
  async function createdBy(trip: TripWithParticipants): Promise<string> {
    const account = await newAccount(db());
    const results = await push(trip.id, account, ...creation(trip));
    expect(results.every(({ status }) => status === 'accepted')).toBe(true);
    return account;
  }

  /**
   * A Trip with Kasia and Ania, created through the sync by Kasia's Account (`kasias`), which
   * Ania's Account (`anias`) has joined.
   */
  async function tripWithKasiaAndAnia() {
    const kasia = participant('Kasia');
    const ania = participant('Ania');
    const trip = newTrip('Croatia 2026', [kasia, ania]);
    const kasias = await createdBy(trip);
    const anias = await newAccount(db(), 'Ania');
    await join(db(), anias, ania.id);
    return { trip, kasias, anias, kasia, ania };
  }

  /**
   * A Trip with Kasia, Ania and Ola, created through the sync by Kasia's Account (`kasias`):
   * Ania and Ola are Participants without an Account.
   */
  async function tripOfKasia() {
    const [kasia, ania, ola] = [participant('Kasia'), participant('Ania'), participant('Ola')];
    const trip = newTrip('Croatia 2026', [kasia, ania, ola]);
    const kasias = await createdBy(trip);
    return { trip, kasias, kasia, ania, ola };
  }

  /** A Trip with as many Participants as a Trip can have, created through the sync. */
  async function fullTrip() {
    const everyone = Array.from({ length: PARTICIPANT_LIMIT }, (_, index) =>
      participant(`Participant ${index + 1}`),
    );
    const trip = newTrip('Croatia 2026', everyone);
    // As many changes as a push holds.
    const changes = creation(trip);
    expect(changes).toHaveLength(PUSH_LIMIT);
    const kasias = await createdBy(trip);
    return { trip, kasias, everyone };
  }

  /**
   * What the notifier was told about the Trip: the changes of each push, with the versions they
   * made and who made them.
   */
  function notifiedOf(tripId: string) {
    return notified
      .filter((push) => push.tripId === tripId)
      .map(({ applied }) =>
        applied.map(({ change, version, by }) => ({ id: change.id, version, by })),
      );
  }

  it('accepts a Trip created offline on its first push, with Expenses in the same push', async () => {
    const kasia = participant('Kasia');
    const ania = participant('Ania');
    const trip = newTrip('Croatia 2026', [kasia, ania]);
    const kasias = await newAccount(db(), 'Kasia');
    const expense = plainExpense(kasia);

    const results = await push(trip.id, kasias, ...creation(trip), change(expense));

    expect(results.map(({ status }) => status)).toEqual(['accepted', 'accepted', 'accepted']);
    expect(await pull(trip.id, kasias)).toMatchObject({
      trip: {
        ...trip,
        edited: { by: kasia.id, at: iso },
        accounts: [{ participantId: kasia.id, role: 'owner' }],
        expenses: [stored(expense, 1, kasia.id)],
      },
      you: kasia.id,
    });
  });

  it('accepts a retried creation of a Trip, keeping its Owner', async () => {
    const kasia = participant('Kasia');
    const trip = newTrip('Croatia 2026', [kasia, participant('Ania')]);
    const kasias = await newAccount(db(), 'Kasia');
    const changes = creation(trip);
    await push(trip.id, kasias, ...changes);

    const results = await push(trip.id, kasias, ...changes);

    expect(results.map(({ status }) => status)).toEqual(['accepted', 'accepted']);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      participants: trip.participants,
      accounts: [{ participantId: kasia.id, role: 'owner' }],
    });
  });

  it('says which Participant has an Account, and whose it is: you', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    await push(trip.id, kasias, participantChange(participant('Ola')));

    const asKasia = await pull(trip.id, kasias);
    const asAnia = await pull(trip.id, anias);

    expect(asKasia.trip?.accounts).toEqual([
      { participantId: kasia.id, role: 'owner' },
      { participantId: ania.id, role: null },
    ]);
    expect(asKasia.you).toBe(kasia.id);
    expect(asAnia.you).toBe(ania.id);
  });

  it("refuses only a change it can't read, applying the rest of the push", async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const ola = participantChange(participant('Ola'));
    const malformed = { id: uuidv7(), kind: 'participant', participant: { name: '' } };
    const expense = change(plainExpense(kasia));

    expect(await push(trip.id, kasias, ola, malformed, expense)).toEqual<Array<ChangeResult>>([
      { changeId: ola.id, status: 'accepted', version: null },
      { changeId: malformed.id, status: 'rejected', problems: ['malformed'] },
      { changeId: expense.id, status: 'accepted', version: 1 },
    ]);
    const { participants, expenses } = await pulled(trip.id, kasias);
    expect(participants.map(({ name }) => name)).toEqual(['Kasia', 'Ania', 'Ola']);
    expect(expenses).toEqual([stored(expense.expense, 1, kasia.id)]);
  });

  it('applies each change of a retried push once, even after a later change by someone else', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    const ola = participantChange(participant('Ola'));
    const expense = plainExpense(kasia);
    const created = change(expense);
    const edited = change({ ...expense, title: 'Konzum' }, 1);
    // The first push lands, but its device never hears back.
    await push(trip.id, kasias, ola, created, edited);
    await push(trip.id, anias, change({ ...expense, title: 'Spar' }, 2));

    expect(await push(trip.id, kasias, ola, created, edited)).toEqual<Array<ChangeResult>>([
      { changeId: ola.id, status: 'accepted', version: null },
      { changeId: created.id, status: 'accepted', version: 1 },
      { changeId: edited.id, status: 'accepted', version: 2 },
    ]);
    const { participants, expenses } = await pulled(trip.id, kasias);
    expect(participants.map(({ name }) => name)).toEqual(['Kasia', 'Ania', 'Ola']);
    expect(expenses).toEqual([stored({ ...expense, title: 'Spar' }, 3, ania.id)]);
  });

  it('pulls Participants whose names repeat, in the order they were added', async () => {
    const trip = newTrip('Croatia 2026', [participant('Kasia'), participant('Ania')]);
    const kasias = await createdBy(trip);
    const otherKasia = participant('Kasia');

    await push(trip.id, kasias, participantChange(otherKasia));

    expect(await pulledParticipants(trip.id, kasias)).toEqual([...trip.participants, otherKasia]);
  });

  it('keeps the last write when a Participant is renamed', async () => {
    const ania = participant('Ania');
    const trip = newTrip('Croatia 2026', [ania]);
    const kasias = await createdBy(trip);

    await push(trip.id, kasias, participantChange({ ...ania, name: 'Anna' }));

    expect(await pulledParticipants(trip.id, kasias)).toEqual([{ ...ania, name: 'Anna' }]);
  });

  it('refuses a Participant id another Trip uses', async () => {
    const ania = participant('Ania');
    await createdBy(newTrip('Tatry', [ania]));
    const kasia = participant('Kasia');
    const trip = newTrip('Croatia 2026', [kasia]);
    const kasias = await createdBy(trip);
    const taken = participantChange({ ...ania, name: 'Ola' });

    expect(await push(trip.id, kasias, taken)).toEqual<Array<ChangeResult>>([
      { changeId: taken.id, status: 'rejected', problems: ['participantIdTaken'] },
    ]);
    expect(await pulledParticipants(trip.id, kasias)).toEqual([kasia]);
  });

  it('refuses a Participant past the 100th, added or brought back, until one is removed', async () => {
    const { trip, kasias, everyone } = await fullTrip();
    // The second: the first is the creator's, which has an Account.
    const [, second] = everyone;
    const marta = participant('Marta');
    const tooMany = participantChange(marta);

    expect(await push(trip.id, kasias, tooMany)).toEqual<Array<ChangeResult>>([
      { changeId: tooMany.id, status: 'rejected', problems: ['tooManyParticipants'] },
    ]);

    const kasia = { ...second!, name: 'Kasia' };
    const renamed = participantChange(kasia);
    const removed = participantChange(kasia, true);
    const added = participantChange(marta);
    const broughtBack = participantChange(kasia);
    expect(await push(trip.id, kasias, renamed, removed, added, broughtBack)).toEqual<
      Array<ChangeResult>
    >([
      { changeId: renamed.id, status: 'accepted', version: null },
      { changeId: removed.id, status: 'accepted', version: null },
      { changeId: added.id, status: 'accepted', version: null },
      { changeId: broughtBack.id, status: 'rejected', problems: ['tooManyParticipants'] },
    ]);
    const pulledTrip = await pulled(trip.id, kasias);
    expect(pulledTrip.participants).toHaveLength(100);
    expect(pulledTrip.participants).toContainEqual(marta);
    expect(pulledTrip.removedParticipants).toEqual([kasia]);
  });

  it('refuses an Expense that would bring back a removed Participant past the 100th', async () => {
    const { trip, kasias, everyone } = await fullTrip();
    const [payer, removed] = everyone;
    // Made offline before the removal and the 100th Participant.
    const offline = change(plainExpense(payer!, [payer!, removed!]));
    await push(trip.id, kasias, participantChange(removed!, true));
    await push(trip.id, kasias, participantChange(participant('Marta')));

    expect(await push(trip.id, kasias, offline)).toEqual<Array<ChangeResult>>([
      { changeId: offline.id, status: 'rejected', problems: ['tooManyParticipants'] },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      removedParticipants: [removed],
      expenses: [],
    });
  });

  it('takes an Expense that brings back nobody, even on a Trip past the 100th from before the limit', async () => {
    const { trip, kasias, everyone } = await fullTrip();
    // A 101st Participant, which Trip sync took before it counted them.
    await db()
      .insert(participantRows)
      .values({ ...participant('Marta'), tripId: trip.id, removed: false });
    const [payer] = everyone;
    const lunch = change(plainExpense(payer!));

    expect(await push(trip.id, kasias, lunch)).toEqual<Array<ChangeResult>>([
      { changeId: lunch.id, status: 'accepted', version: 1 },
    ]);
  });

  it('removes a Participant softly, but refuses while an Expense references them', async () => {
    const { trip, kasias, kasia, ania, ola } = await tripOfKasia();
    await push(trip.id, kasias, change(plainExpense(ania)));
    const removeOla = participantChange(ola, true);
    const removeAnia = participantChange(ania, true);

    expect(await push(trip.id, kasias, removeOla, removeAnia)).toEqual<Array<ChangeResult>>([
      { changeId: removeOla.id, status: 'accepted', version: null },
      { changeId: removeAnia.id, status: 'rejected', problems: ['participantReferenced'] },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      participants: [kasia, ania],
      removedParticipants: [ola],
    });
  });

  it('refuses to remove a Participant that has an Account', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    // Queued on Kasia's device before Ania joined.
    const removeAnia = participantChange(ania, true);
    const removeKasia = participantChange(kasia, true);

    expect(await push(trip.id, anias, removeAnia, removeKasia)).toEqual<Array<ChangeResult>>([
      { changeId: removeAnia.id, status: 'rejected', problems: ['participantHasAccount'] },
      { changeId: removeKasia.id, status: 'rejected', problems: ['participantHasAccount'] },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      participants: [kasia, ania],
      removedParticipants: [],
    });
  });

  it('brings back a removed Participant when an accepted Expense references them, saying so', async () => {
    const { trip, kasias, kasia, ania, ola } = await tripOfKasia();
    await push(trip.id, kasias, participantChange(ania, true));
    // Made offline before Ania was removed.
    const offline = change(plainExpense(kasia, [kasia, ania]));

    expect(await push(trip.id, kasias, offline)).toEqual<Array<ChangeResult>>([
      { changeId: offline.id, status: 'accepted', version: 1, restored: [ania.id] },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      participants: [kasia, ania, ola],
      removedParticipants: [],
    });
  });

  it('answers a retried Expense change with the Participants it brought back, applying it once', async () => {
    const { trip, kasias, kasia, ania } = await tripOfKasia();
    await push(trip.id, kasias, participantChange(ania, true));
    const offline = change(plainExpense(kasia, [kasia, ania]));
    const plain = change(plainExpense(kasia));
    // The first push lands, but its device never hears back.
    const first = await push(trip.id, kasias, offline, plain);

    const retried = await push(trip.id, kasias, offline, plain);

    expect(retried).toStrictEqual<Array<ChangeResult>>([
      { changeId: offline.id, status: 'accepted', version: 1, restored: [ania.id] },
      { changeId: plain.id, status: 'accepted', version: 1 },
    ]);
    expect(retried).toStrictEqual(first);
    expect(await createTripStore(db()).revisions(trip.id, offline.expense.id)).toHaveLength(1);
    expect(notifiedOf(trip.id)).toHaveLength(1);
  });

  it('keeps the last write of the Trip details, with who changed them and when', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    await createTripAccounts(db()).makeAdmin(trip.id, kasia.id, ania.id);

    await push(trip.id, anias, tripChange({ name: 'Chorwacja', currency: 'PLN' }));
    await push(trip.id, kasias, tripChange({ name: 'Croatia', currency: 'PLN' }));

    expect(await pulled(trip.id, kasias)).toMatchObject({
      name: 'Croatia',
      currency: 'PLN',
      edited: { by: kasia.id, at: iso },
    });
  });

  it('refuses the Trip details and removals from an Account that is no Admin, taking its other changes', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    const ola = participant('Ola');
    const marta = participant('Marta');
    await push(trip.id, kasias, participantChange(ola));
    // Queued on Ania's device while she was an Admin.
    await createTripAccounts(db()).makeAdmin(trip.id, kasia.id, ania.id);
    await createTripAccounts(db()).takeAdmin(trip.id, kasia.id, ania.id);
    const rename = tripChange({ name: 'Chorwacja', currency: 'EUR' });
    const removeOla = participantChange(ola, true);
    const addMarta = participantChange(marta);
    const renameOla = participantChange({ ...ola, name: 'Ola K.' });

    expect(await push(trip.id, anias, rename, removeOla, addMarta, renameOla)).toEqual<
      Array<ChangeResult>
    >([
      { changeId: rename.id, status: 'rejected', problems: ['notAdmin'] },
      { changeId: removeOla.id, status: 'rejected', problems: ['notAdmin'] },
      { changeId: addMarta.id, status: 'accepted', version: null },
      { changeId: renameOla.id, status: 'accepted', version: null },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      name: 'Croatia 2026',
      participants: [kasia, ania, { ...ola, name: 'Ola K.' }, marta],
      removedParticipants: [],
    });
  });

  it('refuses a change bringing back a removed Participant from an Account that is no Admin', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    const ola = participant('Ola');
    await push(trip.id, kasias, participantChange(ola));
    // Ania's device renamed Ola offline, while Kasia removed her.
    await push(trip.id, kasias, participantChange(ola, true));
    const renameOla = participantChange({ ...ola, name: 'Ola K.' });

    expect(await push(trip.id, anias, renameOla)).toEqual<Array<ChangeResult>>([
      { changeId: renameOla.id, status: 'rejected', problems: ['notAdmin'] },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      participants: [kasia, ania],
      removedParticipants: [ola],
    });
  });

  it('brings back a removed Participant an Admin renames', async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    const ola = participant('Ola');
    await push(trip.id, kasias, participantChange(ola), participantChange(ola, true));
    const renameOla = participantChange({ ...ola, name: 'Ola K.' });

    expect(await push(trip.id, kasias, renameOla)).toEqual<Array<ChangeResult>>([
      { changeId: renameOla.id, status: 'accepted', version: null },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({
      participants: [kasia, ania, { ...ola, name: 'Ola K.' }],
      removedParticipants: [],
    });
  });

  it('creates an Expense at version 1, and pulls it', async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    const created = change(plainExpense(kasia, [kasia, ania]));

    expect(await push(trip.id, kasias, created)).toEqual<Array<ChangeResult>>([
      { changeId: created.id, status: 'accepted', version: 1 },
    ]);
    expect((await pulled(trip.id, kasias)).expenses).toEqual([
      stored(created.expense, 1, kasia.id),
    ]);
  });

  it('edits an Expense based on its current version, and bumps the version', async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    await push(trip.id, kasias, change(expense));
    const edited = change({ ...expense, title: 'Konzum', mainPayerId: ania.id }, 1);

    expect(await push(trip.id, kasias, edited)).toEqual<Array<ChangeResult>>([
      { changeId: edited.id, status: 'accepted', version: 2 },
    ]);
    expect((await pulled(trip.id, kasias)).expenses).toEqual([stored(edited.expense, 2, kasia.id)]);
  });

  it('reports a Conflict for a change based on an older version, with who made the current one', async () => {
    const { trip, kasias, anias, kasia } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    await push(trip.id, kasias, change(expense));
    await push(trip.id, kasias, change({ ...expense, title: 'Konzum' }, 1));
    const stale = change({ ...expense, title: 'Spar' }, 1);

    const current = stored({ ...expense, title: 'Konzum' }, 2, kasia.id);
    expect(await push(trip.id, anias, stale)).toEqual<Array<ChangeResult>>([
      { changeId: stale.id, status: 'conflict', current },
    ]);
    expect((await pulled(trip.id, kasias)).expenses).toEqual([current]);
  });

  it('refuses an Expense that breaks a Trip rule, saying why and keeping the Expense', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    await push(trip.id, kasias, change(expense));
    const refused = change({ ...plainExpense(participant('Stranger')), id: expense.id }, 1);

    expect(await push(trip.id, kasias, refused)).toEqual<Array<ChangeResult>>([
      {
        changeId: refused.id,
        status: 'rejected',
        problems: ['unknownMainPayer', 'unknownParticipant'],
      },
    ]);
    expect((await pulled(trip.id, kasias)).expenses).toEqual([stored(expense, 1, kasia.id)]);
  });

  it('holds back only the Expenses it refuses, accepting the rest of the push', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const edited = plainExpense(kasia);
    await push(trip.id, kasias, change(edited));
    await push(trip.id, kasias, change({ ...edited, title: 'Konzum' }, 1));
    const stale = change({ ...edited, title: 'Spar' }, 1);
    const refused = change(plainExpense(participant('Stranger')));
    const accepted = change({ ...plainExpense(kasia), title: 'Ferry' });

    expect(await push(trip.id, kasias, stale, refused, accepted)).toEqual<Array<ChangeResult>>([
      {
        changeId: stale.id,
        status: 'conflict',
        current: stored({ ...edited, title: 'Konzum' }, 2, kasia.id),
      },
      {
        changeId: refused.id,
        status: 'rejected',
        problems: ['unknownMainPayer', 'unknownParticipant'],
      },
      { changeId: accepted.id, status: 'accepted', version: 1 },
    ]);
    expect((await pulled(trip.id, kasias)).expenses.map(({ title }) => title)).toEqual([
      'Konzum',
      'Ferry',
    ]);
  });

  it('refuses an Expense past the 2,000th, deleted ones included, but still applies edits', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const kept = plainExpense(kasia);
    const gone = plainExpense(kasia);
    await push(trip.id, kasias, change(kept), change(gone), deletion(gone, 1));
    // The rest of the 2,000, stored as Trip sync stores them, as pushing each would be slow.
    const others = Array.from({ length: EXPENSE_LIMIT - 2 }, () => plainExpense(kasia));
    await db()
      .insert(expenseRows)
      .values(others.map(({ id, ...state }) => ({ id, tripId: trip.id, version: 1, state })));
    const tooMany = change(plainExpense(kasia));
    const edit = change({ ...kept, title: 'Konzum' }, 1);
    const restore = change(gone, 2);

    expect(await push(trip.id, kasias, tooMany, edit, restore)).toEqual<Array<ChangeResult>>([
      { changeId: tooMany.id, status: 'rejected', problems: ['tooManyExpenses'] },
      { changeId: edit.id, status: 'accepted', version: 2 },
      { changeId: restore.id, status: 'accepted', version: 3 },
    ]);
    expect((await pulled(trip.id, kasias)).expenses).toHaveLength(EXPENSE_LIMIT);
  });

  it("refuses an Expense id another Trip uses, and an edit of an Expense it doesn't have", async () => {
    const other = await tripWithKasiaAndAnia();
    const taken = plainExpense(other.kasia);
    await push(other.trip.id, other.kasias, change(taken));
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const reused = change({ ...plainExpense(kasia), id: taken.id });
    const missing = change(plainExpense(kasia), 1);

    expect(await push(trip.id, kasias, reused, missing)).toEqual<Array<ChangeResult>>([
      { changeId: reused.id, status: 'rejected', problems: ['expenseIdTaken'] },
      { changeId: missing.id, status: 'rejected', problems: ['unknownExpense'] },
    ]);
    expect((await pulled(other.trip.id, other.kasias)).expenses).toEqual([
      stored(taken, 1, other.kasia.id),
    ]);
  });

  it('deletes an Expense softly: the pull keeps it, marked deleted, with who deleted it', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    await push(trip.id, kasias, change(expense));
    const deleted = deletion(expense, 1);

    expect(await push(trip.id, anias, deleted)).toEqual<Array<ChangeResult>>([
      { changeId: deleted.id, status: 'accepted', version: 2 },
    ]);
    expect((await pulled(trip.id, kasias)).expenses).toEqual([
      { ...stored(expense, 2, ania.id), deleted: true },
    ]);
  });

  it('keeps every edit, delete and restore of an Expense as a Revision, newest first', async () => {
    const { trip, kasias, anias, kasia, ania } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    const edited = { ...expense, title: 'Konzum', mainPayerId: ania.id };
    await push(trip.id, kasias, change(expense));
    await push(trip.id, anias, change(edited, 1));
    await push(trip.id, kasias, deletion(edited, 2));
    // Restoring the first Revision on top of the deletion.
    await push(trip.id, kasias, change(expense, 3));

    expect(await createTripStore(db()).revisions(trip.id, expense.id)).toEqual([
      { version: 4, expense, deleted: false, edited: { by: kasia.id, at: iso } },
      { version: 3, expense: edited, deleted: true, edited: { by: kasia.id, at: iso } },
      { version: 2, expense: edited, deleted: false, edited: { by: ania.id, at: iso } },
      { version: 1, expense, deleted: false, edited: { by: kasia.id, at: iso } },
    ]);
    expect((await pulled(trip.id, kasias)).expenses).toEqual([stored(expense, 4, kasia.id)]);
  });

  it('reports a Conflict for a restore based on an older version, adding no Revision', async () => {
    const { trip, kasias, anias, kasia } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    await push(trip.id, kasias, change(expense));
    await push(trip.id, kasias, deletion(expense, 1));
    // Kasia and Ania both restore the deleted Expense; Kasia syncs first.
    await push(trip.id, kasias, change(expense, 2));
    const restoredAgain = change(expense, 2);

    expect(await push(trip.id, anias, restoredAgain)).toEqual<Array<ChangeResult>>([
      {
        changeId: restoredAgain.id,
        status: 'conflict',
        current: stored(expense, 3, kasia.id),
      },
    ]);
    expect(await createTripStore(db()).revisions(trip.id, expense.id)).toHaveLength(3);
  });

  it('answers a pull at the version the device has with no Trip, and a newer one in full', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const { version } = await pulled(trip.id, kasias);

    expect(await pull(trip.id, kasias, version)).toEqual({ trip: null, rates: [], you: kasia.id });

    await push(trip.id, kasias, change(plainExpense(kasia)));
    const newer = await pull(trip.id, kasias, version);
    expect(newer.trip).toMatchObject({ id: trip.id, expenses: [{ title: 'Lidl Rovinj' }] });
    expect(newer.trip?.version).toBeGreaterThan(version);
  });

  it('pulls the Trip as it was when the pull began, even when a change lands while it reads', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const before = await pulled(trip.id, kasias);

    let pulling: Promise<ServerTrip | null> | undefined;
    await db().transaction(async (tx) => {
      // The pull can start reading the Trip, but waits here before it reads the Participants.
      await tx.execute(sql`lock table ${participantRows} in access exclusive mode`);
      const [holder] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      // Past the guard, which reads the Participants too.
      pulling = sync.pull(trip.id, kasia.id).then((pulledNow) => pulledNow.trip);
      await eventually(async () => {
        const [waiting] = await db().execute<{ count: number }>(
          sql`select count(*)::int as count from pg_stat_activity
              where ${holder?.pid}::int = any(pg_blocking_pids(pid))`,
        );
        expect(waiting?.count).toBeGreaterThan(0);
      });
      // A Participant added while the pull waits, committed before it reads on.
      await tx
        .insert(participantRows)
        .values({ ...participant('Zofia'), tripId: trip.id, removed: false });
    });

    expect(await pulling).toEqual(before);
    expect(await pulledParticipants(trip.id, kasias)).toHaveLength(3);
  });

  it('changes the Trip currency without rewriting an Expense in another, converting it at the new pair', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    frankfurter.set('2026-07-14', 'CHF', 'PLN', 4.5);
    const expense: Expense = { ...plainExpense(kasia), currency: 'CHF' };
    await push(trip.id, kasias, change(expense));
    const toPln = tripChange({ name: 'Croatia', currency: 'PLN' });

    expect(await push(trip.id, kasias, toPln)).toEqual<Array<ChangeResult>>([
      { changeId: toPln.id, status: 'accepted', version: null },
    ]);
    await eventually(async () =>
      expect(await pull(trip.id, kasias)).toMatchObject({
        trip: { currency: 'PLN', expenses: [stored(expense, 1, kasia.id)] },
        rates: [{ date: '2026-07-14', from: 'CHF', to: 'PLN', rate: '4.5', fixed: true }],
      }),
    );
  });

  it('refuses a new Trip currency while the Trip has a Repayment, but still takes a rename', async () => {
    const { trip, kasias, kasia, ania } = await tripWithKasiaAndAnia();
    await push(trip.id, kasias, change(plainExpense(kasia, [kasia, ania])));
    const repayment: Expense = {
      id: uuidv7(),
      title: 'Repayment',
      currency: 'EUR',
      time: { instant: '2026-07-15T08:00:00Z', zone: 'Europe/Zagreb' },
      mainPayerId: ania.id,
      recipientId: kasia.id,
      amount: 1225,
    };
    await push(trip.id, kasias, change(repayment));
    const toPln = tripChange({ name: 'Croatia', currency: 'PLN' });
    const renamed = tripChange({ name: 'Croatia', currency: 'EUR' });

    expect(await push(trip.id, kasias, toPln, renamed)).toEqual<Array<ChangeResult>>([
      { changeId: toPln.id, status: 'rejected', problems: ['tripHasRepayments'] },
      { changeId: renamed.id, status: 'accepted', version: null },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({ name: 'Croatia', currency: 'EUR' });

    // Once the Repayment is deleted (in Recently deleted), the Trip currency is free again.
    const toPlnAgain = tripChange({ name: 'Croatia', currency: 'PLN' });
    await push(trip.id, kasias, deletion(repayment, 1));
    expect(await push(trip.id, kasias, toPlnAgain)).toEqual<Array<ChangeResult>>([
      { changeId: toPlnAgain.id, status: 'accepted', version: null },
    ]);
    expect(await pulled(trip.id, kasias)).toMatchObject({ currency: 'PLN' });
  });

  it('answers a pull without waiting for the provider, and brings the rate it fetched meanwhile on a later one', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    frankfurter.set('2026-07-14', 'NOK', 'EUR', 0.085);
    await push(trip.id, kasias, change({ ...plainExpense(kasia), currency: 'NOK' }));
    const release = frankfurter.hold();
    onTestFinished(release);

    expect((await pull(trip.id, kasias)).rates).toEqual([]);
    // The provider got the request, and holds its answer.
    await eventually(() =>
      expect(frankfurter.requests.map((query) => query.get('base'))).toContain('NOK'),
    );

    release();
    const nok: RateEntry = {
      date: '2026-07-14',
      from: 'NOK',
      to: 'EUR',
      rate: '0.085',
      fixed: true,
    };
    await eventually(async () => expect((await pull(trip.id, kasias)).rates).toEqual([nok]));
  });

  it('fills the fixed rate a foreign Expense needs on the pull, once, and never changes it', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    frankfurter.set('2026-07-14', 'USD', 'EUR', 0.87593);
    await push(trip.id, kasias, change({ ...plainExpense(kasia), currency: 'USD' }));
    const usd: RateEntry = {
      date: '2026-07-14',
      from: 'USD',
      to: 'EUR',
      rate: '0.87593',
      fixed: true,
    };

    const { trip: first } = await pull(trip.id, kasias);
    await eventually(async () => expect((await pull(trip.id, kasias)).rates).toEqual([usd]));
    // Another test's fill may still be under way.
    const inUsd = () => frankfurter.requests.filter((query) => query.get('base') === 'USD');
    const fetched = inUsd().length;
    frankfurter.set('2026-07-14', 'USD', 'EUR', 0.9);
    // Brought even while the Trip is unchanged.
    expect(await pull(trip.id, kasias, first!.version)).toEqual({
      trip: null,
      rates: [usd],
      you: kasia.id,
    });
    expect(inUsd()).toHaveLength(fetched);
  });

  it('fixes the latest rate before a date the provider skipped, once it published a later one', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    frankfurter.set('2026-07-10', 'SEK', 'EUR', 0.088);
    frankfurter.set('2026-07-13', 'SEK', 'EUR', 0.089);
    const time = { instant: '2026-07-12T10:00:00Z', zone: 'Europe/Stockholm' };
    await push(trip.id, kasias, change({ ...plainExpense(kasia), currency: 'SEK', time }));

    await eventually(async () =>
      expect((await pull(trip.id, kasias)).rates).toEqual<Array<RateEntry>>([
        { date: '2026-07-12', from: 'SEK', to: 'EUR', rate: '0.088', fixed: true },
      ]),
    );
  });

  it("fills today's rate as one not fixed yet, from the latest the provider has", async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
    // Today's rate is not published yet.
    frankfurter.set(yesterday, 'GBP', 'EUR', 1.15);
    const time = { instant: now.toISOString(), zone: 'UTC' };
    await push(trip.id, kasias, change({ ...plainExpense(kasia), currency: 'GBP', time }));

    await eventually(async () =>
      expect((await pull(trip.id, kasias)).rates).toEqual<Array<RateEntry>>([
        { date: today, from: 'GBP', to: 'EUR', rate: '1.15', fixed: false },
      ]),
    );
  });

  it('pulls no rate for a currency the provider does not cover', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    await push(trip.id, kasias, change({ ...plainExpense(kasia), currency: 'KPW' }));

    await pull(trip.id, kasias);
    // Joins the fetch the pull started.
    expect(await rates.lookup('2026-07-14', 'KPW', 'EUR')).toEqual({ status: 'notCovered' });

    const { trip: pulledTrip, rates: pulled } = await pull(trip.id, kasias);
    expect(pulled).toEqual([]);
    expect(pulledTrip?.expenses).toHaveLength(1);
  });

  it('keeps a Manual rate as typed, and pulls the rate it is chained through instead of its own', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    frankfurter.set('2026-07-14', 'PLN', 'EUR', 0.235);
    // Typed while the Trip was in PLN: 1000 KPW were charged as 4.50 PLN.
    const expense: Expense = {
      ...plainExpense(kasia),
      currency: 'KPW',
      manualRate: { kind: 'charged', amount: 450, currency: 'PLN' },
    };
    await push(trip.id, kasias, change(expense));
    const fetched = frankfurter.requests.length;

    await eventually(async () =>
      expect(await pull(trip.id, kasias)).toMatchObject({
        trip: { expenses: [stored(expense, 1, kasia.id)] },
        rates: [{ date: '2026-07-14', from: 'PLN', to: 'EUR', rate: '0.235', fixed: true }],
      }),
    );
    const bases = frankfurter.requests.slice(fetched).map((query) => query.get('base'));
    expect(bases).not.toContain('KPW');
  });

  it('tells the notifier about the Expense changes a push applied, with the versions they made and who made them', async () => {
    const { trip, anias, kasia, ania } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    const created = change(expense);
    const edited = change({ ...expense, title: 'Konzum' }, 1);

    await push(trip.id, anias, created, edited, participantChange(participant('Ola')));

    expect(notifiedOf(trip.id)).toEqual([
      [
        { id: created.id, version: 1, by: ania.id },
        { id: edited.id, version: 2, by: ania.id },
      ],
    ]);
  });

  it('tells the notifier nothing of a Conflict, a rejected change, a retried one or Trip details', async () => {
    const { trip, kasias, kasia } = await tripWithKasiaAndAnia();
    const expense = plainExpense(kasia);
    const accepted = change(expense);
    await push(trip.id, kasias, accepted);

    await push(
      trip.id,
      kasias,
      // Retried, a Conflict (version 1 is taken), and an Expense paid by nobody in the Trip.
      accepted,
      change({ ...expense, title: 'Konzum' }),
      change(plainExpense(participant('Stranger'))),
      tripChange({ name: 'Croatia', currency: 'EUR' }),
    );

    expect(notifiedOf(trip.id)).toEqual([[{ id: accepted.id, version: 1, by: kasia.id }]]);
  });
});
