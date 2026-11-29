import type { IDToken } from 'openid-client';
import { describe, expect, it } from 'vitest';
import { verifiedIdentity } from '../../server/accounts/identity';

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
