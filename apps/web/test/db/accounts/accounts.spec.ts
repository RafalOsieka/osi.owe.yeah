import { expect, it, onTestFinished, vi } from 'vitest';
import { createAccounts } from '../../../server/accounts/accounts';
import type { VerifiedIdentity } from '../../../server/accounts/identity';
import { accounts, allowlist, sessions } from '../../../server/db/schema';
import { describeWithDocker } from '../../e2e/harness/postgres';
import { useMigratedDatabase } from '../database';

const describeDb = describeWithDocker();

const DAY = 24 * 60 * 60 * 1000;

/** The issuer of personal Microsoft accounts, as an Account keeps it. */
const microsoftIssuer =
  'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0';

/** Kasia, signing in with Google. */
const kasia: VerifiedIdentity = {
  issuer: 'https://accounts.google.com',
  subject: 'kasia',
  email: 'kasia@gmail.com',
  name: 'Kasia',
};

describeDb('Accounts', () => {
  const db = useMigratedDatabase();

  /** Puts emails on the Allowlist, as the operator does. */
  async function allow(...emails: Array<string>): Promise<void> {
    await db()
      .insert(allowlist)
      .values(emails.map((email) => ({ email })))
      .onConflictDoNothing();
  }

  /** Signs in, expecting the sign-in to be let in, and returns its session's token. */
  async function signedIn(identity: VerifiedIdentity): Promise<string> {
    const signIn = await createAccounts(db()).signIn(identity);
    if (signIn === 'notAllowed' || 'emailTakenBy' in signIn) {
      throw new Error(`${identity.email} was refused: ${JSON.stringify(signIn)}`);
    }
    return signIn.token;
  }

  it('creates an Account for an allowlisted email, with a session that names it', async () => {
    await allow(kasia.email);
    const accountsOf = createAccounts(db());

    const token = await signedIn(kasia);

    const session = await accountsOf.session(token);
    expect(session).not.toBeNull();
    expect(await accountsOf.account(session!.accountId)).toEqual({
      id: session!.accountId,
      email: 'kasia@gmail.com',
      name: 'Kasia',
      issuer: kasia.issuer,
    });
  });

  it('refuses to create an Account for an email not on the Allowlist, storing nothing', async () => {
    const tomek = { ...kasia, subject: 'tomek', email: 'tomek@gmail.com', name: 'Tomek' };

    const stored = async () => ({
      accounts: await db().$count(accounts),
      sessions: await db().$count(sessions),
    });
    const before = await stored();

    expect(await createAccounts(db()).signIn(tomek)).toBe('notAllowed');

    // Nothing the module could find: the tables it would have written to are as they were.
    expect(await stored()).toEqual(before);
  });

  it('lets an existing Account in without the Allowlist, with its email and name refreshed', async () => {
    const ola = { ...kasia, subject: 'ola', email: 'ola@gmail.com', name: 'Ola' };
    await allow(ola.email);
    const accountsOf = createAccounts(db());
    const first = await accountsOf.session(await signedIn(ola));
    await db().delete(allowlist);

    const renamed = { ...ola, email: 'ola.kowalska@gmail.com', name: 'Ola Kowalska' };
    const second = await accountsOf.session(await signedIn(renamed));

    expect(second?.accountId).toBe(first?.accountId);
    expect(await accountsOf.account(second!.accountId)).toMatchObject({
      email: 'ola.kowalska@gmail.com',
      name: 'Ola Kowalska',
    });
  });

  it('refuses a sign-in whose email another Account has, naming its issuer, storing nothing, and never joins them', async () => {
    const ewa = { ...kasia, subject: 'ewa', email: 'ewa@gmail.com', name: 'Ewa' };
    await allow(ewa.email);
    const accountsOf = createAccounts(db());
    const first = await accountsOf.session(await signedIn(ewa));
    const stored = async () => ({
      accounts: await db().$count(accounts),
      sessions: await db().$count(sessions),
    });
    const before = await stored();

    // The same address, signing in with Microsoft.
    const other = { ...ewa, issuer: microsoftIssuer, subject: 'ewa-oid', name: 'Ewa Nowak' };
    expect(await accountsOf.signIn(other)).toEqual({ emailTakenBy: kasia.issuer });

    expect(await stored()).toEqual(before);
    expect(await accountsOf.account(first!.accountId)).toMatchObject({ name: 'Ewa' });
  });

  it("refuses an existing Account's sign-in whose refreshed email another Account has, keeping it as it was", async () => {
    const zosia = { ...kasia, subject: 'zosia', email: 'zosia@gmail.com', name: 'Zosia' };
    const zosiaAtMicrosoft = {
      issuer: microsoftIssuer,
      subject: 'zosia-oid',
      email: 'zosia@outlook.com',
      name: 'Zosia',
    };
    await allow(zosia.email, zosiaAtMicrosoft.email);
    const accountsOf = createAccounts(db());
    await signedIn(zosia);
    const atMicrosoft = await accountsOf.session(await signedIn(zosiaAtMicrosoft));
    const sessionsBefore = await db().$count(sessions);

    // Microsoft now says her email is the one her Google Account has.
    const refreshed = { ...zosiaAtMicrosoft, email: zosia.email, name: 'Zosia Nowak' };
    expect(await accountsOf.signIn(refreshed)).toEqual({ emailTakenBy: kasia.issuer });

    expect(await db().$count(sessions)).toBe(sessionsBefore);
    expect(await accountsOf.account(atMicrosoft!.accountId)).toMatchObject({
      email: 'zosia@outlook.com',
      name: 'Zosia',
    });
  });

  it('keeps a session per sign-in, and signing out ends only its own', async () => {
    const ania = { ...kasia, subject: 'ania', email: 'ania@gmail.com', name: 'Ania' };
    await allow(ania.email);
    const accountsOf = createAccounts(db());
    const phone = await signedIn(ania);
    const laptop = await signedIn(ania);

    await accountsOf.signOut(phone);

    expect(await accountsOf.session(phone)).toBeNull();
    expect(await accountsOf.session(laptop)).not.toBeNull();
  });

  it('knows no session by a token it never gave', async () => {
    expect(await createAccounts(db()).session('not-a-token')).toBeNull();
  });

  it('slides a session in use for 180 days, at most once a day, and ends one unused for longer', async () => {
    const marta = { ...kasia, subject: 'marta', email: 'marta@gmail.com', name: 'Marta' };
    await allow(marta.email);
    const start = new Date('2026-07-01T10:00:00Z').getTime();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    onTestFinished(() => void vi.useRealTimers());
    const accountsOf = createAccounts(db());
    const token = await signedIn(marta);

    vi.setSystemTime(start + DAY - 60_000);
    expect(await accountsOf.session(token)).toMatchObject({
      slid: false,
      expiresAt: new Date(start + 180 * DAY),
    });

    vi.setSystemTime(start + DAY);
    expect(await accountsOf.session(token)).toMatchObject({
      slid: true,
      expiresAt: new Date(start + 181 * DAY),
    });
    vi.setSystemTime(start + 2 * DAY - 60_000);
    expect(await accountsOf.session(token)).toMatchObject({ slid: false });

    vi.setSystemTime(start + 181 * DAY + 1);
    expect(await accountsOf.session(token)).toBeNull();
  });
});
