<script setup lang="ts">
import { findExpense } from '~/sync/local-trip';

// The Conflict screen, opened from the notice on an Expense's detail page: this device's
// version of the Expense and the one the server has, each a card named for whose it is ("Your
// change", "Tomek's change", when he changed it) with what differs highlighted, marked
// when it deletes the Expense, and ending in its own equal choice, after what that choice
// does to the other change: a plain muted line where Tomek's stays in History, a restrained
// amber warning where yours is lost for good. When the other change is yours too, made on
// another device, the cards and choices name the devices ("This device's change", "Other
// device's change") instead of you; with an author the Trip doesn't know, "Their change".
// Keeping this device's version sends it again on top of the other, which stays in the
// Expense's History; keeping the other drops this device's changes, which never reached the
// server, for good. Either returns to the detail page.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });

const { trip, you, everyone, keepMine, discardChanges } = useOpenTrip();
const { t, locale } = useI18n();
const route = useRoute();
const back = useBack();

const expenseId = String(route.params.expenseId);
const detail = computed(() => `/trips/${trip.value.id}/expenses/${expenseId}`);

const conflict = computed(() => {
  const mine = findExpense(trip.value, expenseId);
  if (mine?.unsynced?.status !== 'conflict') {
    return null;
  }
  const held = mine.unsynced;
  const author = whoMadeIt(held.current.edited?.by, you.value, everyone.value);
  // The screen's words for whoever made the other change.
  const name = author.is === 'named' ? author.participant.name : '';
  const words = (
    key: 'help' | 'mine' | 'theirs' | 'keepMine' | 'keepTheirs' | 'keepMineHelp' | 'keepTheirsHelp',
  ) => t(`conflict.by.${author.is}.${key}`, { name });
  const at = held.current.edited?.at;
  return {
    mine,
    theirs: held.current,
    words,
    // When the other version was made, by the server's clock.
    theirsWhen: at
      ? t(author.is === 'you' ? 'conflict.changedElsewhereWhen' : 'conflict.changedWhen', {
          when: formatTimeAgo(at, new Date(), locale.value, t('history.justNow')),
        })
      : undefined,
    changed: changedFields(held.current, mine),
  };
});

const resolving = ref(false);

async function resolve(keep: (expenseId: string) => Promise<void>): Promise<void> {
  resolving.value = true;
  try {
    await keep(expenseId);
    await back(detail.value);
  } finally {
    resolving.value = false;
  }
}

useHead({ title: () => t('conflict.title') });
</script>

<template>
  <NuxtLayout name="form" :title="$t('conflict.title')" :parent="detail">
    <template v-if="conflict">
      <p class="mb-4 px-4 text-toned">{{ conflict.words('help') }}</p>
      <div class="flex flex-col gap-4">
        <ExpenseVersion
          :heading="conflict.words('mine')"
          :subtitle="$t('conflict.mineWhen')"
          :expense="conflict.mine"
          :deleted="conflict.mine.deleted"
          :changed="conflict.changed"
        >
          <p class="mb-2.5 flex gap-2 text-sm text-muted">
            <UIcon name="i-lucide-history" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {{ conflict.words('keepMineHelp') }}
          </p>
          <UButton
            block
            size="xl"
            variant="soft"
            :disabled="resolving"
            :label="conflict.words('keepMine')"
            @click="resolve(keepMine)"
          />
        </ExpenseVersion>
        <ExpenseVersion
          :heading="conflict.words('theirs')"
          :subtitle="conflict.theirsWhen"
          :expense="conflict.theirs"
          :deleted="conflict.theirs.deleted"
          :changed="conflict.changed"
        >
          <AttentionNote icon="i-lucide-triangle-alert" class="mb-2.5">
            {{ conflict.words('keepTheirsHelp') }}
          </AttentionNote>
          <UButton
            block
            size="xl"
            variant="soft"
            :disabled="resolving"
            :label="conflict.words('keepTheirs')"
            @click="resolve(discardChanges)"
          />
        </ExpenseVersion>
      </div>
    </template>
    <UEmpty v-else icon="i-lucide-circle-check" variant="naked" :title="$t('conflict.none')" />
  </NuxtLayout>
</template>
