<script setup lang="ts">
import {
  expensesReferencing,
  invitationEmailSchema,
  type Participant,
  type TripInvitation,
} from '@osi/owe-yeah-domain';
import type { FormError } from '@nuxt/ui';

// A person's page (#315 B-05), from a row of the People page: their avatar, name and badges;
// Name in this Trip, which anyone corrects (it queues offline too). For Admins and someone
// without an Account, the Invitation section says what their link does, with Replace link
// (a plain confirmation, then the new link shows once), Add or Change email (the link stays)
// and Revoke Invitation (the red confirm), or Invite when they have none. It is online only:
// offline it says the details need a connection instead. For someone with an Account, In the
// Trip (#315 B-06) says what their role means, with Make Admin or Remove Admin for Admins, and
// on your own page Step down as Admin (B-07), unless you're the Owner; the Owner also gets Make
// Kasia the Owner there, and on their own page a Hand over ownership list of the other Accounts.
// Each asks first with a plain confirmation, and offline is disabled, saying it needs a
// connection. Last, on its own, Remove from Trip for Admins: for someone without an Account it
// queues offline too and is refused while an Expense references them; for an Account other
// than the Owner's it is online only, with the red confirm, and leaves their Participant without
// an Account. Your own page ends with Leave Trip, online only, with the red confirm: it sends
// the Trip's changes first, lists the held ones with Resolve or Discard and leave, and the Trip
// then leaves the phone for My Trips; the Owner's says to hand over first. A Participant the
// Trip no longer has leaves for the People page. Seen read-only, the page only says who they
// are and their role.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] }, readOnly: true });

const { trip, you, unsynced, addParticipant, removeParticipant, leave, readOnly } = useOpenTrip();
const invitations = useTripInvitations();
const { admin, online, failed } = invitations;
const route = useRoute();
const { t } = useI18n();
const toast = useToast();
const back = useBack();

const parent = computed(() => `/trips/${trip.value.id}/people`);
const participantId = String(route.params.participantId);
const person = computed(() => trip.value.participants.find(({ id }) => id === participantId));
// Their Account in the Trip, if they have one, and its role there.
const account = computed(() =>
  trip.value.accounts.find((account) => account.participantId === participantId),
);
const hasAccount = computed(() => account.value !== undefined);
const invitation = computed(() => invitations.invitationOf(participantId));
const yours = computed(() => participantId === you.value?.id);

// What their role means, said to you or about them.
const roleText = computed(() => {
  const role = account.value?.role ?? 'none';
  const name = person.value?.name ?? '';
  return t(`people.role.${role}${yours.value ? 'You' : ''}`, { name });
});

// What can be done with someone's Admin, each with its icon and whether it leaves them one; its
// copy is under `people.role.<change>`.
const ROLE_CHANGES = {
  makeAdmin: { icon: 'i-lucide-shield-check', admin: true },
  removeAdmin: { icon: 'i-lucide-shield-off', admin: false },
  stepDown: { icon: 'i-lucide-shield-off', admin: false },
} as const;
type RoleChange = keyof typeof ROLE_CHANGES;

// What you can do with their Admin: an Admin makes someone else an Admin or takes it away,
// and steps down on their own page; no one changes the Owner's.
const offeredRoleChange = computed((): RoleChange | null => {
  const role = account.value?.role;
  if (!admin.value || !account.value || role === 'owner') return null;
  if (yours.value) return 'stepDown';
  return role === 'admin' ? 'removeAdmin' : 'makeAdmin';
});

const { setAdmin, handOver, removeAccount } = useTripAccounts();
const changingRole = ref(false);
useCloseOnBack(changingRole);
const roleChange = ref<RoleChange>('makeAdmin');

function askRoleChange(change: RoleChange): void {
  roleChange.value = change;
  changingRole.value = true;
}

// One online-only change of an Account at a time (its role, the Trip's Owner, removing it), by
// the server, saying when it is done; the Trip's next pull shows it.
const accountBusy = ref(false);
async function changeAccount(change: () => Promise<void>, done: string): Promise<void> {
  if (accountBusy.value) return;
  accountBusy.value = true;
  try {
    await change();
    toast.add({ title: done, icon: 'i-lucide-check' });
  } catch {
    toast.add({ title: t('people.role.failed'), color: 'error' });
  } finally {
    accountBusy.value = false;
  }
}

