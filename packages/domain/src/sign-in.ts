import { z } from 'zod';

/** The providers people can sign in with, when the server is configured with them. */
export const PROVIDERS = ['google', 'microsoft'] as const;

export const providerSchema = z.enum(PROVIDERS);

export type Provider = z.infer<typeof providerSchema>;

/** The providers this server offers, one sign-in button each (`/api/providers`). */
export const providersResponseSchema = z.object({ providers: z.array(providerSchema) });

export type ProvidersResponse = z.infer<typeof providersResponseSchema>;

/** The signed-in Account as `/api/me` gives it to its own device, with the provider it signs in with. */
export const meResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  provider: providerSchema,
});

export type MeResponse = z.infer<typeof meResponseSchema>;

/**
 * Why the server refused a sign-in, which its callback tells the app in the fragment of the
 * address it returns to, so the email reaches no server log. Nothing was stored for any of them:
 * - `notAllowed`: the email isn't on the Allowlist and no Account has it.
 * - `emailTaken`: another Account has the email, and signs in with `provider` (ADR 0007: sign-ins
 *   are never joined by email).
 * - `noVerifiedEmail`: the provider vouched for no email.
 * - `workAccount`: a work or school Microsoft account, as only personal ones sign in.
 * - `rateLimited`: the request rate limiter stopped the sign-in.
 */
export const signInRefusalSchema = z.discriminatedUnion('refused', [
  z.object({ refused: z.literal('notAllowed'), email: z.string() }),
  z.object({ refused: z.literal('emailTaken'), email: z.string(), provider: providerSchema }),
  z.object({ refused: z.literal('noVerifiedEmail') }),
  z.object({ refused: z.literal('workAccount') }),
  z.object({ refused: z.literal('rateLimited') }),
]);

export type SignInRefusal = z.infer<typeof signInRefusalSchema>;
