<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { Person, PersonAction } from '~/composables/usePeoplePrototype';

// PROTOTYPE, throw away. Variant C, "Row menus": the list everyone sees is today's, plus
// badges. Admins manage each person from a ⋯ menu on their row, and someone without an Account
// or an Invitation has Invite right on the row. Adding and inviting are one flow: "Add someone"
// names them and, for Admins, can invite them in the same step.
const { sorted, isAdmin, accounts, online, actionsFor, statusOf, invite, showLink } =
  usePersonActions();
const toast = useToast();

const renaming = ref<Person | null>(null);
const renameOpen = ref(false);
const emailFor = ref<Person | null>(null);
const emailOnly = ref(false);
const emailOpen = ref(false);
const handingOver = ref(false);

function act(person: Person, action: PersonAction): void {
  if (action.id === 'handOver') {
    handingOver.value = true;
    return;
  }
  if (action.form) {
    emailFor.value = person;
    emailOnly.value = action.form === 'email';
    emailOpen.value = true;
    return;
  }
  action.run?.();
}

function menu(person: Person): DropdownMenuItem[][] {
  const actions = actionsFor(person).filter(({ id }) => id !== 'invite');
  const item = (action: PersonAction): DropdownMenuItem => ({
    label: action.online && !online.value ? `${action.label} (needs a connection)` : action.label,
    icon: action.icon,
    color: action.danger ? 'error' : undefined,
    disabled: action.online && !online.value,
    onSelect: () => act(person, action),
  });
  return [
    [{ label: 'Correct name', icon: 'i-lucide-pencil', onSelect: () => rename(person) }],
    actions.filter(({ danger }) => !danger).map(item),
    actions.filter(({ danger }) => danger).map(item),
  ].filter((group) => group.length > 0);
}

function rename(person: Person): void {
  renaming.value = person;
  renameOpen.value = true;
}

// "Add someone": a name, and for Admins online, whether to invite them now.
const adding = ref(false);
const newName = ref('');
const inviteNow = ref(true);
const newEmail = ref('');
function add(): void {
  const name = newName.value.trim();
  if (!name) return;
  adding.value = false;
  if (isAdmin.value && online.value && inviteNow.value) {
    const email = newEmail.value.trim().toLocaleLowerCase() || null;
    showLink(name, invite({ name }, email), email);
  } else {
    toast.add({ title: `${name} added (prototype: nothing saved)` });
  }
  newName.value = '';
  newEmail.value = '';
}

const others = computed(() => accounts.value.filter(({ you }) => !you));
</script>

