<script setup lang="ts">
// Signing out (#317 S-02 to S-05): asked first, saying the phone forgets the Trips; then the
// changes on this phone are sent; then, if any are held, they are listed with their Trip, with
// Resolve or Discard and sign out. Offline, Sign out is disabled with how many changes haven't
// been sent. Once signed out, the sign-in screen shows, on My Trips' address.
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const toast = useToast();
const device = useDevice();
const { signOut } = useSignIn();
const online = useOnline();
const trips = useLiveQuery(() => device.readAll());

const phase = ref<'confirm' | 'sending' | 'held'>('confirm');
// How many changes were waiting as signing out began, for "Sending 3 changes…".
const sending = ref(0);
watch(open, (opened) => opened && (phase.value = 'confirm'));

const unsynced = computed(() => (trips.value ?? []).reduce((sum, trip) => sum + trip.unsynced, 0));
// Every Expense whose change is held, a Conflict or rejected, which never sends by itself.
const held = computed(() =>
  (trips.value ?? []).flatMap(({ trip }) =>
    trip
      ? [...trip.expenses, ...trip.deletedExpenses].flatMap((expense) => {
          const status = expense.unsynced?.status;
          return status === 'conflict' || status === 'rejected' ? [{ trip, expense, status }] : [];
        })
      : [],
  ),
);

async function confirm(discardHeld = false): Promise<void> {
  if (phase.value === 'sending') return;
  // Held changes don't send: what is left to sign out with.
  sending.value = discardHeld ? 0 : Math.max(0, unsynced.value - held.value.length);
  phase.value = 'sending';
  try {
    if ((await signOut({ discardHeld })) === 'held') {
      phase.value = 'held';
      return;
    }
    open.value = false;
    toast.add({ title: t('account.signOut.done'), icon: 'i-lucide-log-out' });
    await navigateTo('/', { replace: true });
  } catch {
    phase.value = 'confirm';
    toast.add({ title: t('account.signOut.failed'), color: 'error' });
  }
}

// Resolve: the first held Expense, in its Trip, where its Conflict or rejection is dealt with.
function resolve(): void {
  const [first] = held.value;
  open.value = false;
  if (!first) return;
  const base = `/trips/${first.trip.id}`;
  const live = first.trip.expenses.some(({ id }) => id === first.expense.id);
  void navigateTo(live ? `${base}/expenses/${first.expense.id}` : `${base}/deleted`);
}
</script>

<template>
  <UDrawer
    v-model:open="open"
    :dismissible="phase !== 'sending'"
    :title="
      phase === 'held' ? $t('account.signOut.heldTitle', held.length) : $t('account.signOut.title')
    "
    :description="phase === 'held' ? $t('account.signOut.heldHelp') : $t('account.signOut.body')"
    :ui="{ description: 'text-pretty', footer: 'pb-2' }"
  >
    <template #body>
      <AttentionNote v-if="!online" icon="i-lucide-wifi-off">
        {{ $t('account.signOut.offline', unsynced) }}
      </AttentionNote>
      <div
        v-else-if="phase === 'sending'"
        class="flex items-center gap-3 rounded-lg bg-elevated px-4 py-3.5"
      >
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-primary" />
        <span class="text-highlighted">{{ $t('account.signOut.sending', sending) }}</span>
      </div>
      <ul v-else-if="phase === 'held'" class="card divide-y divide-default">
        <li
          v-for="{ trip, expense, status } in held"
          :key="expense.id"
          class="flex items-center gap-3 px-4 py-3"
        >
          <UIcon
            :name="status === 'conflict' ? 'i-lucide-triangle-alert' : 'i-lucide-cloud-off'"
            class="size-5 shrink-0"
            :class="status === 'conflict' ? 'text-warning' : 'text-error'"
          />
          <span class="min-w-0 flex-1">
            <span class="block wrap-anywhere text-highlighted">{{ expense.title }}</span>
            <span class="block text-sm wrap-anywhere text-muted">
              {{
                $t('account.signOut.heldItem', {
                  trip: trip.name,
                  status: $t(`people.leave.${status}`),
                })
              }}
            </span>
          </span>
        </li>
      </ul>
      <p v-else-if="unsynced > 0" class="text-sm text-muted">
        {{ $t('account.signOut.sendsFirst', unsynced) }}
      </p>
    </template>
    <template #footer>
      <template v-if="phase === 'held'">
        <UButton block size="xl" :label="$t('account.signOut.resolve')" @click="resolve" />
        <UButton
          color="error"
          variant="soft"
          block
          size="xl"
          :label="$t('account.signOut.discardAndSignOut')"
          :disabled="!online"
          @click="confirm(true)"
        />
      </template>
      <template v-else>
        <UButton
          block
          size="xl"
          icon="i-lucide-log-out"
          :label="$t('account.signOut.action')"
          :loading="phase === 'sending'"
          :disabled="!online"
          @click="confirm()"
        />
        <UButton
          variant="ghost"
          color="neutral"
          block
          :label="$t('form.cancel')"
          :disabled="phase === 'sending'"
          @click="open = false"
        />
      </template>
    </template>
  </UDrawer>
</template>
