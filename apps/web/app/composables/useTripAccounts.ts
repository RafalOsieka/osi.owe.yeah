/**
 * What an Admin, or the Owner, of the open Trip does with its Accounts (#326, #338), online only
 * and never queued. Throws when the server refuses, and resyncs the Trip either way, so it shows
 * the roles and Accounts as the server has them now. Leaving is the open Trip's own (`leave`),
 * as it sends the outbox first.
 */
export function useTripAccounts() {
  const { trip, resync } = useOpenTrip();

  /** Asks the server for a change of the Account that is the Participant `participantId`. */
  async function change(
    path: 'admins' | 'owner' | 'accounts',
    participantId: string,
    method: 'PUT' | 'DELETE',
  ): Promise<void> {
    try {
      await syncApi(`/api/trips/${trip.value.id}/${path}/${participantId}`, { method });
    } finally {
      await resync();
    }
  }

  return {
    /**
     * Makes the Account that is the Participant `participantId` an Admin, or takes Admin away
     * from it (`admin: false`), stepping down when it is you.
     */
    setAdmin: (participantId: string, admin: boolean) =>
      change('admins', participantId, admin ? 'PUT' : 'DELETE'),

    /** Hands the Trip over to the Account that is the Participant `participantId`, at once. */
    handOver: (participantId: string) => change('owner', participantId, 'PUT'),

    /**
     * Removes the Account that is the Participant `participantId` from the Trip; the
     * Participant stays, without an Account.
     */
    removeAccount: (participantId: string) => change('accounts', participantId, 'DELETE'),
  };
}
