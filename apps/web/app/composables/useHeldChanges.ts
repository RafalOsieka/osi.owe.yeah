import type { LocalExpense, LocalTrip } from '~/sync/local-trip';

/** An Expense of `trip` whose change is held, a Conflict or rejected: it never sends by itself. */
export type HeldChange = {
  trip: LocalTrip;
  expense: LocalExpense;
  status: 'conflict' | 'rejected';
};

/**
 * The flow Leave Trip and Sign out share (#317), in the sheet `open`: asked first (`confirm`),
 * then the device sends the changes of `trips` (`sending`), then, should held ones be left,
 * lists them (`held`) with Resolve or Discard. `letGo` is the device's step, with what follows
 * it: `held` while held changes wait, unless told to discard them. Should it fail, the sheet
 * asks again, with the toast `failed` (an i18n key).
 */
export function useHeldChanges({
  open,
  trips,
  letGo,
  failed,
}: {
  open: Ref<boolean>;
  trips: () => ReadonlyArray<LocalTrip>;
  letGo: (discardHeld: boolean) => Promise<'held' | 'done'>;
  failed: string;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const phase = ref<'confirm' | 'sending' | 'held'>('confirm');
  watch(open, (opened) => opened && (phase.value = 'confirm'));

  const held = computed(() =>
    trips().flatMap((trip) =>
      [...trip.expenses, ...trip.deletedExpenses].flatMap((expense): Array<HeldChange> => {
        const status = expense.unsynced?.status;
        return status === 'conflict' || status === 'rejected' ? [{ trip, expense, status }] : [];
      }),
    ),
  );

  async function confirm(discardHeld = false): Promise<void> {
    if (phase.value === 'sending') {
      return;
    }
    phase.value = 'sending';
    try {
      if ((await letGo(discardHeld)) === 'held') {
        phase.value = 'held';
      }
    } catch {
      phase.value = 'confirm';
      toast.add({ title: t(failed), color: 'error' });
    }
  }

  /** Resolve: the first held Expense, in its Trip, where its Conflict or rejection is dealt with. */
  function resolve(): void {
    const [first] = held.value;
    open.value = false;
    if (!first) {
      return;
    }
    const base = `/trips/${first.trip.id}`;
    const live = first.trip.expenses.some(({ id }) => id === first.expense.id);
    void navigateTo(live ? `${base}/expenses/${first.expense.id}` : `${base}/deleted`);
  }

  return { phase, held, confirm, resolve };
}
