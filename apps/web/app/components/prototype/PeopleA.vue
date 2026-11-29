<script setup lang="ts">
import type { Person, PersonAction } from '~/composables/usePeoplePrototype';

// PROTOTYPE, throw away. Variant A, "Sheets on the Trip tab": today's Participants card, now
// with Owner and Admin badges and a line for who has no Account (and, for Admins, their
// Invitation). Tapping anyone opens their sheet: the name to correct, then every action the
// viewer has on them, as rows. Invite sits next to Add Participant for Admins only.
const { sorted, isAdmin, accounts, online, actionsFor, statusOf } = usePersonActions();

const picked = ref<Person | null>(null);
const pickedOpen = ref(false);
// Kept fresh: actions change the person while their sheet is open.
const current = computed(
  () => sorted.value.find(({ participant }) => participant.id === picked.value?.participant.id) ?? null,
);
function pick(person: Person): void {
  picked.value = person;
  pickedOpen.value = true;
}

const inviting = ref(false);
const inviteFor = ref<Person | null>(null);
const emailOnly = ref(false);
const handingOver = ref(false);
const adding = ref(false);

function act(action: PersonAction): void {
  if (!current.value) return;
  if (action.id === 'handOver') {
    pickedOpen.value = false;
    handingOver.value = true;
    return;
  }
  if (action.form) {
    inviteFor.value = current.value;
    emailOnly.value = action.form === 'email';
    pickedOpen.value = false;
    inviting.value = true;
    return;
  }
  pickedOpen.value = false;
  action.run?.();
}

function openInvite(): void {
  inviteFor.value = null;
  emailOnly.value = false;
  inviting.value = true;
}

const toast = useToast();
const handOverTo = ref<string | null>(null);
const others = computed(() => accounts.value.filter(({ you }) => !you));

const row =
  'flex w-full min-h-14 cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-elevated/60 active:bg-elevated disabled:cursor-not-allowed disabled:opacity-60';
const action =
  'flex min-h-12 cursor-pointer items-center justify-center gap-2 px-3 font-medium text-primary transition-colors hover:bg-elevated/60 active:bg-elevated disabled:cursor-not-allowed disabled:text-dimmed';
</script>

