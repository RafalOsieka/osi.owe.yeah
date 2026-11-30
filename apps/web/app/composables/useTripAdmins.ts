/**
 * What an Admin of the open Trip does with its Admins (#326), online only and never queued:
 * makes an Account an Admin, takes Admin away from one, or steps down by taking their own. Each
 * throws when the server refuses it, and resyncs the Trip either way, so it shows the roles as
 * the server has them now.
 */
export function useTripAdmins() {
  const { trip, resync } = useOpenTrip();

  async function changing(participantId: string, method: 'PUT' | 'DELETE'): Promise<void> {
    try {
      await syncApi(`/api/trips/${trip.value.id}/admins/${participantId}`, { method });
    } finally {
      await resync();
    }
  }

  return {
    /** Makes the Account that is the Participant `participantId` an Admin. */
    makeAdmin: (participantId: string) => changing(participantId, 'PUT'),
    /** Takes Admin away from the Account that is the Participant `participantId`, or from you. */
    takeAdmin: (participantId: string) => changing(participantId, 'DELETE'),
  };
}
