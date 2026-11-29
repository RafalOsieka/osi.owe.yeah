<script setup lang="ts">
// PROTOTYPE (Accounts map): read-only through an Invitation hides every edit control.
const { isReadOnly } = useAccountPrototype();
// PROTOTYPE, throw away. Variant B's People page: who has an Account (Owner, Admins, then
// everyone else) and who doesn't, each with their Invitation for Admins; a Participant without
// an Account and without an Invitation has Invite on their row. Invite and Add Participant
// stay fixed at the bottom.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });
const { trip } = useOpenTrip();
const { sorted, isAdmin, online, statusOf } = usePersonActions();
const toast = useToast();
const withAccount = computed(() => sorted.value.filter(({ account }) => account));
const without = computed(() => sorted.value.filter(({ account }) => !account));
const base = computed(() => `/trips/${trip.value.id}/prototype-people`);
const owner = computed(() => withAccount.value.find(({ role }) => role === 'owner'));
const adding = ref(false);
const row =
  'flex min-h-14 flex-1 items-center gap-3 py-3 ps-4 pe-2 text-start transition-colors hover:bg-elevated/60 active:bg-elevated';
</script>

<template>
  <NuxtLayout name="form" title="People" :parent="`/trips/${trip.id}/settings`">
    <section>
      <h2 class="section-heading">With an Account</h2>
      <ul class="card divide-y divide-default overflow-hidden">
        <li v-for="person in withAccount" :key="person.participant.id" class="flex">
          <NuxtLink :to="{ path: `${base}/${person.participant.id}`, query: {} }" :class="row">
            <ParticipantAvatar :participant="person.participant" size="md" />
            <span class="min-w-0 flex-1 wrap-anywhere text-highlighted">
              {{ person.participant.name }}
              <YouBadge v-if="person.you" />
              <PrototypeRoleBadge :role="person.role" />
            </span>
            <UIcon name="i-lucide-chevron-right" class="me-2 size-5 shrink-0 text-dimmed" />
          </NuxtLink>
        </li>
      </ul>
      <p v-if="!isAdmin && owner" class="mt-2 px-4 text-sm text-muted">
        Admins invite people and change the Trip name and Trip currency. Everyone edits every
        Expense.
      </p>
    </section>

    <section v-if="without.length > 0" class="mt-7">
      <h2 class="section-heading">Without an Account</h2>
      <ul class="card divide-y divide-default overflow-hidden">
        <li v-for="person in without" :key="person.participant.id" class="flex items-center">
          <NuxtLink :to="{ path: `${base}/${person.participant.id}`, query: {} }" :class="row">
            <ParticipantAvatar :participant="person.participant" size="md" />
            <span class="min-w-0 flex-1">
              <span class="block wrap-anywhere text-highlighted">{{ person.participant.name }}</span>
              <span
                v-if="isAdmin && statusOf(person) !== 'No Account'"
                class="block truncate text-sm text-muted"
              >
                {{ statusOf(person)?.replace('No Account · ', '') }}
              </span>
            </span>
          </NuxtLink>
          <UButton
            v-if="isAdmin && online && !person.invitation"
            :to="{ path: `${base}/invite`, query: { for: person.participant.id } }"
            variant="soft"
            size="md"
            icon="i-lucide-send"
            label="Invite"
            class="me-3"
          />
          <UIcon v-else name="i-lucide-chevron-right" class="me-4 size-5 shrink-0 text-dimmed" />
        </li>
      </ul>
      <p class="mt-2 px-4 text-sm text-muted">
        Others enter Expenses for them.
        <template v-if="isAdmin">An Invitation lets one of them join with their Expenses.</template>
      </p>
    </section>

    <UDrawer v-model:open="adding" title="Add Participant" :ui="{ footer: 'pb-2' }">
      <template #body>
        <ParticipantNameForm
          label="Name"
          submit-label="Add"
          @submit="adding = false; toast.add({ title: 'Added (prototype: nothing saved)' })"
        />
      </template>
      <template #footer>
        <UButton variant="ghost" color="neutral" block label="Cancel" @click="adding = false" />
      </template>
    </UDrawer>
    <PrototypeSheets />

    <template v-if="!isReadOnly" #action>
      <div class="flex gap-2">
        <UButton
          :variant="isAdmin ? 'soft' : 'solid'"
          size="xl"
          icon="i-lucide-user-plus"
          label="Add Participant"
          class="flex-1 justify-center"
          @click="adding = true"
        />
        <UButton
          v-if="isAdmin"
          size="xl"
          icon="i-lucide-send"
          label="Invite"
          :disabled="!online"
          :to="{ path: `${base}/invite`, query: {} }"
          class="flex-1 justify-center"
        />
      </div>
      <p v-if="isAdmin && !online" class="mt-2 text-center text-sm text-muted">
        Invitations need a connection.
      </p>
    </template>
  </NuxtLayout>
</template>
