import { z } from 'zod';

/**
 * Why the server refused a sign-in, which its callback tells the app in the fragment of the
 * address it returns to, so the email reaches no server log: `notAllowed`, as the email isn't
 * on the Allowlist and no Account has it (nothing was stored), or `noVerifiedEmail`, as the
 * provider vouched for no email.
 */
export const signInRefusalSchema = z.discriminatedUnion('refused', [
  z.object({ refused: z.literal('notAllowed'), email: z.string() }),
  z.object({ refused: z.literal('noVerifiedEmail') }),
]);

export type SignInRefusal = z.infer<typeof signInRefusalSchema>;
