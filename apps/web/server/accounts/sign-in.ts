import { PROVIDERS } from '@osi/owe-yeah-domain';
import type { Provider } from '@osi/owe-yeah-domain';
import * as client from 'openid-client';
import { z } from 'zod';
import { verifiedIdentity } from './identity';
import type { IdentityRefusal, VerifiedIdentity } from './identity';

/** A provider's registration of this app: its OAuth client, and its issuer's address. */
export type ProviderSettings = { clientId: string; clientSecret: string; issuer: string };

/** What the sign-in flow is configured with (`runtimeConfig`). */
export type SignInSettings = {
  /** The app's public origin, which the providers redirect back to. */
  origin: string;
  /** Each provider's registration; one without a client id is not offered. */
  providers: Record<Provider, ProviderSettings>;
  /** Lets an issuer answer over plain http: the stand-in provider, in development and tests. */
  insecureIssuer: boolean;
};

/**
 * What the device keeps in a short-lived cookie from a sign-in's start to its callback: the
 * `state`, nonce and PKCE verifier the callback checks, and where to return to.
 */
export const pendingSignInSchema = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  returnTo: z.string(),
});

export type PendingSignIn = z.infer<typeof pendingSignInSchema>;

/**
 * `value` if it is a path of this app, else `/`: a sign-in only ever returns to the app, never
 * to an address someone put in a link.
 */
export function returnPath(value: string): string {
  if (!value.startsWith('/')) {
    return '/';
  }
  const base = 'http://app.invalid';
  const url = new URL(value, base);
  // Dot segments resolve after the origin is taken: `/.//evil.example` keeps it, yet comes
  // back as `//evil.example`, another site's address.
  if (url.origin !== base || url.pathname.startsWith('//')) {
    return '/';
  }
  return `${url.pathname}${url.search}`;
}

/**
 * Signing in through OpenID Connect providers (`openid-client`), as a full-page redirect: a
 * start per provider and its callback. Throws when no provider is configured, so the server
 * refuses to start without one.
 */
export function createSignIn({ origin, providers, insecureIssuer }: SignInSettings) {
  const configured = PROVIDERS.filter(
    (provider) => providers[provider].clientId && providers[provider].clientSecret,
  );
  if (configured.length === 0) {
    throw new Error(
      'No sign-in provider is configured: set NUXT_GOOGLE_CLIENT_ID or NUXT_MICROSOFT_CLIENT_ID, and its secret',
    );
  }
  if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
    throw new Error(`NUXT_ORIGIN must be the app's public origin, e.g. https://example.com`);
  }

  // Each provider's discovered configuration, fetched on its first sign-in and kept; a failed
  // discovery is tried again on the next.
  const discovered = new Map<Provider, Promise<client.Configuration>>();
  function configuration(provider: Provider): Promise<client.Configuration> {
    const known = discovered.get(provider);
    if (known) {
      return known;
    }
    const { clientId, clientSecret, issuer } = providers[provider];
    const discovering = client.discovery(
      new URL(issuer),
      clientId,
      clientSecret,
      undefined,
      insecureIssuer ? { execute: [client.allowInsecureRequests] } : undefined,
    );
    discovered.set(provider, discovering);
    discovering.catch(() => discovered.delete(provider));
    return discovering;
  }

  const redirectUri = (provider: Provider) => `${origin}/auth/${provider}/callback`;

  return {
    /** The providers this server offers: those configured with a client id and secret. */
    providers: configured,

    /** Whether `name` is a provider this server offers. */
    offers(name: string | undefined): name is Provider {
      return configured.some((provider) => provider === name);
    },

    /**
     * Starts a sign-in with `provider` that returns to `returnTo`, a path of the app
     * (`returnPath`): the provider's address to send the browser to, and what the callback
     * needs to check it, which the browser keeps meanwhile.
     */
    async start(
      provider: Provider,
      returnTo: string,
    ): Promise<{ url: URL; pending: PendingSignIn }> {
      const config = await configuration(provider);
      const pending = {
        state: client.randomState(),
        nonce: client.randomNonce(),
        verifier: client.randomPKCECodeVerifier(),
        returnTo,
      };
      const url = client.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri(provider),
        scope: 'openid email profile',
        code_challenge: await client.calculatePKCECodeChallenge(pending.verifier),
        code_challenge_method: 'S256',
        state: pending.state,
        nonce: pending.nonce,
        // The account chooser, so "Sign in with another account" can pick another one.
        prompt: 'select_account',
      });
      return { url, pending };
    },

    /**
     * Completes a sign-in at its callback, whose query is `search`: exchanges the code and
     * validates the ID token against what `pending` kept. The verified identity it names, or why
     * it names none (`verifiedIdentity`). Throws for a sign-in that failed or was cancelled at
     * the provider, or that doesn't match `pending`.
     */
    async complete(
      provider: Provider,
      search: string,
      pending: PendingSignIn,
    ): Promise<VerifiedIdentity | IdentityRefusal> {
      const config = await configuration(provider);
      const tokens = await client.authorizationCodeGrant(
        config,
        new URL(`${redirectUri(provider)}${search}`),
        {
          pkceCodeVerifier: pending.verifier,
          expectedState: pending.state,
          expectedNonce: pending.nonce,
          idTokenExpected: true,
        },
      );
      const claims = tokens.claims();
      if (!claims) {
        throw new Error('The token response has no ID token');
      }
      return verifiedIdentity(provider, claims);
    },
  };
}

/** The sign-in flow (`createSignIn`). */
export type SignIn = ReturnType<typeof createSignIn>;
