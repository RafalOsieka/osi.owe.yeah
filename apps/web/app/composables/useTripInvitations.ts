import {
  newInvitationSchema,
  tripInvitationSchema,
  tripInvitationsResponseSchema,
} from '@osi/owe-yeah-domain';
import type { InvitationEmailRequest, NewInvitation, TripInvitation } from '@osi/owe-yeah-domain';

/**
 * The open Trip's live Invitations, with their emails, for its Admins online, and what an Admin
 * does with one (#337). Asked of the server by every screen that shows them, never kept on the
 * device or in the pull: the screens of a Trip share the last answer, so moving between them
 * doesn't blank it. `invitations` is `null` while they aren't known: for anyone who isn't an
 * Admin, offline, before the first answer, and after a failed one (`failed`). Each change
 * throws when the server refuses it, and asks for the Invitations again either way.
 */
export function useTripInvitations() {
  const { trip, you } = useOpenTrip();
  const online = useOnline();
  const admin = computed(() => isAdmin(trip.value.accounts, you.value?.id));
  const tripId = trip.value.id;
  const known = useState<Array<TripInvitation> | null>(`invitations:${tripId}`, () => null);
  const failed = ref(false);

  async function refresh(): Promise<void> {
    try {
      known.value = tripInvitationsResponseSchema.parse(
        await syncApi(`/api/trips/${tripId}/invitations`),
      ).invitations;
      failed.value = false;
    } catch {
      // What was known may be stale now, e.g. a replaced link: none is shown rather than that.
      known.value = null;
      failed.value = true;
    }
  }

  watch(
    [admin, online],
    ([isAdminNow, isOnline]) => {
      if (isAdminNow && isOnline) {
        void refresh();
      }
    },
    { immediate: true },
  );

  const invitations = computed(() => (admin.value && online.value ? known.value : null));

  /** Runs `change` on the server, then asks for the Invitations as they are now. */
  async function changing<T>(change: () => Promise<T>): Promise<T> {
    try {
      return await change();
    } finally {
      await refresh();
    }
  }

  return {
    /** Whether you are the Trip's Owner or one of its Admins. */
    admin,
    online,
    invitations,
    failed,
    refresh,

    /** The live Invitation of the Participant `participantId`, while the Invitations are known. */
    invitationOf(participantId: string): TripInvitation | null {
      return (
        invitations.value?.find((invitation) => invitation.participantId === participantId) ?? null
      );
    },

    /** Replaces the link of `invitation`: the new one's id and token, to show once. */
    replace(invitation: TripInvitation): Promise<NewInvitation> {
      return changing(async () =>
        newInvitationSchema.parse(
          await syncApi(`/api/trips/${tripId}/invitations/${invitation.id}/replace`, {
            method: 'POST',
          }),
        ),
      );
    },

    /** Sets the email of `invitation`, keeping its link. */
    changeEmail(invitation: TripInvitation, body: InvitationEmailRequest): Promise<TripInvitation> {
      return changing(async () =>
        tripInvitationSchema.parse(
          await syncApi(`/api/trips/${tripId}/invitations/${invitation.id}`, {
            method: 'PATCH',
            body,
          }),
        ),
      );
    },

    /** Revokes `invitation`: its link stops working. */
    revoke(invitation: TripInvitation): Promise<void> {
      return changing(async () => {
        await syncApi(`/api/trips/${tripId}/invitations/${invitation.id}`, { method: 'DELETE' });
      });
    },
  };
}
