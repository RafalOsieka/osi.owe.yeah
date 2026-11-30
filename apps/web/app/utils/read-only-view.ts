import { invitationTokenSchema, tripIdSchema } from '@osi/owe-yeah-domain';
import { z } from 'zod';

// Kept in this tab only, so a reload and a sign-in from the read-only view come back to it,
// and nothing of it stays on the phone once the tab closes.
const READ_ONLY_KEY = 'owe-yeah:read-only';

const readOnlyViewSchema = z.object({
  invitationId: z.uuid(),
  token: invitationTokenSchema,
  tripId: tripIdSchema,
});

/**
 * Seeing a Trip read-only through an Invitation (#311), as "Continue without an account"
 * starts it: the Invitation, with its token, and the Trip it shows. One at a time per tab.
 */
export type ReadOnlyView = z.infer<typeof readOnlyViewSchema>;

/**
 * What a refused sign-in through an Invitation offers instead (`SignInScreen`): seeing the
 * Trip called `tripName` read-only, as `name`, the Participant the Invitation is for.
 */
export type ReadOnlyOffer = { tripName: string; name: string };

/** Starts seeing the Trip of an Invitation read-only in this tab, in place of any other. */
export function startReadOnlyView(view: ReadOnlyView): void {
  sessionStorage.setItem(READ_ONLY_KEY, JSON.stringify(view));
}

/** The read-only view of the Trip `tripId` started in this tab, if one was. */
export function readOnlyViewOf(tripId: string): ReadOnlyView | null {
  try {
    const view = readOnlyViewSchema.parse(JSON.parse(sessionStorage.getItem(READ_ONLY_KEY) ?? ''));
    return view.tripId === tripId ? view : null;
  } catch {
    return null;
  }
}

/** Ends the read-only view of this tab, e.g. once its Invitation joined the Account. */
export function endReadOnlyView(): void {
  sessionStorage.removeItem(READ_ONLY_KEY);
}

/**
 * Whether the read-only view's Join sheet is open (`ReadOnlyCard`), shared with the refused
 * sign-in screen, whose Sign in with another account opens it again.
 */
export function useReadOnlyJoin(): Ref<boolean> {
  return useState('read-only:join', () => false);
}
