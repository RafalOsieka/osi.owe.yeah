<script setup lang="ts">
// PROTOTYPE (Accounts map): read-only through an Invitation hides every edit control.
const { isReadOnly } = useAccountPrototype();
import type { PersonAction } from '~/composables/usePeoplePrototype';

// PROTOTYPE, throw away. Variant B's page for one person: who they are, their name, their
// Invitation (Admins, for someone without an Account), their place in the Trip, and, last and
// apart, removing them. Your own page holds stepping down, handing over and leaving.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });
const { trip } = useOpenTrip();
const { people, accounts, online, isAdmin, isOwner, actionsFor, statusOf } = usePersonActions();
const route = useRoute();
const router = useRouter();
const toast = useToast();
const base = computed(() => `/trips/${trip.value.id}/prototype-people`);
const person = computed(
  () => people.value.find(({ participant }) => participant.id === route.params.participantId) ?? null,
);
const actions = computed(() => (person.value ? actionsFor(person.value) : []));
const invitationIds = ['invite', 'replace', 'email', 'revoke'];
const invitationActions = computed(() => actions.value.filter(({ id }) => invitationIds.includes(id)));
const roleActions = computed(() =>
  actions.value.filter(({ id }) => ['makeAdmin', 'removeAdmin', 'stepDown', 'handOverTo'].includes(id)),
);
const dangerActions = computed(() => actions.value.filter(({ danger }) => danger));
const others = computed(() => accounts.value.filter(({ you }) => !you));

function act(action: PersonAction): void {
  if (!person.value) return;
  if (action.form) {
    router.push({
      path: `${base.value}/invite`,
      query: { for: person.value.participant.id, ...(action.form === 'email' && { email: '1' }) },
    });
    return;
  }
  action.run?.();
}

const roleText = computed(() => {
  const who = person.value;
  if (!who?.account) return null;
  if (who.role === 'owner')
    return who.you
      ? "You're the Owner: no one can remove you or take Admin away. You can hand the Trip over."
      : `${who.participant.name} is the Owner: no one can remove them or take Admin away.`;
  if (who.role === 'admin')
    return `${who.you ? "You're" : `${who.participant.name} is`} an Admin: invites people, removes them, makes Admins, and changes the Trip name and Trip currency.`;
  return `${who.you ? "You're" : `${who.participant.name} is`} in the Trip with an Account, and edits every Expense.`;
});
const row =
  'flex w-full min-h-14 cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-elevated/60 active:bg-elevated disabled:cursor-not-allowed disabled:opacity-60';
</script>

<template>
  <NuxtLayout
    name="form"
    :title="person?.participant.name ?? 'Participant'"
    :parent="`${base}`"
    title-hidden
  >
    <template v-if="person">
      <div class="flex flex-col items-center pt-2 pb-5 text-center">
        <ParticipantAvatar :participant="person.participant" size="3xl" />
        <p class="mt-3 text-2xl font-semibold tracking-tight wrap-anywhere text-highlighted">
          {{ person.participant.name }}
        </p>
        <p class="mt-1.5 flex items-center gap-1.5">
          <YouBadge v-if="person.you" class="ms-0" />
          <PrototypeRoleBadge :role="person.role" class="ms-0" />
          <span v-if="!person.account" class="text-sm text-muted">No Account</span>
        </p>
      </div>

      <div v-if="!isReadOnly" class="card p-4">
        <ParticipantNameForm
          :key="person.participant.id"
          :name="person.participant.name"
          label="Name in this Trip"
          submit-label="Save"
          icon="i-lucide-check"
          @submit="toast.add({ title: 'Name saved (prototype)' })"
        />
      </div>

      <section v-if="isAdmin && !person.account" class="mt-7">
        <h2 class="section-heading">Invitation</h2>
        <div class="card overflow-hidden">
          <p v-if="!online" class="px-4 py-3.5 text-sm text-muted">
            Invitation details need a connection.
          </p>
          <template v-else>
            <p class="px-4 py-3.5 text-sm text-pretty">
              <template v-if="!person.invitation">
                No Invitation yet. One lets {{ person.participant.name }} join with the Expenses entered for them.
              </template>
              <template v-else-if="person.invitation.email">
                Signing in as <span class="font-medium text-highlighted">{{ person.invitation.email }}</span>
                joins as {{ person.participant.name }}. Anyone else with the link sees the Trip read-only.
              </template>
              <template v-else>
                No email: the link only shows the Trip read-only, as {{ person.participant.name }}. Add an
                email to let them join.
              </template>
            </p>
            <ul class="divide-y divide-default border-t border-default">
              <li v-for="item in invitationActions" :key="item.id">
                <button type="button" :class="row" @click="act(item)">
                  <UIcon :name="item.icon" class="size-5 shrink-0" :class="item.danger ? 'text-error' : 'text-primary'" />
                  <span class="flex-1" :class="item.danger ? 'text-error' : 'text-highlighted'">{{ item.label }}</span>
                </button>
              </li>
            </ul>
          </template>
        </div>
      </section>

      <section v-if="person.account" class="mt-7">
        <h2 class="section-heading">In the Trip</h2>
        <div class="card overflow-hidden">
          <p class="px-4 py-3.5 text-sm text-pretty">{{ roleText }}</p>
          <ul v-if="roleActions.length > 0" class="divide-y divide-default border-t border-default">
            <li v-for="item in roleActions" :key="item.id">
              <button type="button" :class="row" :disabled="!online" @click="act(item)">
                <UIcon :name="item.icon" class="size-5 shrink-0 text-primary" />
                <span class="flex-1 text-highlighted">{{ item.label }}</span>
                <span v-if="!online" class="text-sm text-muted">Needs a connection</span>
              </button>
            </li>
          </ul>
        </div>
      </section>

      <section v-if="person.you && isOwner" class="mt-7">
        <h2 class="section-heading">Hand over ownership</h2>
        <div class="card overflow-hidden">
          <p class="px-4 py-3.5 text-sm text-pretty">
            The new Owner takes over at once, with no accept step. You stay an Admin.
          </p>
          <ul v-if="others.length > 0" class="divide-y divide-default border-t border-default">
            <li v-for="other in others" :key="other.participant.id">
              <button
                type="button"
                :class="row"
                :disabled="!online"
                @click="actionsFor(other).find(({ id }) => id === 'handOverTo')?.run?.()"
              >
                <ParticipantAvatar :participant="other.participant" size="sm" />
                <span class="flex-1 text-highlighted">{{ other.participant.name }}</span>
                <PrototypeRoleBadge :role="other.role" />
              </button>
            </li>
          </ul>
          <p v-else class="border-t border-default px-4 py-3.5 text-sm text-muted">
            No one else has an Account yet.
          </p>
        </div>
      </section>

      <div v-if="dangerActions.length > 0 && !isReadOnly" class="card mt-7 divide-y divide-default overflow-hidden">
        <button
          v-for="item in dangerActions"
          :key="item.id"
          type="button"
          :class="row"
          :disabled="item.online && !online"
          @click="act(item)"
        >
          <span class="flex-1 text-highlighted">{{ item.label }}</span>
          <span v-if="item.online && !online" class="text-sm text-muted">Needs a connection</span>
          <UIcon v-else name="i-lucide-chevron-right" class="size-5 shrink-0 text-dimmed" />
        </button>
      </div>
      <p v-if="!person.account && statusOf(person) && !isAdmin && !isReadOnly" class="mt-3 px-4 text-sm text-muted">
        An Admin can invite {{ person.participant.name }} to join with an Account.
      </p>
    </template>
    <PrototypeSheets />
  </NuxtLayout>
</template>
