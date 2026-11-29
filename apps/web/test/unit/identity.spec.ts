import type { IDToken } from 'openid-client';
import { describe, expect, it } from 'vitest';
import {
  MICROSOFT_PERSONAL_TENANT,
  providerOf,
  verifiedIdentity,
} from '../../server/accounts/identity';

/** A Google ID token's claims, with `claims` in place of Kasia's. */
function google(claims: Partial<IDToken> = {}): IDToken {
  return {
    iss: 'https://accounts.google.com',
    sub: '110169484474386276334',
    aud: 'owe-yeah',
    iat: 1_798_000_000,
    exp: 1_798_003_600,
    email: 'kasia.nowak@gmail.com',
    email_verified: true,
    name: 'Kasia Nowak',
    ...claims,
  };
}

describe('verifiedIdentity from Google', () => {
  it('is the issuer, the subject, the email and the name', () => {
    expect(verifiedIdentity('google', google())).toEqual({
      issuer: 'https://accounts.google.com',
      subject: '110169484474386276334',
      email: 'kasia.nowak@gmail.com',
      name: 'Kasia Nowak',
    });
  });

  it('takes any address Google verified, lowercased, keeping dots and tags', () => {
    expect(verifiedIdentity('google', google({ email: 'Kasia.Nowak+trips@O2.pl' }))).toMatchObject({
      email: 'kasia.nowak+trips@o2.pl',
    });
  });

  it.each([
    ['unverified', { email_verified: false }],
    ['said to be verified as text', { email_verified: 'true' }],
    ['not said to be verified', { email_verified: undefined }],
    ['missing', { email: undefined, email_verified: true }],
    ['empty', { email: '', email_verified: true }],
  ])('refuses a sign-in whose email is %s', (_, claims) => {
    expect(verifiedIdentity('google', google(claims))).toBe('noVerifiedEmail');
  });

  it("names an Account without a name in the token by its email's local part", () => {
    expect(verifiedIdentity('google', google({ name: undefined }))).toMatchObject({
      name: 'kasia.nowak',
    });
  });
});

/** A personal Microsoft account's ID token claims, with `claims` in place of Kasia's. */
function microsoft(claims: Partial<IDToken> = {}): IDToken {
  return {
    iss: `https://login.microsoftonline.com/${MICROSOFT_PERSONAL_TENANT}/v2.0`,
    sub: 'AAAAAAAAAAAAAAAAAAAAAIkzqFVrSaSaFHy782bbtaQ',
    aud: 'owe-yeah',
    iat: 1_798_000_000,
    exp: 1_798_003_600,
    ver: '2.0',
    tid: MICROSOFT_PERSONAL_TENANT,
    oid: '00000000-0000-0000-66f3-3332eca7ea81',
    email: 'Kasia.Nowak@outlook.com',
    preferred_username: 'Kasia.Nowak@outlook.com',
    name: 'Kasia Nowak',
    ...claims,
  };
}

describe('verifiedIdentity from Microsoft', () => {
  it("is keyed on the tenant and the oid, not the registration's sub, with the email lowercased", () => {
    expect(verifiedIdentity('microsoft', microsoft())).toEqual({
      issuer: `https://login.microsoftonline.com/${MICROSOFT_PERSONAL_TENANT}/v2.0`,
      subject: '00000000-0000-0000-66f3-3332eca7ea81',
      email: 'kasia.nowak@outlook.com',
      name: 'Kasia Nowak',
    });
  });

  it('keys the Account on the tenant whoever issued the token, as the stand-in does', () => {
    const fromStandIn = microsoft({ iss: 'http://127.0.0.1:5556', sub: 'another' });

    expect(verifiedIdentity('microsoft', fromStandIn)).toEqual(
      verifiedIdentity('microsoft', microsoft()),
    );
  });

  it('takes the email as verified only when the claim is there', () => {
    expect(verifiedIdentity('microsoft', microsoft({ email: undefined }))).toBe('noVerifiedEmail');
    expect(verifiedIdentity('microsoft', microsoft({ email: '' }))).toBe('noVerifiedEmail');
  });

  it('never takes preferred_username for the email', () => {
    const withoutEmail = microsoft({ email: undefined, preferred_username: 'kasia@outlook.com' });

    expect(verifiedIdentity('microsoft', withoutEmail)).toBe('noVerifiedEmail');
  });

  it('refuses a work or school account, even with an email', () => {
    const work = microsoft({
      tid: '72f988bf-86f1-41af-91ab-2d7cd011db47',
      email: 'kasia@contoso.com',
    });

    expect(verifiedIdentity('microsoft', work)).toBe('workAccount');
  });

  it('throws for a token without its tenant or oid, as a sign-in that failed', () => {
    expect(() => verifiedIdentity('microsoft', microsoft({ oid: undefined }))).toThrow();
    expect(() => verifiedIdentity('microsoft', microsoft({ tid: undefined }))).toThrow();
  });

  it("names an Account without a name in the token by its email's local part", () => {
    expect(verifiedIdentity('microsoft', microsoft({ name: undefined }))).toMatchObject({
      name: 'kasia.nowak',
    });
  });
});

describe('providerOf', () => {
  it("names the provider an Account's issuer signs in with", () => {
    expect(providerOf(`https://login.microsoftonline.com/${MICROSOFT_PERSONAL_TENANT}/v2.0`)).toBe(
      'microsoft',
    );
    expect(providerOf('https://accounts.google.com')).toBe('google');
    // The stand-in's, which signs Google Accounts in during tests.
    expect(providerOf('http://127.0.0.1:5556')).toBe('google');
  });
});
