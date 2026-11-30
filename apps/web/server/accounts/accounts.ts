import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { accounts, allowlist, sessions } from '../db/schema';
import type { VerifiedIdentity } from './identity';

/** A day, which a session slides by at most once and the purge runs once in. */
export const DAY_MS = 24 * 60 * 60 * 1000;

// What the database throws for an Account whose email another Account has.
const emailTakenError = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint_name: z.literal('accounts_email_unique'),
  }),
});

/** How long a session lasts unused: it slides for as long as it is used (ADR 0007). */
export const SESSION_LIFETIME_MS = 180 * DAY_MS;

/** A session's token as kept: random, so a plain hash hides it from a database leak. */
function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A new session's token for the device's cookie, and when it expires unused. */
export type NewSession = { token: string; expiresAt: Date };

/**
 * A session a token names: its id, which names what the session holds (its Notification
 * subscriptions), its Account, when it expires, and whether this lookup slid it, so the
 * device's cookie is to be written again with the new expiry.
 */
export type Session = { id: string; accountId: string; expiresAt: Date; slid: boolean };

/**
 * Accounts and their sessions, kept in `db`: the only reader and writer of their tables, and
 * the reader of the Allowlist, which only the operator writes. Knows nothing of providers:
 * a sign-in comes to it as a verified identity.
 */
export function createAccounts(db: Database) {
  /** `signIn`'s transaction, which throws on a unique constraint it violates. */
  function signInOnce(identity: VerifiedIdentity): Promise<NewSession | 'notAllowed'> {
    const { issuer, subject, email, name } = identity;
    const now = new Date();
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .update(accounts)
        .set({ email, name, lastSignedInAt: now })
        .where(and(eq(accounts.issuer, issuer), eq(accounts.subject, subject)))
        .returning({ id: accounts.id });
      let accountId = existing?.id;
      if (!accountId) {
        const [allowed] = await tx.select().from(allowlist).where(eq(allowlist.email, email));
        if (!allowed) return 'notAllowed';
        // A first sign-in of the same person on another device at once may have created it.
        const [created] = await tx
          .insert(accounts)
          .values({ issuer, subject, email, name, createdAt: now, lastSignedInAt: now })
          .onConflictDoUpdate({
            target: [accounts.issuer, accounts.subject],
            set: { email, name, lastSignedInAt: now },
          })
          .returning({ id: accounts.id });
        // SAFETY: an insert that updates on conflict returns its row or throws.
        accountId = created!.id;
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
      await tx.insert(sessions).values({
        tokenHash: hashSessionToken(token),
        accountId,
        createdAt: now,
        lastSeenAt: now,
        expiresAt,
      });
      return { token, expiresAt };
    });
  }

  return {
    /**
     * Completes a sign-in: the identity's Account, its email and name refreshed, or a new one
     * when the Allowlist has its email, and a new session for it. Refused, it stores nothing,
     * no Account and no session: `notAllowed`, or `emailTakenBy` the issuer of another Account
     * that has the email, new or refreshed (ADR 0007: sign-ins are never joined by email).
     */
    async signIn(
      identity: VerifiedIdentity,
    ): Promise<NewSession | 'notAllowed' | { emailTakenBy: string }> {
      try {
        return await signInOnce(identity);
      } catch (error) {
        if (!emailTakenError.safeParse(error).success) throw error;
        const [holder] = await db
          .select({ issuer: accounts.issuer })
          .from(accounts)
          .where(eq(accounts.email, identity.email));
        // Gone only if it let go of the email in between: rare, and signing in again works.
        if (!holder) throw error;
        return { emailTakenBy: holder.issuer };
      }
    },

    /**
     * The session `token` names, unless it expired. Seen a day or more after it was last
     * seen, it slides: it then lasts `SESSION_LIFETIME_MS` from now. So its row, and the
     * device's cookie, are written at most once a day.
     */
    async session(token: string): Promise<Session | null> {
      const now = new Date();
      const tokenHash = hashSessionToken(token);
      const [found] = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)));
      if (!found) return null;
      const { id, accountId } = found;
      if (now.getTime() - found.lastSeenAt.getTime() < DAY_MS) {
        return { id, accountId, expiresAt: found.expiresAt, slid: false };
      }
      const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
      await db.update(sessions).set({ lastSeenAt: now, expiresAt }).where(eq(sessions.id, id));
      return { id, accountId, expiresAt, slid: true };
    },

    /** The Account as its owner sees it, or `null` when it is gone. */
    async account(id: string): Promise<{ id: string; email: string; name: string } | null> {
      const [found] = await db
        .select({ id: accounts.id, email: accounts.email, name: accounts.name })
        .from(accounts)
        .where(eq(accounts.id, id));
      return found ?? null;
    },

    /** Ends the session `token` names, if there is one, and with it its subscriptions. */
    async signOut(token: string): Promise<void> {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)));
    },

    /**
     * Deletes the sessions that have expired, and with them their subscriptions: run once a
     * day (`server/plugins/session-purge.ts`), so none outlives its expiry by more than a day.
     */
    async purgeExpiredSessions(): Promise<void> {
      await db.delete(sessions).where(lte(sessions.expiresAt, new Date()));
    },
  };
}

/** The Accounts module (`createAccounts`). */
export type Accounts = ReturnType<typeof createAccounts>;
