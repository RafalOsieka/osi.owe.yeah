import type { IDToken } from 'openid-client';
import { z } from 'zod';

/** The sign-in providers the server can be configured with. */
export const PROVIDERS = ['google'] as const;

export type Provider = (typeof PROVIDERS)[number];

/**
 * Who signed in, as everything after the provider's ID token sees it: the Account's key
 * (issuer and subject) and its verified email, lowercased, and name.
 */
export type VerifiedIdentity = { issuer: string; subject: string; email: string; name: string };

// Google vouches for an address, Gmail or not, only with `email_verified: true` (#316).
const googleClaims = z.object({
  iss: z.string(),
  sub: z.string(),
  email: z.string().min(1),
  email_verified: z.literal(true),
  name: z.string().optional(),
});

/**
 * Turns an ID token's validated claims into a verified identity, or refuses a sign-in that
 * comes with no verified email (`noVerifiedEmail`). The one place that knows each provider's
 * quirks. Emails are compared lowercased only (ADR 0007).
 */
export function verifiedIdentity(
  _provider: Provider,
  claims: IDToken,
): VerifiedIdentity | 'noVerifiedEmail' {
  const parsed = googleClaims.safeParse(claims);
  if (!parsed.success) return 'noVerifiedEmail';
  const { iss, sub, name } = parsed.data;
  const email = parsed.data.email.toLowerCase();
  return { issuer: iss, subject: sub, email, name: name || email.split('@')[0] || email };
}
