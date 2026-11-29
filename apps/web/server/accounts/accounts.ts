import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { Database } from '../db/client';
import { accounts, allowlist, sessions } from '../db/schema';
import type { VerifiedIdentity } from './identity';

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a session lasts unused: it slides for as long as it is used (ADR 0007). */
export const SESSION_LIFETIME_MS = 180 * DAY_MS;

/** A session's token as kept: random, so a plain hash hides it from a database leak. */
function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A new session's token for the device's cookie, and when it expires unused. */
export type NewSession = { token: string; expiresAt: Date };

/**
 * A session a token names: its Account, when it expires, and whether this lookup slid it,
 * so the device's cookie is to be written again with the new expiry.
 */
export type Session = { accountId: string; expiresAt: Date; slid: boolean };

/**
 * Accounts and their sessions, kept in `db`: the only reader and writer of their tables, and
 * the reader of the Allowlist, which only the operator writes. Knows nothing of providers:
 * a sign-in comes to it as a verified identity.
 */
export function createAccounts(db: Database) {
  return {
    /**
     * Completes a sign-in: the identity's Account, its email and name refreshed, or a new one
     * when the Allowlist has its email, and a new session for it. `notAllowed` stores nothing:
     * no Account and no session.
     */
    async signIn(identity: VerifiedIdentity): Promise<NewSession | 'notAllowed'> {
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
          const [created] = await tx
            .insert(accounts)
            .values({ issuer, subject, email, name, createdAt: now, lastSignedInAt: now })
            .returning({ id: accounts.id });
          // SAFETY: an insert without a conflict clause returns its row or throws.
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
      if (now.getTime() - found.lastSeenAt.getTime() < DAY_MS) {
        return { accountId: found.accountId, expiresAt: found.expiresAt, slid: false };
      }
      const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
      await db
        .update(sessions)
        .set({ lastSeenAt: now, expiresAt })
        .where(eq(sessions.id, found.id));
      return { accountId: found.accountId, expiresAt, slid: true };
    },

    /** The Account as its owner sees it, or `null` when it is gone. */
    async account(id: string): Promise<{ id: string; email: string; name: string } | null> {
      const [found] = await db
        .select({ id: accounts.id, email: accounts.email, name: accounts.name })
        .from(accounts)
        .where(eq(accounts.id, id));
      return found ?? null;
    },

    /** Ends the session `token` names, if there is one. */
    async signOut(token: string): Promise<void> {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)));
    },
  };
}

/** The Accounts module (`createAccounts`). */
export type Accounts = ReturnType<typeof createAccounts>;
