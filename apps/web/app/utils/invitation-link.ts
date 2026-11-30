import type { NewInvitation } from '@osi/owe-yeah-domain';

/**
 * The link of an Invitation just made or replaced, `/invitations/:id#<token>` on this app's
 * origin: the token rides in the fragment, which reaches no server log or `Referer`.
 */
export function invitationLink({ id, token }: NewInvitation): string {
  return new URL(`/invitations/${id}#${token}`, location.origin).href;
}
