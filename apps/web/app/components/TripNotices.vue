<script setup lang="ts">
import { referencedParticipantIds } from '@osi/owe-yeah-domain';
import type { Participant } from '@osi/owe-yeah-domain';
import type { LocalExpense } from '~/sync/local-trip';

// What sync has to tell about this device's changes, on top of every Trip tab until
// dismissed: a removed Participant one of its Expenses brought back, a removal the server
// refused because an Expense includes them now or they have an Account by now, a removal or
// change of the Trip name or Trip currency it refused because you're no longer an Admin, or a
// new Trip currency it refused because someone recorded a Repayment meanwhile, a change of the
// Trip details or of a Participant the server couldn't read, which is lost, or a Participant
// it didn't add because the Trip has as many as it can have. Each says what happened and, when
// one Expense explains it, offers "Show Expense" (`NoticeItem`). What happened leads in the
// title style, and a quoted title stays on one line where it fits.
const { trip, everyone, notices, dismissNotice } = useOpenTrip();
const { t } = useI18n();
const leadMessage = useLeadMessage();

// The Trip's Expenses that include `participant`, optionally only those titled `title`.
const including = (participant: Participant, title?: string) =>
  trip.value.expenses.filter(
    (expense) =>
      referencedParticipantIds(expense).has(participant.id) &&
      (title === undefined || expense.title === title),
  );

// A notice as shown: its message key and what the message names.
type ShownNotice = {
  id: string;
  keypath: string;
  name: string | null;
  currency: string | null;
  title: string | null;
  expense: LocalExpense | null;
};

// Each notice as shown; a refused removal names the Expense when only one includes them, a
// refused Trip currency names the currency, and a change the server couldn't read names the
// Participant it was about, if it has a name.
const shown = computed(() =>
  notices.value.flatMap((notice): Array<ShownNotice> => {
    if (notice.kind === 'changeRefused') {
      const { id, about } = notice;
      const plain = { id, currency: null, title: null, expense: null };
      if (about.kind === 'trip') {
        return [{ ...plain, keypath: 'notices.tripChangeRefused', name: null }];
      }
      // As the Trip names them now: a name the server couldn't read may be blank, e.g. of a
      // Participant added on this device only.
      const { participant } = about;
      const known = everyone.value.find(({ id }) => id === participant.id)?.name;
      const name = known ?? participant.name.trim();
      const keypath = name
        ? 'notices.participantChangeRefused'
        : 'notices.unnamedParticipantChangeRefused';
      return [{ ...plain, keypath, name }];
    }
    if (notice.kind === 'tripChangeNotAdmin') {
      const keypath = `notices.notAdmin.${notice.changed}`;
      return [{ id: notice.id, keypath, name: null, currency: null, title: null, expense: null }];
    }
    if (
      notice.kind === 'tooManyParticipants' ||
      notice.kind === 'participantHasAccount' ||
      notice.kind === 'removalNotAdmin' ||
      notice.kind === 'removedMeanwhile'
    ) {
      const { id, participant } = notice;
      const keypath = `notices.${notice.kind}`;
      return [{ id, keypath, name: participant.name, currency: null, title: null, expense: null }];
    }
    if (notice.kind === 'currencyChangeRefused') {
      const keypath = 'notices.currencyChangeRefused';
      const { id, currency } = notice;
      return [{ id, keypath, name: null, currency, title: null, expense: null }];
    }
    const restored = notice.kind === 'participantRestored';
    const expenses = restored
      ? including(notice.participant, notice.expenseTitle)
      : including(notice.participant);
    const only = expenses.length === 1 ? expenses[0] : undefined;
    const title = restored ? notice.expenseTitle : (only?.title ?? null);
    const keypath = restored
      ? 'notices.participantRestored'
      : only
        ? 'notices.removalRefusedBy'
        : 'notices.removalRefused';
    return [
      {
        id: notice.id,
        keypath,
        name: notice.participant.name,
        currency: null,
        title,
        expense: only ?? null,
      },
    ];
  }),
);

// A shown notice's message, its lead set apart.
const messageOf = ({ keypath, name, currency, title }: ShownNotice) =>
  leadMessage(keypath, {
    name: name ?? '',
    currency: currency ?? '',
    title: title === null ? '' : t('notices.quoted', { title }).replaceAll(' ', '\u00a0'),
  });
</script>

<template>
  <ul v-if="shown.length > 0" class="mb-4 space-y-2">
    <NoticeItem v-for="notice in shown" :key="notice.id" @dismiss="dismissNotice(notice.id)">
      <NoticeMessage :message="messageOf(notice)" />
      <UButton
        v-if="notice.expense"
        :to="`/trips/${trip.id}/expenses/${notice.expense.id}`"
        variant="link"
        trailing-icon="i-lucide-chevron-right"
        :label="$t('notices.showExpense')"
        class="-ms-3.5 -mb-2"
      />
    </NoticeItem>
  </ul>
</template>