<template>
  <section aria-labelledby="participants-heading">
    <h2 id="participants-heading" class="section-heading">Participants</h2>
    <div class="card overflow-hidden">
      <ul class="divide-y divide-default">
        <li v-for="person in sorted" :key="person.participant.id" class="flex items-center">
          <button
            type="button"
            class="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 ps-4 pe-2 text-start transition-colors hover:bg-elevated/60 active:bg-elevated"
            @click="rename(person)"
          >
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
          </button>
          <UButton
            v-if="isAdmin && online && !person.account && !person.invitation"
            variant="soft"
            size="md"
            icon="i-lucide-send"
            label="Invite"
            class="shrink-0"
            @click="act(person, { id: 'invite', label: 'Invite', icon: '', online: true, form: 'invite' })"
          />
          <UDropdownMenu
            v-if="isAdmin || person.you"
            :items="menu(person)"
            :content="{ align: 'end' }"
          >
            <UButton
              variant="ghost"
              color="neutral"
              icon="i-lucide-ellipsis-vertical"
              :aria-label="`Manage ${person.participant.name}`"
              class="me-1 size-11 justify-center"
            />
          </UDropdownMenu>
          <span v-else class="w-3" />
        </li>
      </ul>
      <button
        type="button"
        class="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 border-t border-default px-3 font-medium text-primary transition-colors hover:bg-elevated/60"
        @click="adding = true"
      >
        <UIcon name="i-lucide-user-plus" class="size-5" />
        Add someone
      </button>
    </div>
  </section>

  <UDrawer
    v-model:open="adding"
    title="Add someone"
    :description="
      isAdmin
        ? 'Name them as the Trip will call them. Invite them now, or add them for others to enter Expenses for.'
        : 'Someone others enter Expenses for. An Admin can invite them later.'
    "
    :ui="{ description: 'text-pretty', footer: 'pb-2' }"
  >
    <template #body>
      <form class="space-y-4" @submit.prevent="add">
        <UFormField label="Name in this Trip">
          <UInput v-model="newName" placeholder="e.g. Kasia" class="w-full" />
        </UFormField>
        <template v-if="isAdmin">
          <USwitch
            v-model="inviteNow"
            :disabled="!online"
            label="Invite them now"
            :description="online ? 'Gives you a link to send them.' : 'Invitations need a connection.'"
          />
          <UFormField
            v-if="inviteNow && online"
            label="Email (optional)"
            help="Signing in with this email joins the Trip. Without one, the link only shows it read-only."
          >
            <UInput v-model="newEmail" type="email" placeholder="kasia@gmail.com" class="w-full" />
          </UFormField>
        </template>
        <UButton
          type="submit"
          block
          size="xl"
          :disabled="!newName.trim()"
          :icon="isAdmin && online && inviteNow ? 'i-lucide-send' : 'i-lucide-user-plus'"
          :label="isAdmin && online && inviteNow ? 'Add and invite' : 'Add'"
        />
      </form>
    </template>
    <template #footer>
      <UButton variant="ghost" color="neutral" block label="Cancel" @click="adding = false" />
    </template>
  </UDrawer>

  <UDrawer
    v-model:open="emailOpen"
    :title="emailOnly ? `Email for ${emailFor?.participant.name}` : `Invite ${emailFor?.participant.name}`"
    :ui="{ footer: 'pb-2' }"
  >
    <template #body>
      <PrototypeInviteForm
        :key="`${emailFor?.participant.id}-${emailOnly}`"
        :fixed="emailFor"
        :email-only="emailOnly"
        @done="emailOpen = false"
      />
    </template>
    <template #footer>
      <UButton variant="ghost" color="neutral" block label="Cancel" @click="emailOpen = false" />
    </template>
  </UDrawer>

  <UDrawer v-model:open="renameOpen" :title="renaming?.participant.name" :ui="{ footer: 'pt-2' }">
    <template v-if="renaming" #body>
      <ParticipantNameForm
        :key="renaming.participant.id"
        :name="renaming.participant.name"
        label="Name in this Trip"
        submit-label="Save"
        icon="i-lucide-check"
        @submit="renameOpen = false; toast.add({ title: 'Name saved (prototype)' })"
      />
    </template>
    <template #footer>
      <UButton variant="soft" color="neutral" block size="xl" label="Done" @click="renameOpen = false" />
    </template>
  </UDrawer>

  <UDrawer
    v-model:open="handingOver"
    title="Hand over ownership"
    description="Pick who becomes the Owner. It takes effect at once, with no accept step. You stay an Admin."
    :ui="{ description: 'text-pretty', footer: 'pb-2' }"
  >
    <template #body>
      <p v-if="others.length === 0" class="text-muted">No one else has an Account yet.</p>
      <ul v-else class="divide-y divide-default overflow-hidden rounded-xl ring-1 ring-default">
        <li v-for="other in others" :key="other.participant.id">
          <button
            type="button"
            class="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-start hover:bg-elevated/60"
            @click="handingOver = false; actionsFor(other).find(({ id }) => id === 'handOverTo')?.run?.()"
          >
            <ParticipantAvatar :participant="other.participant" size="sm" />
            <span class="flex-1 text-highlighted">{{ other.participant.name }}</span>
            <PrototypeRoleBadge :role="other.role" />
          </button>
        </li>
      </ul>
    </template>
    <template #footer>
      <UButton variant="ghost" color="neutral" block label="Cancel" @click="handingOver = false" />
    </template>
  </UDrawer>
</template>
