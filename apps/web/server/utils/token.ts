import { createHash, randomBytes } from 'node:crypto';

/**
 * A new secret for a credential the server hands out, such as a session or an Invitation:
 * 32 random bytes, base64url, for a cookie or a link to carry.
 */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * A token as the server keeps it: random, so a plain SHA-256 hides it from a database leak,
 * and the server finds it again by the hash.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
