/**
 * What an Admin of the open Trip does with its Admins (#326), online only and never queued.
 * Throws when the server refuses, and resyncs the Trip either way, so it shows the roles as the
 * server has them now.
 */
export function useTripAdmins() {
  const { trip, resync } = useOpenTrip();

  return {
    /**
     * Makes the Account that is the Participant `participantId` an Admin, or takes Admin away
     * from it (`admin: false`), stepping down when it is you.
     */
    async setAdmin(participantId: string, admin: boolean): Promise<void> {
      try {
        await syncApi(`/api/trips/${trip.value.id}/admins/${participantId}`, {
          method: admin ? 'PUT' : 'DELETE',
        });
      } finally {
        await resync();
      }
    },
  };
}