async function changeRole(): Promise<void> {
  changingRole.value = false;
  const change = roleChange.value;
  const name = person.value?.name ?? '';
  await changeAccount(
    () => setAdmin(participantId, ROLE_CHANGES[change].admin),
    t(`people.role.${change}.done`, { name }),
  );
}

// Whether you're the Trip's Owner, who hands it over, and the other Accounts it can go to.
const owner = computed(() => isOwner(trip.value.accounts, you.value?.id));
const otherAccounts = computed(() =>
  peopleOf(trip.value).withAccount.filter(({ participant }) => participant.id !== you.value?.id),
);

// Handing the Trip over, to whom the sheet asks about.
const handingOver = ref(false);
useCloseOnBack(handingOver);
const newOwner = shallowRef<Participant | null>(null);

function askHandOver(to: Participant): void {
  newOwner.value = to;
  handingOver.value = true;
}

async function confirmHandOver(): Promise<void> {
  handingOver.value = false;
  const to = newOwner.value;
  if (!to) return;
  await changeAccount(() => handOver(to.id), t('people.handOver.done', { name: to.name }));
}

// Removing their Account: their Participant stays, now without one.
const removingAccount = ref(false);
useCloseOnBack(removingAccount);

async function confirmRemoveAccount(): Promise<void> {
  removingAccount.value = false;
  const name = person.value?.name ?? '';
  await changeAccount(() => removeAccount(participantId), t('people.removeAccount.done', { name }));
}

// Leaving: asked first, then the Trip's changes are sent, then any held ones are listed.
const leaving = ref(false);
useCloseOnBack(leaving);
// The Owner can't leave: they hand the Trip over first, unless no one else has an Account.
const leaveBlocked = computed(() => {
  if (!owner.value) return null;
  return otherAccounts.value.length > 0 ? t('people.leave.owner') : t('people.leave.onlyAccount');
});
const {
  phase: leavePhase,
  held,
  confirm: confirmLeave,
  resolve: resolveHeld,
} = useHeldChanges({
  open: leaving,
  trips: () => [trip.value],
  failed: 'people.role.failed',
  async letGo(discardHeld) {
    const name = trip.value.name;
    if ((await leave({ discardHeld })) === 'held') return 'held';
    // The Trip leaves the phone, and the open Trip returns to My Trips.
    toast.add({ title: t('people.leave.done', { trip: name }), icon: 'i-lucide-check' });
    return 'done';
  },
});

// The same change as adding them, under their id: the last name saved wins (ADR 0002).
async function rename(name: string): Promise<void> {
  if (!person.value) return;
  await addParticipant({ ...person.value, name });
}

// One change to the Invitation at a time; a refused one says so, and the section shows the
// Invitations as the server has them now.
const busy = ref(false);
async function changeInvitation(change: (current: TripInvitation) => Promise<void>): Promise<void> {
  const current = invitation.value;
  if (!current || busy.value) return;
  busy.value = true;
  try {
    await change(current);
  } catch {
    toast.add({ title: t('people.invitation.failed'), color: 'error' });
  } finally {
    busy.value = false;
  }
}

const replacing = ref(false);
useCloseOnBack(replacing);
// The replaced link, shown once.
const replaced = shallowRef<{ name: string; link: string; email: string | null } | null>(null);
const linkOpen = ref(false);

async function replace(): Promise<void> {
  replacing.value = false;
  await changeInvitation(async (current) => {
    const link = invitationLink(await invitations.replace(current));
    replaced.value = { name: person.value?.name ?? '', link, email: current.email };
    linkOpen.value = true;
  });
}

const revoking = ref(false);
useCloseOnBack(revoking);

async function revoke(): Promise<void> {
  revoking.value = false;
  await changeInvitation(async (current) => {
    await invitations.revoke(current);
    toast.add({ title: t('people.invitation.revoked'), icon: 'i-lucide-check' });
  });
}

const editingEmail = ref(false);
useCloseOnBack(editingEmail);
const emailState = reactive({ email: '' });

function editEmail(): void {
  emailState.email = invitation.value?.email ?? '';
  editingEmail.value = true;
}

function validateEmail(form: Partial<typeof emailState>): FormError[] {
  return form.email?.trim() && !invitationEmailSchema.safeParse(form.email).success
    ? [{ name: 'email', message: t('invite.emailInvalid') }]
    : [];
}

