<script setup lang="ts">
// PROTOTYPE, throw away. The sheets every variant shares:
// - signing in from a page (again after an expired session, or to join from the read-only
//   view), with the provider buttons;
// - the prompt when a different Account signs in over another's unsent changes;
// - signing out: a plain confirm; offline, why it can't yet; with unsent changes, it sends
//   them first; with held changes once everything else has gone, Resolve or Discard and sign
//   out.
const { state, online, deleteAndContinue, keepData, signedOut } = useAccountPrototype();
const toast = useToast();

const invitation = computed(() => (state.readOnly ? state.invitation : null));
const signInTitle = computed(() =>
  invitation.value
    ? `Join ${invitation.value.tripName} as ${invitation.value.participant.name}`
    : 'Sign in again to sync',
);

// Signing out goes through its phases on its own: confirm, sending, held.
const phase = ref<'confirm' | 'sending' | 'held'>('confirm');
watch(
  () => state.signOutSheet,
  (open) => {
    if (open) phase.value = 'confirm';
  },
);
async function signOut(): Promise<void> {
  if (state.unsent > 0) {
    phase.value = 'sending';
    await new Promise((resolve) => setTimeout(resolve, 1500));
    state.unsent = 0;
  }
  if (state.held > 0) {
    phase.value = 'held';
    return;
  }
  signedOut();
  toast.add({ title: 'Signed out. This device no longer holds your Trips.', icon: 'i-lucide-log-out' });
}
function discardAndSignOut(): void {
  state.held = 0;
  signedOut();
  toast.add({ title: 'Signed out. 2 changes were discarded.', icon: 'i-lucide-log-out' });
}
function resolve(): void {
  state.signOutSheet = false;
  toast.add({ title: 'Prototype: the held changes open in their Trip' });
}
</script>

<template>
  <!-- Signing in from a page -->
  <UDrawer v-model:open="state.signInSheet" :title="signInTitle" :ui="{ footer: 'pb-2' }">
    <template #description>
      <template v-if="invitation">
        <template v-if="invitation.email">
          Sign in with <span class="font-medium text-highlighted">{{ invitation.email }}</span> to join. The
          Expenses entered for {{ invitation.participant.name }} stay theirs, and you can add and edit
          too.
        </template>
        <template v-else>
          This link only shows the Trip. To join, ask an Admin to add your email to the Invitation.
        </template>
      </template>
      <template v-else>
        Use the account you signed in with before ({{ state.account.email }}).
        <template v-if="state.unsent > 0">
          Your {{ state.unsent }} unsent changes stay on this phone and send once you're back.
        </template>
      </template>
    </template>
    <template #body>
      <PrototypeProviderButtons v-if="!invitation || invitation.email" />
    </template>
    <template #footer>
      <UButton color="neutral" variant="ghost" size="xl" block label="Not now" @click="state.signInSheet = false" />
    </template>
  </UDrawer>

  <!-- A different Account over unsent changes -->
  <UDrawer
    v-model:open="state.otherAccountSheet"
    :dismissible="false"
    title="Delete the unsent changes?"
    :ui="{ footer: 'pb-2' }"
  >
    <template #description>
      This phone has {{ state.unsent }} unsent changes by {{ state.account.name.split(' ')[0] }}. Signing in
      as Tomek deletes them. Cancel signs out, and they wait for {{ state.account.name.split(' ')[0] }} to
      sign in again.
    </template>
    <template #footer>
      <UButton color="error" size="xl" block icon="i-lucide-trash-2" label="Delete and continue" @click="deleteAndContinue" />
      <UButton color="neutral" variant="ghost" size="xl" block label="Cancel" @click="keepData" />
    </template>
  </UDrawer>

  <!-- Signing out -->
  <UDrawer
    v-model:open="state.signOutSheet"
    :dismissible="phase !== 'sending'"
    :title="phase === 'held' ? `${state.held} changes need your attention` : 'Sign out?'"
    :ui="{ footer: 'pb-2' }"
  >
    <template #description>
      <template v-if="phase === 'held'">
        A Conflict and a change the server rejected can't be sent as they are. Resolve them, or
        discard them and sign out.
      </template>
      <template v-else>
        This phone forgets your Trips and stops getting their Notifications. They stay in your
        Account: sign in again to get them back.
      </template>
    </template>
    <template #body>
      <AttentionNote v-if="!online" icon="i-lucide-wifi-off">
        Signing out needs a connection<template v-if="state.unsent > 0">
          : {{ state.unsent }} changes on this phone haven't been sent yet</template
        >.
      </AttentionNote>
      <div v-else-if="phase === 'sending'" class="flex items-center gap-3 rounded-lg bg-elevated px-4 py-3.5">
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-primary" />
        <span class="text-highlighted">Sending {{ state.unsent }} changes…</span>
      </div>
      <ul v-else-if="phase === 'held'" class="card divide-y divide-default">
        <li class="flex items-center gap-3 px-4 py-3">
          <UIcon name="i-lucide-triangle-alert" class="size-5 shrink-0 text-warning" />
          <span class="min-w-0 flex-1">
            <span class="block text-highlighted">Dinner at Konoba</span>
            <span class="block text-sm text-muted">Croatia 2026 · Conflict</span>
          </span>
        </li>
        <li class="flex items-center gap-3 px-4 py-3">
          <UIcon name="i-lucide-cloud-off" class="size-5 shrink-0 text-error" />
          <span class="min-w-0 flex-1">
            <span class="block text-highlighted">Ferry tickets</span>
            <span class="block text-sm text-muted">Croatia 2026 · Rejected</span>
          </span>
        </li>
      </ul>
      <p v-else-if="state.unsent > 0" class="text-sm text-muted">
        {{ state.unsent }} changes are sent first.
      </p>
    </template>
    <template #footer>
      <template v-if="phase === 'held'">
        <UButton size="xl" block label="Resolve" @click="resolve" />
        <UButton color="error" variant="soft" size="xl" block label="Discard and sign out" @click="discardAndSignOut" />
      </template>
      <template v-else>
        <UButton
          size="xl"
          block
          icon="i-lucide-log-out"
          label="Sign out"
          :disabled="!online || phase === 'sending'"
          @click="signOut"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="xl"
          block
          label="Cancel"
          :disabled="phase === 'sending'"
          @click="state.signOutSheet = false"
        />
      </template>
    </template>
  </UDrawer>
</template>