<template>
  <section aria-labelledby="participants-heading">
    <h2 id="participants-heading" class="section-heading">Participants</h2>
    <div class="card overflow-hidden">
      <ul class="divide-y divide-default">
        <li v-for="person in sorted" :key="person.participant.id">
          <button type="button" :class="row" @click="pick(person)">
            <ParticipantAvatar :participant="person.participant" size="md" />
            <span class="min-w-0 flex-1">
              <span class="block wrap-anywhere text-highlighted">
                {{ person.participant.name }}
                <YouBadge v-if="person.you" />
                <PrototypeRoleBadge :role="person.role" />
              </span>
              <span v-if="statusOf(person)" class="block truncate text-sm text-muted">
                {{ statusOf(person) }}
              </span>
            </span>
            <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-dimmed" />
          </button>
        </li>
      </ul>
      <div
        class="grid divide-x divide-default border-t border-default"
        :class="isAdmin ? 'grid-cols-2' : 'grid-cols-1'"
      >
        <button type="button" :class="action" @click="adding = true">
          <UIcon name="i-lucide-user-plus" class="size-5 shrink-0" />
          Add Participant
        </button>
        <button v-if="isAdmin" type="button" :class="action" :disabled="!online" @click="openInvite">
          <UIcon name="i-lucide-send" class="size-5 shrink-0" />
          Invite
        </button>
      </div>
    </div>
    <p v-if="isAdmin && !online" class="mt-2 px-4 text-sm text-muted">
      Invitations need a connection.
    </p>
  </section>

  <UDrawer v-model:open="pickedOpen" :ui="{ description: 'mt-2', footer: 'pt-2' }">
    <template #title>
      <span v-if="current" class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ParticipantAvatar :participant="current.participant" size="lg" />
        <span class="min-w-0 wrap-anywhere">{{ current.participant.name }}</span>
        <YouBadge v-if="current.you" class="ms-0" />
        <PrototypeRoleBadge :role="current.role" class="ms-0" />
      </span>
    </template>
    <template #description>
      <span v-if="current" class="block text-pretty">
        {{
          current.account
            ? current.you
              ? 'This is you, signed in with your Account.'
              : `${current.participant.name} is in the Trip with an Account.`
            : (statusOf(current) ?? '')
        }}
      </span>
    </template>
    <template v-if="current" #body>
      <ParticipantNameForm
        :key="current.participant.id"
        :name="current.participant.name"
        label="Name in this Trip"
        submit-label="Save"
        icon="i-lucide-check"
        @submit="toast.add({ title: 'Name saved (prototype)' })"
      />
      <ul
        v-if="actionsFor(current).length > 0"
        class="mt-5 divide-y divide-default overflow-hidden rounded-xl ring-1 ring-default"
      >
        <li v-for="item in actionsFor(current)" :key="item.id">
          <button
            type="button"
            :class="row"
            :disabled="item.online && !online"
            @click="act(item)"
          >
            <UIcon :name="item.icon" class="size-5 shrink-0" :class="item.danger ? 'text-error' : 'text-muted'" />
            <span class="min-w-0 flex-1" :class="item.danger ? 'text-error' : 'text-highlighted'">
              {{ item.label }}
            </span>
            <span v-if="item.online && !online" class="text-sm text-muted">Needs a connection</span>
          </button>
        </li>
      </ul>
    </template>
    <template #footer>
      <UButton variant="soft" color="neutral" block size="xl" label="Done" @click="pickedOpen = false" />
    </template>
  </UDrawer>

  <UDrawer
    v-model:open="inviting"
    :title="emailOnly ? `Email for ${inviteFor?.participant.name}` : inviteFor ? `Invite ${inviteFor.participant.name}` : 'Invite'"
    :ui="{ footer: 'pb-2' }"
  >
    <template #body>
      <PrototypeInviteForm
        :key="`${inviteFor?.participant.id}-${emailOnly}`"
        :fixed="inviteFor"
        :email-only="emailOnly"
        @done="inviting = false"
      />
    </template>
    <template #footer>
      <UButton variant="ghost" color="neutral" block label="Cancel" @click="inviting = false" />
    </template>
  </UDrawer>

  <UDrawer
    v-model:open="handingOver"
    title="Hand over ownership"
    description="Pick who becomes the Owner. It takes effect at once, with no accept step. You stay an Admin."
    :ui="{ description: 'text-pretty', footer: 'pb-2' }"
  >
    <template #body>
      <p v-if="others.length === 0" class="text-muted">
        No one else in the Trip has an Account yet. Invite someone first.
      </p>
      <div v-else class="flex flex-wrap gap-2">
        <label
          v-for="person in others"
          :key="person.participant.id"
          class="flex min-h-11 cursor-pointer items-center gap-2 rounded-full py-1 ps-1 pe-3.5 ring-1 ring-accented has-checked:bg-primary/10 has-checked:ring-primary"
        >
          <input v-model="handOverTo" type="radio" :value="person.participant.id" class="sr-only" />
          <ParticipantAvatar :participant="person.participant" size="sm" />
          {{ person.participant.name }}
        </label>
      </div>
    </template>
    <template #footer>
      <UButton
        block
        size="xl"
        :disabled="!handOverTo"
        label="Hand over ownership"
        @click="
          () => {
            const target = others.find(({ participant }) => participant.id === handOverTo);
            handingOver = false;
            if (target) actionsFor(target).find(({ id }) => id === 'handOverTo')?.run?.();
          }
        "
      />
      <UButton variant="ghost" color="neutral" block label="Cancel" @click="handingOver = false" />
    </template>
  </UDrawer>

  <UDrawer v-model:open="adding" title="Add Participant" description="Someone others enter Expenses for. An Admin can invite them later." :ui="{ footer: 'pb-2' }">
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

</template>