async function saveEmail(): Promise<void> {
  const email = emailState.email.trim() ? invitationEmailSchema.parse(emailState.email) : null;
  editingEmail.value = false;
  await changeInvitation(async (current) => {
    await invitations.changeEmail(current, { email });
    toast.add({ title: t('people.invitation.emailSaved'), icon: 'i-lucide-check' });
  });
}

// Removing: how many Expenses reference them, as the sheet opens and after a refused removal.
const removing = ref(false);
useCloseOnBack(removing);
const referencing = ref(0);

function askRemove(): void {
  referencing.value = expensesReferencing(trip.value.expenses, participantId);
  removing.value = true;
}

// Once removed, the page leaves for the People page (below).
async function remove(participant: Participant): Promise<void> {
  referencing.value = await removeParticipant(participant);
  if (referencing.value === 0) removing.value = false;
}

// Their sheets closed first, as an open sheet holds the page.
watch(
  person,
  (now) => {
    if (now) return;
    replacing.value = revoking.value = editingEmail.value = removing.value = false;
    changingRole.value = handingOver.value = removingAccount.value = leaving.value = false;
    void back(parent.value);
  },
  { immediate: true },
);

const row =
  'flex w-full min-h-14 cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-elevated/60 active:bg-elevated disabled:cursor-not-allowed disabled:opacity-60';

useHead({ title: () => person.value?.name ?? t('people.title') });
</script>

