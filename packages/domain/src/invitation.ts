import { z } from 'zod';
import { participantIdSchema, participantSchema } from './participant.ts';
import { tripIdSchema, tripSchema } from './trip.ts';

/**
 * The request header that carries an Invitation's token. The token travels in the fragment of
 * the Invitation's link (`/invitations/:id#<token>`), which reaches no server log or `Referer`,
 * and the app sends it in this header.
 */
export const INVITATION_TOKEN_HEADER = 'x-invitation-token';

/**
 * The status text of the server's one 404 for an Invitation that doesn't work, whatever the
 * reason: revoked, replaced, joined, its Participant removed, its Trip blocked, or a wrong token.
 */
export const NO_SUCH_INVITATION = 'No such Invitation';

/** An Invitation's token as its link carries it: 32 random bytes, base64url. */
export const invitationTokenSchema = z.string().regex(/^[\w-]{43}$/);

/** The email an Invitation names, compared lowercased as verified emails are. */
export const invitationEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/**
 * An Admin's new Invitation: for an `existing` Participant without an Account, or for a `new`
 * one the Admin names, whom the Invitation adds to the Trip; and the email whose Account joins
 * as them, or `null` for a link that only shows the Trip.
 */
export const invitationRequestSchema = z.object({
  participant: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('existing'), id: participantIdSchema }),
    participantSchema.extend({ kind: z.literal('new') }),
  ]),
  email: invitationEmailSchema.nullable(),
});

export type InvitationRequest = z.infer<typeof invitationRequestSchema>;

/**
 * A new Invitation: its id and its token, which the server keeps only as a hash, so the link
 * made of them shows this once.
 */
export const newInvitationSchema = z.object({ id: z.uuid(), token: invitationTokenSchema });

export type NewInvitation = z.infer<typeof newInvitationSchema>;

/**
 * An Invitation as its link shows it, to whoever holds the token: its Trip, the Participant it
 * is for (`you`), the Trip's Participants, and the email that joins, if it names one.
 */
export const invitationResponseSchema = z.object({
  trip: tripSchema,
  you: participantSchema,
  participants: z.array(participantSchema),
  email: z.string().nullable(),
});

export type InvitationResponse = z.infer<typeof invitationResponseSchema>;

/**
 * A live Invitation to the signed-in Account's email, as My Trips shows it with Join and
 * Decline: by its id, which the session's email stands in for the token with. Like an
 * Invitation its link shows, without the email, which is the Account's own.
 */
export const pendingInvitationSchema = invitationResponseSchema
  .omit({ email: true })
  .extend({ id: z.uuid() });

export type PendingInvitation = z.infer<typeof pendingInvitationSchema>;

/**
 * A live Invitation of a Trip as its Admins see it, online on the People page and never in the
 * pull: the Participant without an Account it is for, and the email that joins, if it names one.
 */
export const tripInvitationSchema = z.object({
  id: z.uuid(),
  participantId: participantIdSchema,
  email: z.string().nullable(),
});

export type TripInvitation = z.infer<typeof tripInvitationSchema>;

/** A Trip's live Invitations, for its Admins. */
export const tripInvitationsResponseSchema = z.object({
  invitations: z.array(tripInvitationSchema),
});

export type TripInvitationsResponse = z.infer<typeof tripInvitationsResponseSchema>;

/**
 * An Admin's new email for a live Invitation, which keeps its link; `null` leaves it a link that
 * only shows the Trip.
 */
export const invitationEmailRequestSchema = z.object({
  email: invitationEmailSchema.nullable(),
});

export type InvitationEmailRequest = z.infer<typeof invitationEmailRequestSchema>;

/** The Trip an Account is in once it joined through an Invitation, or was in already. */
export const joinResponseSchema = z.object({ tripId: tripIdSchema });

export type JoinResponse = z.infer<typeof joinResponseSchema>;
