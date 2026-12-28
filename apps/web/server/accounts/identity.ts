import type { Provider } from '@osi/owe-yeah-domain';
import type { IDToken } from 'openid-client';
import { z } from 'zod';

/**
 * Who signed in, as everything after the provider's ID token sees it: the Account's key
 * (issuer and subject) and its verified email, lowercased, and name.
 */
export type VerifiedIdentity = { issuer: string; subject: string; email: string; name: string };

/** Why a provider's claims make no verified identity (`SignInRefusal`). */
export type IdentityRefusal = 'noVerifiedEmail' | 'workAccount';

/** The tenant every personal Microsoft account (outlook.com, hotmail.com, live.com) is in. */
export const MICROSOFT_PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

// Microsoft's sign-in service, under which each tenant has its own issuer.
const MICROSOFT_LOGIN = 'https://login.microsoftonline.com/';

/**
 * A Microsoft tenant's issuer, as Microsoft's ID tokens name it: an Account's issuer even when
 * the token came from the stand-in provider, so its Accounts are keyed as Microsoft's are.
 */
const microsoftIssuer = (tenant: string) => `${MICROSOFT_LOGIN}${tenant}/v2.0`;

// Google vouches for an address, Gmail or not, only with `email_verified: true` (#316).
const googleClaims = z.object({
  email: z.string().min(1),
  email_verified: z.literal(true),
  name: z.string().optional(),
});

// Microsoft's `sub` is pairwise, so a new registration would change it: an Account is keyed on
// the tenant and `oid`, which needs the `profile` scope. A token without them throws.
const microsoftKey = z.object({ tid: z.string().min(1), oid: z.string().min(1) });

// Microsoft sends no `email_verified`. The registration sets `removeUnverifiedEmailClaim`, so
// `email` comes only once Microsoft has verified it (#316).
const microsoftClaims = z.object({ email: z.string().min(1), name: z.string().optional() });

/** `email` lowercased, and the name, or the email's local part without one. */
function verified(issuer: string, subject: string, email: string, name: string | undefined) {
  const lowercased = email.toLowerCase();
  const fallback = lowercased.split('@')[0] || lowercased;
  return { issuer, subject, email: lowercased, name: name || fallback };
}

/**
 * Turns an ID token's validated claims into a verified identity, or refuses a sign-in that
 * comes with no verified email (`noVerifiedEmail`) or from a work or school Microsoft account
 * (`workAccount`). The one place that knows each provider's quirks. Emails are compared
 * lowercased only (ADR 0007).
 */
export function verifiedIdentity(
  provider: Provider,
  claims: IDToken,
): VerifiedIdentity | IdentityRefusal {
  if (provider === 'google') {
    const parsed = googleClaims.safeParse(claims);
    if (!parsed.success) {
      return 'noVerifiedEmail';
    }
    return verified(claims.iss, claims.sub, parsed.data.email, parsed.data.name);
  }
  const { tid, oid } = microsoftKey.parse(claims);
  if (tid !== MICROSOFT_PERSONAL_TENANT) {
    return 'workAccount';
  }
  const parsed = microsoftClaims.safeParse(claims);
  if (!parsed.success) {
    return 'noVerifiedEmail';
  }
  return verified(microsoftIssuer(tid), oid, parsed.data.email, parsed.data.name);
}

/**
 * The provider an Account signs in with, by its issuer (`verifiedIdentity`): a Microsoft
 * tenant's, else Google's, the only other provider.
 */
export function providerOf(issuer: string): Provider {
  return issuer.startsWith(MICROSOFT_LOGIN) ? 'microsoft' : 'google';
}
