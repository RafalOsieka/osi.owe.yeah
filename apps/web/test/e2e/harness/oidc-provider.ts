import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { z } from 'zod';

/**
 * The ui suite's port for the stand-in, fixed so that the servers the suite starts can be
 * pointed at it. Next to the Frankfurter stand-in's.
 */
export const UI_OIDC_PORT = 25_812;

/** The port `vp run dev:oidc` serves the stand-in on, for local development. */
const DEV_OIDC_PORT = 5556;

/** The one client the stand-in knows, which the server under test signs in as for every provider. */
export const STAND_IN_CLIENT = { id: 'owe-yeah', secret: 'stand-in-secret' } as const;

/** The tenant every personal Microsoft account (outlook.com, hotmail.com, live.com) is in. */
export const MICROSOFT_PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

const personFields = {
  subject: z.string().min(1),
  email: z.string(),
  emailVerified: z.boolean(),
  name: z.string(),
};

const personSchema = z.discriminatedUnion('looksLike', [
  z.object({ looksLike: z.literal('google'), ...personFields }),
  z.object({
    looksLike: z.literal('microsoft'),
    // Another tenant is a work or school account.
    tenant: z.string().default(MICROSOFT_PERSONAL_TENANT),
    ...personFields,
  }),
]);

/**
 * Who signs in at the provider, and whose ID token theirs looks like. For Google, `subject` is
 * the `sub`. For Microsoft it is the `oid`, with `tid` from `tenant`, and `sub` pairwise per
 * client as there.
 */
export type Person = z.input<typeof personSchema>;

/** Who signs in until a test or a dev run chooses someone else. */
export const DEFAULT_PERSON = {
  looksLike: 'google',
  subject: 'alex',
  email: 'alex@example.com',
  emailVerified: true,
  name: 'Alex',
} satisfies Person;

const PERSON_COOKIE = 'stand-in-person';

/**
 * A cookie for the stand-in's origin that makes one browser sign in as `person`, whoever is
 * chosen for everyone else, so that journeys running in parallel don't take each other's: add
 * it to a Playwright context with the stand-in's `url`.
 */
export function personCookie(person: Person) {
  return { name: PERSON_COOKIE, value: Buffer.from(JSON.stringify(person)).toString('base64url') };
}

/** The person `request`'s cookie names, if it has one. Throws for one that isn't a `Person`. */
function personOfCookie(request: IncomingMessage) {
  const value = request.headers.cookie
    ?.split(/;\s*/)
    .find((cookie) => cookie.startsWith(`${PERSON_COOKIE}=`))
    ?.slice(PERSON_COOKIE.length + 1);
  return value === undefined
    ? undefined
    : personSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString()));
}

/** The claims of `person`'s ID token, apart from those every token has. */
function claimsOf(person: z.output<typeof personSchema>) {
  if (person.looksLike === 'google') {
    return {
      sub: person.subject,
      email: person.email,
      email_verified: person.emailVerified,
      name: person.name,
    };
  }
  return {
    sub: createHash('sha256').update(`${STAND_IN_CLIENT.id} ${person.subject}`).digest('base64url'),
    oid: person.subject,
    tid: person.tenant,
    ver: '2.0',
    name: person.name,
    preferred_username: person.email,
    // A registration with `removeUnverifiedEmailClaim` gets `email` only once it is verified,
    // and never an `email_verified`. JSON leaves an undefined claim out.
    email: person.emailVerified ? person.email : undefined,
  };
}

/**
 * A stand-in OpenID Connect provider at the HTTP boundary, so no suite or local run reaches
 * Google or Microsoft. It serves discovery, a JWKS, an `/authorize` that shows nothing and
 * redirects straight back with a code, and a `/token` that checks the code, the PKCE verifier
 * and `STAND_IN_CLIENT`'s credentials (`client_secret_post`) and returns an ID token signed
 * with a key made at start. Every token has the one issuer, Microsoft-looking ones too.
 *
 * Each sign-in is `DEFAULT_PERSON` until `signInAs`, or a `PUT /person` with a `Person` as JSON
 * from another process, chooses who signs in from then on. A browser with a `personCookie`
 * signs in as that person instead. A sign-in takes whoever was chosen when its `/authorize`
 * came. Listens on `port`, or on any free one by default.
 */
export async function startOidcProvider(port = 0) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...(await exportJWK(publicKey)), kid: 'stand-in', alg: 'RS256', use: 'sig' };
  let chosen = personSchema.parse(DEFAULT_PERSON);
  // An authorization code → what its `/authorize` asked for, until it is exchanged.
  const codes = new Map<
    string,
    { person: typeof chosen; redirectUri: string; challenge: string; nonce: string | null }
  >();
  let issuer = '';

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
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
          subject_types_supported: ['public', 'pairwise'],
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
        let person: typeof chosen;
        try {
          person = personOfCookie(request) ?? chosen;
        } catch (error) {
          return response.writeHead(400).end(`${PERSON_COOKIE}: ${String(error)}`);
        }
        const code = randomBytes(16).toString('base64url');
        codes.set(code, { person, redirectUri, challenge, nonce: query.get('nonce') });
        const callback = new URL(redirectUri);
        callback.searchParams.set('code', code);
        const state = query.get('state');
        if (state !== null) {
          callback.searchParams.set('state', state);
        }
        return response.writeHead(302, { location: callback.href }).end();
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
          ...claimsOf(granted.person),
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
      case 'PUT /person':
        try {
          chosen = personSchema.parse(JSON.parse(await text(request)));
        } catch (error) {
          return response.writeHead(400).end(String(error));
        }
        return response.writeHead(204).end();
      default:
        return response.writeHead(404).end();
    }
  };
  const server = createServer((request, response) => void answer(request, response));
  // A fixed port may be taken: that rejects instead of waiting for ever.
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const { port: listening } = server.address() as AddressInfo;
  issuer = `http://127.0.0.1:${listening}`;

  return {
    issuer,
    signInAs(person: Person): void {
      chosen = personSchema.parse(person);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

// `vp run dev:oidc`: the stand-in for local development, until stopped.
if (import.meta.main) {
  const { issuer } = await startOidcProvider(DEV_OIDC_PORT);
  console.log(
    `Stand-in OIDC provider at ${issuer}, signing in as ${DEFAULT_PERSON.email}.\n` +
      `Choose who signs in from now on: curl -X PUT ${issuer}/person -H 'content-type: application/json' ` +
      `-d '{"looksLike":"google","subject":"kasia","email":"kasia@example.com","emailVerified":true,"name":"Kasia"}'`,
  );
}
