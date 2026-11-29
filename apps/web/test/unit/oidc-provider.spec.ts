import { createRemoteJWKSet, jwtVerify } from 'jose';
import * as client from 'openid-client';
import { afterAll, describe, expect, it } from 'vitest';
import {
  MICROSOFT_PERSONAL_TENANT,
  personCookie,
  STAND_IN_CLIENT,
  startOidcProvider,
} from '../e2e/harness/oidc-provider';

const provider = await startOidcProvider();
afterAll(provider.close);

const redirectUri = 'http://localhost:3000/api/auth/callback';
const config = await client.discovery(
  new URL(provider.issuer),
  STAND_IN_CLIENT.id,
  STAND_IN_CLIENT.secret,
  undefined,
  { execute: [client.allowInsecureRequests] },
);

/**
 * Signs in as the server under test will: an authorization request with PKCE, state and nonce,
 * the redirect back with a code, and the code exchanged for tokens that `openid-client` checks.
 * `verifier` stands in for the PKCE verifier sent with the code, and `cookie` is the browser's.
 */
async function signIn(verifier?: string, cookie?: string) {
  const codeVerifier = client.randomPKCECodeVerifier();
  const state = client.randomState();
  const nonce = client.randomNonce();
  const authorization = client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: 'openid email profile',
    code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
    code_challenge_method: 'S256',
    state,
    nonce,
  });

  const redirect = await fetch(authorization, {
    redirect: 'manual',
    headers: cookie ? { cookie } : {},
  });
  const callback = new URL(redirect.headers.get('location') ?? '');
  expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri);

  const tokens = await client.authorizationCodeGrant(config, callback, {
    pkceCodeVerifier: verifier ?? codeVerifier,
    expectedState: state,
    expectedNonce: nonce,
  });
  return { tokens, nonce };
}

describe('the stand-in OIDC provider', () => {
  it('exchanges a code with PKCE for an ID token signed with a key from its JWKS', async () => {
    provider.signInAs({
      looksLike: 'google',
      subject: 'kasia-google',
      email: 'Kasia@Example.com',
      emailVerified: true,
      name: 'Kasia',
    });

    const { tokens, nonce } = await signIn();
    const jwks = createRemoteJWKSet(new URL(config.serverMetadata().jwks_uri ?? ''));
    const { payload } = await jwtVerify(tokens.id_token ?? '', jwks, {
      issuer: provider.issuer,
      audience: STAND_IN_CLIENT.id,
    });

    expect(payload).toMatchObject({
      sub: 'kasia-google',
      email: 'Kasia@Example.com',
      email_verified: true,
      name: 'Kasia',
      nonce,
    });
  });

  it('refuses a code exchanged with another PKCE verifier', async () => {
    await expect(signIn(client.randomPKCECodeVerifier())).rejects.toMatchObject({
      error: 'invalid_grant',
    });
  });

  it('signs in whom it is told over HTTP, looking like a personal Microsoft account', async () => {
    const choose = (emailVerified: boolean) =>
      fetch(`${provider.issuer}/person`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          looksLike: 'microsoft',
          subject: '00000000-0000-0000-0123-456789abcdef',
          email: 'kasia@outlook.com',
          emailVerified,
          name: 'Kasia',
        }),
      });

    expect((await choose(true)).status).toBe(204);
    const verified = (await signIn()).tokens.claims();
    expect((await choose(false)).status).toBe(204);
    const unverified = (await signIn()).tokens.claims();

    expect(verified).toMatchObject({
      tid: MICROSOFT_PERSONAL_TENANT,
      oid: '00000000-0000-0000-0123-456789abcdef',
      email: 'kasia@outlook.com',
      name: 'Kasia',
    });
    expect(verified).not.toHaveProperty('email_verified');
    // Microsoft's `sub` is pairwise per app registration, unlike its `oid`.
    expect(verified?.sub).not.toBe(verified?.oid);
    // With `removeUnverifiedEmailClaim`, an unverified email is left out.
    expect(unverified).not.toHaveProperty('email');
    expect(unverified?.sub).toBe(verified?.sub);
  });

  it("signs a browser in as its cookie's person, whoever is chosen for everyone else", async () => {
    provider.signInAs({
      looksLike: 'google',
      subject: 'alex',
      email: 'alex@example.com',
      emailVerified: true,
      name: 'Alex',
    });
    const { name, value } = personCookie({
      looksLike: 'google',
      subject: 'ola',
      email: 'ola@example.com',
      emailVerified: false,
      name: 'Ola',
    });

    const { tokens } = await signIn(undefined, `other=1; ${name}=${value}`);

    expect(tokens.claims()).toMatchObject({ sub: 'ola', email_verified: false, name: 'Ola' });
  });
});