<template>
  <NuxtLayout name="form" :title="person?.name ?? $t('people.title')" :parent="parent" title-hidden>
    <template v-if="person">
      <div class="flex flex-col items-center pt-2 pb-5 text-center">
        <ParticipantAvatar :participant="person" size="3xl" />
        <p class="mt-3 text-2xl font-semibold tracking-tight wrap-anywhere text-highlighted">
          {{ person.name }}
        </p>
        <p class="mt-1.5 flex items-center gap-1.5">
          <YouBadge v-if="person.id === you?.id" class="ms-0" />
          <RoleBadge :role="account?.role" class="ms-0" />
          <span v-if="!hasAccount" class="text-sm text-muted">{{ $t('people.noAccount') }}</span>
        </p>
      </div>

      <div v-if="!readOnly" class="card p-4">
        <ParticipantNameForm
          :name="person.name"
          :label="$t('people.nameInTrip')"
          :submit-label="$t('people.saveName')"
          icon="i-lucide-check"
          @submit="rename"
        />
      </div>

      <section v-if="admin && !hasAccount" aria-labelledby="invitation-heading" class="mt-7">
        <h2 id="invitation-heading" class="section-heading">
          {{ $t('people.invitation.title') }}
        </h2>
        <div class="card overflow-hidden">
          <p v-if="!online" class="px-4 py-3.5 text-sm text-muted">
            {{ $t('people.invitation.offline') }}
          </p>
          <template v-else-if="!invitations.invitations.value">
            <div v-if="failed" class="flex items-center gap-3 px-4 py-2.5">
              <p class="flex-1 text-sm text-muted">{{ $t('people.invitation.loadFailed') }}</p>
              <UButton
                variant="ghost"
                :label="$t('people.invitation.retry')"
                @click="invitations.refresh"
              />
            </div>
            <p v-else class="px-4 py-3.5 text-sm text-muted">
              {{ $t('people.invitation.loading') }}
            </p>
          </template>
          <template v-else-if="invitation">
            <p class="px-4 py-3.5 text-sm text-pretty">
              <i18n-t v-if="invitation.email" keypath="people.invitation.withEmail" scope="global">
                <template #email>
                  <span class="font-medium wrap-break-word text-highlighted">
                    {{ invitation.email }}
                  </span>
                </template>
                <template #name>{{ person.name }}</template>
              </i18n-t>
              <template v-else>
                {{ $t('people.invitation.withoutEmail', { name: person.name }) }}
              </template>
            </p>
            <ul class="divide-y divide-default border-t border-default">
              <li>
                <button type="button" :class="row" :disabled="busy" @click="replacing = true">
                  <UIcon name="i-lucide-refresh-cw" class="size-5 shrink-0 text-primary" />
                  <span class="flex-1 text-highlighted">{{ $t('people.invitation.replace') }}</span>
                </button>
              </li>
              <li>
                <button type="button" :class="row" :disabled="busy" @click="editEmail">
                  <UIcon name="i-lucide-mail" class="size-5 shrink-0 text-primary" />
                  <span class="flex-1 text-highlighted">
                    {{
                      invitation.email
                        ? $t('people.invitation.changeEmail')
                        : $t('people.invitation.addEmail')
                    }}
                  </span>
                </button>
              </li>
              <li>
                <button type="button" :class="row" :disabled="busy" @click="revoking = true">
                  <UIcon name="i-lucide-link-2-off" class="size-5 shrink-0 text-primary" />
                  <span class="flex-1 text-highlighted">{{ $t('people.invitation.revoke') }}</span>
                </button>
              </li>
            </ul>
          </template>
          <template v-else>
            <p class="px-4 py-3.5 text-sm text-pretty">
              {{ $t('people.invitation.none', { name: person.name }) }}
            </p>
            <NuxtLink
              :to="`/trips/${trip.id}/invite?for=${person.id}`"
              :class="[row, 'border-t border-default']"
            >
              <UIcon name="i-lucide-send" class="size-5 shrink-0 text-primary" />
              <span class="flex-1 text-highlighted">{{ $t('invite.action') }}</span>
            </NuxtLink>
          </template>
        </div>
      </section>

      <section v-if="hasAccount" aria-labelledby="role-heading" class="mt-7">
        <h2 id="role-heading" class="section-heading">{{ $t('people.role.title') }}</h2>
        <div class="card overflow-hidden">
          <p class="px-4 py-3.5 text-sm text-pretty">{{ roleText }}</p>
          <button
            v-if="offeredRoleChange"
            type="button"
            :class="[row, 'border-t border-default']"
            :disabled="!online || accountBusy"
            @click="askRoleChange(offeredRoleChange)"
          >
            <UIcon
              :name="ROLE_CHANGES[offeredRoleChange].icon"
              class="size-5 shrink-0 text-primary"
            />
            <span class="flex-1 text-highlighted">
              {{ $t(`people.role.${offeredRoleChange}.action`) }}
            </span>
            <span v-if="!online" class="text-sm text-muted">{{ $t('people.role.offline') }}</span>
          </button>
          <button
            v-if="owner && !yours"
            type="button"
            :class="[row, 'border-t border-default']"
            :disabled="!online || accountBusy"
            @click="askHandOver(person)"
          >
            <UIcon name="i-lucide-crown" class="size-5 shrink-0 text-primary" />
            <span class="flex-1 text-highlighted">
              {{ $t('people.handOver.action', { name: person.name }) }}
            </span>
            <span v-if="!online" class="text-sm text-muted">{{ $t('people.role.offline') }}</span>
          </button>
        </div>
      </section>

      <section v-if="owner && yours && !readOnly" aria-labelledby="hand-over-heading" class="mt-7">
        <h2 id="hand-over-heading" class="section-heading">{{ $t('people.handOver.title') }}</h2>
        <div class="card overflow-hidden">
          <p class="px-4 py-3.5 text-sm text-pretty">{{ $t('people.handOver.help') }}</p>
          <ul
            v-if="otherAccounts.length > 0"
            class="divide-y divide-default border-t border-default"
          >
            <li v-for="other in otherAccounts" :key="other.participant.id">
              <button
                type="button"
                :class="row"
                :disabled="!online || accountBusy"
                @click="askHandOver(other.participant)"
              >
                <ParticipantAvatar :participant="other.participant" size="sm" />
                <span class="min-w-0 flex-1 wrap-anywhere text-highlighted">
                  {{ other.participant.name }}
                </span>
                <span v-if="!online" class="text-sm text-muted">
                  {{ $t('people.role.offline') }}
                </span>
                <RoleBadge v-else :role="other.role" />
              </button>
            </li>
          </ul>
          <p v-else class="border-t border-default px-4 py-3.5 text-sm text-muted">
            {{ $t('people.handOver.noOne') }}
          </p>
        </div>
      </section>

      <!-- Last and quiet, like any row: only the sheet's confirmation is red. -->
      <div v-if="admin && !hasAccount && !readOnly" class="card mt-7 overflow-hidden">
        <button type="button" :class="row" @click="askRemove">
          <span class="flex-1 text-highlighted">{{ $t('participants.remove') }}</span>
          <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-dimmed" />
        </button>
      </div>
      <div
        v-else-if="(yours || (admin && account?.role !== 'owner')) && hasAccount && !readOnly"
        class="card mt-7 overflow-hidden"
      >
        <button
          type="button"
          :class="row"
          :disabled="!online || accountBusy"
          @click="yours ? (leaving = true) : (removingAccount = true)"
        >
          <span class="flex-1 text-highlighted">
            {{ yours ? $t('people.leave.action') : $t('participants.remove') }}
          </span>
          <span v-if="!online" class="text-sm text-muted">{{ $t('people.role.offline') }}</span>
          <UIcon v-else name="i-lucide-chevron-right" class="size-5 shrink-0 text-dimmed" />
        </button>
      </div>

      <UDrawer
        v-model:open="replacing"
        :title="$t('people.invitation.replaceTitle')"
        :description="$t('people.invitation.replaceHelp', { name: person.name })"
        :ui="{ description: 'text-pretty', footer: 'pb-2' }"
      >
        <template #footer>
          <UButton
            block
            size="xl"
            icon="i-lucide-refresh-cw"
            :label="$t('people.invitation.replace')"
            @click="replace"
          />
          <UButton
            variant="ghost"
            color="neutral"
            block
            :label="$t('form.cancel')"
            @click="replacing = false"
          />
        </template>
      </UDrawer>

      <UDrawer
        v-model:open="revoking"
        :title="$t('people.invitation.revokeTitle', { name: person.name })"
        :description="$t('people.invitation.revokeHelp', { name: person.name })"
        :ui="{ description: 'text-pretty', footer: 'pb-2' }"
      >
        <template #footer>
          <UButton
            color="error"
            block
            size="xl"
            icon="i-lucide-link-2-off"
            :label="$t('people.invitation.revoke')"
            @click="revoke"
          />
          <UButton
            variant="ghost"
            color="neutral"
            block
            :label="$t('form.cancel')"
            @click="revoking = false"
          />
        </template>
      </UDrawer>

      <UDrawer
        v-model:open="editingEmail"
        :title="
          invitation?.email ? $t('people.invitation.changeEmail') : $t('people.invitation.addEmail')
        "
        :description="$t('people.invitation.emailKeepsLink')"
        :ui="{ description: 'text-pretty', footer: 'pb-2' }"
      >
        <template #body>
          <UForm
            id="invitation-email"
            :state="emailState"
            :validate="validateEmail"
            @submit="saveEmail"
          >
            <UFormField
              name="email"
              :label="$t('invite.email')"
              :help="emailState.email.trim() ? $t('invite.emailHelp') : $t('invite.noEmailHelp')"
            >
              <UInput
                v-model="emailState.email"
                type="email"
                inputmode="email"
                autocomplete="off"
                :placeholder="$t('invite.emailPlaceholder')"
                enterkeyhint="done"
                class="w-full"
              />
            </UFormField>
          </UForm>
        </template>
        <template #footer>
          <UButton
            type="submit"
            form="invitation-email"
            block
            size="xl"
            icon="i-lucide-check"
            :label="$t('people.invitation.saveEmail')"
          />
          <UButton
            variant="ghost"
            color="neutral"
            block
            :label="$t('form.cancel')"
            @click="editingEmail = false"
          />
        </template>
      </UDrawer>

      <!-- Plain: a role is as easily given back. -->
      <UDrawer
        v-model:open="changingRole"
        :title="$t(`people.role.${roleChange}.title`, { name: person.name })"
        :description="$t(`people.role.${roleChange}.help`, { name: person.name })"
        :ui="{ description: 'text-pretty', footer: 'pb-2' }"
      >
        <template #footer>
          <UButton
            block
            size="xl"
            :icon="ROLE_CHANGES[roleChange].icon"
            :label="$t(`people.role.${roleChange}.confirm`)"
            @click="changeRole"
          />
          <UButton
            variant="ghost"
            color="neutral"
            block
            :label="$t('form.cancel')"
            @click="changingRole = false"
          />
        </template>
      </UDrawer>

      <!-- Plain: the new Owner takes over at once, and the old one stays an Admin. -->
      <UDrawer
        v-model:open="handingOver"
        :title="$t('people.handOver.confirmTitle', { name: newOwner?.name ?? '' })"
        :description="$t('people.handOver.confirmHelp', { name: newOwner?.name ?? '' })"
        :ui="{ description: 'text-pretty', footer: 'pb-2' }"
      >
        <template #footer>
          <UButton
            block
            size="xl"
            icon="i-lucide-crown"
            :label="$t('people.handOver.confirm')"
            @click="confirmHandOver"
          />
          <UButton
            variant="ghost"
            color="neutral"
            block
            :label="$t('form.cancel')"
            @click="handingOver = false"
          />
        </template>
      </UDrawer>

      <UDrawer
        v-model:open="removingAccount"
        :title="$t('people.removeAccount.title', { name: person.name })"
        :description="$t('people.removeAccount.help', { name: person.name })"
        :ui="{ description: 'text-pretty', footer: 'pb-2' }"
      >
        <template #footer>
          <UButton
            color="error"
            block
            size="xl"
            icon="i-lucide-user-minus"
            :label="$t('people.removeAccount.confirm')"
            @click="confirmRemoveAccount"
          />
          <UButton
            variant="ghost"
            color="neutral"
            block
            :label="$t('form.cancel')"
            @click="removingAccount = false"
          />
        </template>
      </UDrawer>

      <!-- Asked first; then sending the Trip's changes; then the held ones, if any are left. -->
      <UDrawer
        v-model:open="leaving"
        :dismissible="leavePhase !== 'sending'"
        :title="
          leavePhase === 'held'
            ? $t('heldChanges.title', held.length)
            : $t('people.leave.title', { trip: trip.name })
        "
        :description="
          leavePhase === 'held'
            ? $t('people.leave.heldHelp')
            : (leaveBlocked ?? $t('people.leave.help', { name: person.name }))
        "
        :ui="{ description: 'text-pretty', footer: 'pb-2' }"
      >
        <template v-if="!leaveBlocked" #body>
          <div
            v-if="leavePhase === 'sending'"
            class="flex items-center gap-3 rounded-lg bg-elevated px-4 py-3.5"
          >
            <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-primary" />
            <span class="text-highlighted">{{ $t('people.leave.sending') }}</span>
          </div>
          <HeldChangesList v-else-if="leavePhase === 'held'" :held="held" />
          <p v-else-if="unsynced > 0" class="text-sm text-muted">
            {{ $t('people.leave.sendsFirst', unsynced) }}
          </p>
        </template>
        <template #footer>
          <UButton
            v-if="leaveBlocked"
            variant="soft"
            color="neutral"
            block
            size="xl"
            :label="$t('form.done')"
            @click="leaving = false"
          />
          <template v-else-if="leavePhase === 'held'">
            <UButton block size="xl" :label="$t('heldChanges.resolve')" @click="resolveHeld" />
            <UButton
              color="error"
              variant="soft"
              block
              size="xl"
              :label="$t('people.leave.discardAndLeave')"
              :disabled="!online"
              @click="confirmLeave(true)"
            />
          </template>
          <template v-else>
            <UButton
              color="error"
              block
              size="xl"
              icon="i-lucide-log-out"
              :label="$t('people.leave.action')"
              :loading="leavePhase === 'sending'"
              :disabled="!online"
              @click="confirmLeave()"
            />
            <UButton
              variant="ghost"
              color="neutral"
              block
              :label="$t('form.cancel')"
              :disabled="leavePhase === 'sending'"
              @click="leaving = false"
            />
          </template>
        </template>
      </UDrawer>

      <!-- How many Expenses they are on, then what that means for removing them. -->
      <UDrawer
        v-model:open="removing"
        :title="$t('participants.remove')"
        :ui="{ description: 'mt-3', footer: 'pt-2' }"
      >
        <template #description>
          <span class="block text-base text-highlighted">
            {{ $t('participants.onExpenses', referencing) }}
          </span>
          <span class="mt-1 block text-pretty">
            {{
              referencing > 0 ? $t('participants.onExpensesHelp') : $t('participants.removeHelp')
            }}
          </span>
        </template>
        <template #footer>
          <template v-if="referencing === 0">
            <UButton
              color="error"
              block
              size="xl"
              icon="i-lucide-user-minus"
              :label="$t('participants.remove')"
              @click="remove(person)"
            />
            <UButton
              variant="ghost"
              color="neutral"
              block
              :label="$t('form.cancel')"
              @click="removing = false"
            />
          </template>
          <UButton
            v-else
            variant="soft"
            color="neutral"
            block
            size="xl"
            :label="$t('form.done')"
            @click="removing = false"
          />
        </template>
      </UDrawer>

      <InvitationLinkSheet
        v-if="replaced"
        v-model:open="linkOpen"
        :name="replaced.name"
        :link="replaced.link"
        :email="replaced.email"
      />
    </template>
  </NuxtLayout>
</template>
