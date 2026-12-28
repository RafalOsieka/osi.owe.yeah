<script setup lang="ts">
import { PARTICIPANT_LIMIT } from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';

// People (#315 B-04), from the Trip tab's People card: With an Account (the Owner, then Admins,
// then everyone else, with their badges and "you"), then Without an Account. For Admins online,
// each row without an Account shows its Invitation ("Invited · kasia@gmail.com", "Invited ·
// read-only link"), or a compact Invite before its chevron for someone who has none. Each row
// opens the person's page.
// Fixed at the bottom: Add Participant, which queues offline too (none once the Trip has as
// many as it can, saying why), and for Admins Invite to Trip, for someone new (online only:
// offline it is disabled, saying why). Seen read-only, nothing is at the bottom.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] }, readOnly: true });

const { trip, you, addParticipant, readOnly } = useOpenTrip();
const { admin, online, invitations, invitationOf } = useTripInvitations();
const { t } = useI18n();

const parent = computed(() => `/trips/${trip.value.id}/settings`);
const people = computed(() => peopleOf(trip.value));
const full = computed(() => trip.value.participants.length >= PARTICIPANT_LIMIT);

/** The line under a Participant without an Account, for Admins: their Invitation. */
function invitationLine(participantId: string): string | null {
  const invitation = invitationOf(participantId);
  if (!invitation) {
    return null;
  }
  return invitation.email
    ? t('people.invitedWithEmail', { email: invitation.email })
    : t('people.invitedReadOnly');
}

const adding = ref(false);
useCloseOnBack(adding);

async function add(name: string): Promise<void> {
  await addParticipant({ id: uuidv7(), name });
  adding.value = false;
}

const chevron = 'me-4 size-5 shrink-0 text-dimmed';

useHead({ title: () => t('people.title') });
</script>

<template>
  <NuxtLayout name="form" :title="$t('people.title')" :parent="parent">
    <section aria-labelledby="with-account-heading">
      <h2 id="with-account-heading" class="section-heading">{{ $t('people.withAccount') }}</h2>
      <ul class="card divide-y divide-default overflow-hidden">
        <li v-for="{ participant, role } in people.withAccount" :key="participant.id" class="flex">
          <NuxtLink
            :to="`/trips/${trip.id}/people/${participant.id}`"
            class="card-row min-w-0 flex-1"
          >
            <ParticipantAvatar :participant="participant" size="md" />
            <span class="min-w-0 flex-1 wrap-anywhere text-highlighted">
              {{ participant.name }}
              <YouBadge v-if="participant.id === you?.id" />
              <RoleBadge :role="role" />
            </span>
            <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-dimmed" />
          </NuxtLink>
        </li>
      </ul>
    </section>

    <section
      v-if="people.withoutAccount.length > 0"
      aria-labelledby="without-account-heading"
      class="mt-7"
    >
      <h2 id="without-account-heading" class="section-heading">
        {{ $t('people.withoutAccount') }}
      </h2>
      <ul class="card divide-y divide-default overflow-hidden">
        <li
          v-for="participant in people.withoutAccount"
          :key="participant.id"
          class="flex items-center"
        >
          <NuxtLink
            :to="`/trips/${trip.id}/people/${participant.id}`"
            class="card-row min-w-0 flex-1"
          >
            <ParticipantAvatar :participant="participant" size="md" />
            <span class="min-w-0 flex-1">
              <span class="block wrap-anywhere text-highlighted">{{ participant.name }}</span>
              <span v-if="invitationLine(participant.id)" class="block truncate text-sm text-muted">
                {{ invitationLine(participant.id) }}
              </span>
            </span>
          </NuxtLink>
          <!-- Only once the Invitations are known: before that, no one has "none". -->
          <UButton
            v-if="invitations && !invitationOf(participant.id)"
            :to="`/trips/${trip.id}/invite?for=${participant.id}`"
            color="neutral"
            variant="soft"
            size="sm"
            :label="$t('invite.action')"
            :aria-label="$t('invite.titleFor', { name: participant.name })"
            class="-ms-1 me-2 shrink-0"
          />
          <UIcon name="i-lucide-chevron-right" :class="chevron" />
        </li>
      </ul>
      <p class="mt-2 px-4 text-sm text-muted">
        {{
          admin && !online
            ? $t('people.invitation.offline')
            : admin
              ? $t('people.withoutAccountHelpAdmin')
              : $t('people.withoutAccountHelp')
        }}
      </p>
    </section>

    <template v-if="!readOnly" #action>
      <!-- Labels first: no icons beside two actions, and where both labels don't fit on one line
           (Polish), they stack full width. -->
      <div class="flex flex-wrap gap-2">
        <UButton
          :variant="admin ? 'soft' : 'solid'"
          size="xl"
          :label="$t('participants.addParticipant')"
          :disabled="full"
          :aria-describedby="full ? 'people-full' : undefined"
          class="flex-auto justify-center whitespace-nowrap"
          @click="adding = true"
        />
        <UButton
          v-if="admin"
          size="xl"
          :label="$t('invite.toTrip')"
          :to="online && !full ? `/trips/${trip.id}/invite` : undefined"
          :disabled="!online || full"
          :aria-describedby="!online ? 'people-offline' : undefined"
          class="flex-auto justify-center whitespace-nowrap"
        />
      </div>
      <p v-if="full" id="people-full" class="mt-2 text-center text-sm text-muted">
        {{ $t('participants.limitReached') }}
      </p>
      <p
        v-else-if="admin && !online"
        id="people-offline"
        class="mt-2 text-center text-sm text-muted"
      >
        {{ $t('invite.offline') }}
      </p>
    </template>

    <UDrawer
      v-model:open="adding"
      :title="$t('participants.addParticipant')"
      :description="$t('participants.addHelp')"
    >
      <template #body>
        <ParticipantNameForm id="add-participant" :label="$t('participants.name')" @submit="add" />
      </template>
      <template #footer>
        <UButton
          type="submit"
          form="add-participant"
          block
          size="xl"
          icon="i-lucide-user-plus"
          :label="$t('participants.add')"
        />
        <UButton
          variant="ghost"
          color="neutral"
          block
          :label="$t('form.cancel')"
          @click="adding = false"
        />
      </template>
    </UDrawer>
  </NuxtLayout>
</template>
