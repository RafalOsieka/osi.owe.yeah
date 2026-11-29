import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { z } from 'zod';

/**
 * The ui suite's port for the stand-in, fixed so that `playwright.config.ts` can point the servers
 * it starts here. Next to the Frankfurter stand-in's.
 */
export const UI_OIDC_PORT = 25812;

/** The port `vp run dev:oidc` serves the stand-in on, for local development. */
export const DEV_OIDC_PORT = 5556;

/** The one client the stand-in knows, which the server under test signs in as for every provider. */
export const STAND_IN_CLIENT = { id: 'owe-yeah', secret: 'stand-in-secret' } as const;

/** The tenant every personal Microsoft account (outlook.com, hotmail.com, live.com) is in. */
export const MICROSOFT_PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

const person = {
  subject: z.string().min(1),
  email: z.string(),
  emailVerified: z.boolean(),
  name: z.string(),
};

const identitySchema = z.discriminatedUnion('looksLike', [
  z.object({ looksLike: z.literal('google'), ...person }),
  z.object({
    looksLike: z.literal('microsoft'),
    // Another tenant is a work or school account.
    tenant: z.string().default(MICROSOFT_PERSONAL_TENANT),
    ...person,
  }),
]);

/**
 * Who signs in, and whose ID token it looks like. For Google, `subject` is the `sub`. For
 * Microsoft it is the `oid`, with `tid` from `tenant`, and `sub` pairwise per client as there.
 */
export type Identity = z.input<typeof identitySchema>;

/** Who signs in until a test or a dev run chooses someone else. */
export const DEFAULT_IDENTITY = {
  looksLike: 'google',
  subject: 'alex',
  email: 'alex@example.com',
  emailVerified: true,
  name: 'Alex',
} satisfies Identity;

/** The claims of `identity`'s ID token, apart from those every token has. */
function claimsOf(identity: z.output<typeof identitySchema>) {
  if (identity.looksLike === 'google') {
    return {
      sub: identity.subject,
      email: identity.email,
      email_verified: identity.emailVerified,
      name: identity.name,
    };
  }
  return {
    sub: createHash('sha256')
      .update(`${STAND_IN_CLIENT.id} ${identity.subject}`)
      .digest('base64url'),
    oid: identity.subject,
    tid: identity.tenant,
    ver: '2.0',
    name: identity.name,
    preferred_username: identity.email,
    // A registration with `removeUnverifiedEmailClaim` gets `email` only once it is verified,
    // and never an `email_verified`. JSON leaves an undefined claim out.
    email: identity.emailVerified ? identity.email : undefined,
  };
}

/**
 * A stand-in OpenID Connect provider at the HTTP boundary, so no suite or local run reaches
 * Google or Microsoft. It serves discovery, a JWKS, an `/authorize` that shows nothing and
 * redirects straight back with a code, and a `/token` that checks the code, the PKCE verifier
 * and `STAND_IN_CLIENT`'s credentials (`client_secret_post`) and returns an ID token signed
 * with a key made at start.
 *
 * Each sign-in is `DEFAULT_IDENTITY` until `signInAs`, or a `PUT /identity` with an `Identity`
 * as JSON from another process, chooses who signs in from then on. Every sign-in takes the
 * identity chosen when its `/authorize` came, so sign-ins as different people must not overlap.
 * Listens on `port`, or on any free one by default.
 */
export async function startOidcProvider(port = 0) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...(await exportJWK(publicKey)), kid: 'stand-in', alg: 'RS256', use: 'sig' };
  let identity = identitySchema.parse(DEFAULT_IDENTITY);
  // An authorization code → what its `/authorize` asked for, until it is exchanged.
  const codes = new Map<
    string,
    { identity: typeof identity; redirectUri: string; challenge: string; nonce: string | null }
  >();
  let issuer = '';

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', issuer);
    const query = url.searchParams;
    const json = <Body>(status: number, body: Body) =>
      response
        .writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(body));

    switch (`${request.method} ${url.pathname}`) {
      case 'GET /.well-known/openid-configuration':
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          scopes_supported: ['openid', 'email', 'profile'],
          token_endpoint_auth_methods_supported: ['client_secret_post'],
          code_challenge_methods_supported: ['S256'],
        });
      case 'GET /jwks':
        return json(200, { keys: [key] });
      case 'GET /authorize': {
        const redirectUri = query.get('redirect_uri');
        const challenge = query.get('code_challenge');
        if (
          query.get('client_id') !== STAND_IN_CLIENT.id ||
          query.get('response_type') !== 'code' ||
          !query.get('scope')?.split(' ').includes('openid') ||
          query.get('code_challenge_method') !== 'S256' ||
          !redirectUri ||
          !challenge
        ) {
          return response.writeHead(400).end('invalid_request');
        }
        const code = randomBytes(16).toString('base64url');
        codes.set(code, { identity, redirectUri, challenge, nonce: query.get('nonce') });
        const back = new URL(redirectUri);
        back.searchParams.set('code', code);
        const state = query.get('state');
        if (state !== null) back.searchParams.set('state', state);
        return response.writeHead(302, { location: back.href }).end();
      }
      case 'POST /token': {
        const form = new URLSearchParams(await text(request));
        if (
          form.get('client_id') !== STAND_IN_CLIENT.id ||
          form.get('client_secret') !== STAND_IN_CLIENT.secret
        ) {
          return json(401, { error: 'invalid_client' });
        }
        const code = form.get('code') ?? '';
        const granted = codes.get(code);
        codes.delete(code);
        const challenge = createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest('base64url');
        if (
          form.get('grant_type') !== 'authorization_code' ||
          !granted ||
          granted.redirectUri !== form.get('redirect_uri') ||
          granted.challenge !== challenge
        ) {
          return json(400, { error: 'invalid_grant' });
        }
        const idToken = await new SignJWT({
          ...claimsOf(granted.identity),
          nonce: granted.nonce ?? undefined,
        })
          .setProtectedHeader({ alg: 'RS256', kid: key.kid, typ: 'JWT' })
          .setIssuer(issuer)
          .setAudience(STAND_IN_CLIENT.id)
          .setIssuedAt()
          .setExpirationTime('1h')
          .sign(privateKey);
        return json(200, {
          access_token: randomBytes(16).toString('base64url'),
          token_type: 'Bearer',
          expires_in: 3600,
          scope: 'openid email profile',
          id_token: idToken,
        });
      }
      case 'PUT /identity':
        try {
          identity = identitySchema.parse(JSON.parse(await text(request)));
        } catch (error) {
          return response.writeHead(400).end(String(error));
        }
        return response.writeHead(204).end();
      default:
        return response.writeHead(404).end();
    }
  });
  // A fixed port may be taken: that rejects instead of waiting for ever.
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  // SAFETY: a server listening on a TCP port has an `AddressInfo` address.
  const { port: listening } = server.address() as AddressInfo;
  issuer = `http://127.0.0.1:${listening}`;

  return {
    issuer,
    /** Chooses who signs in from now on. */
    signInAs(next: Identity): void {
      identity = identitySchema.parse(next);
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// `vp run dev:oidc`: the stand-in for local development, until stopped.
if (import.meta.main) {
  const { issuer } = await startOidcProvider(DEV_OIDC_PORT);
  console.log(
    `Stand-in OIDC provider at ${issuer}, signing in as ${DEFAULT_IDENTITY.email}.\n` +
      `Choose who signs in from now on: curl -X PUT ${issuer}/identity -H 'content-type: application/json' ` +
      `-d '{"looksLike":"google","subject":"kasia","email":"kasia@example.com","emailVerified":true,"name":"Kasia"}'`,
  );
}
