<script setup lang="ts">
import { findExpense } from '~/sync/local-trip';

// An Expense's History, opened from its detail page, under the Expense's title: its
// Revisions, newest first, each titled with what it did, for an edit what it changed
// ("Changed amount"), over who made it ("You" when it was you) and when, and the total after
// it, with what it was before when the change moved it; the version the
// Expense is at is marked Current. Read-only; each Revision opens (chevron) as the whole old
// Expense, where it can be restored (except in a Trip seen read-only). Needs a connection: a
// spinner shows while it loads, and a failed load offers Try again.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] }, readOnly: true });

const { trip, you, everyone } = useOpenTrip();
const { t, locale } = useI18n();
const route = useRoute();

const expenseId = String(route.params.expenseId);
const detail = computed(() => `/trips/${trip.value.id}/expenses/${expenseId}`);
const expense = computed(() => findExpense(trip.value, expenseId));

const { data, status, refresh } = useRevisions(expenseId);

// The Revision the Expense is at, unless this device has changed it since.
const currentVersion = computed(() => {
  const shown = expense.value;
  return shown && !shown.unsynced ? shown.revision : null;
});

const rows = computed(() => {
  const now = new Date();
  const list = new Intl.ListFormat(locale.value);
  return revisionEntries(data.value ?? []).map(({ revision, kind, before, after, changed }) => {
    const { by, at } = revision.edited;
    const money = ({ amount, currency }: RevisionTotal) =>
      formatMoney(amount, currency, locale.value);
    const author = whoMadeIt(by, you.value, everyone.value);
    const when = formatTimeAgo(at, now, locale.value, t('history.justNow'));
    return {
      version: revision.version,
      // What it did; for an edit, what it changed, when it names anything.
      title:
        changed.length > 0
          ? t('history.changed', {
              fields: list.format(changed.map((field) => t(`history.field.${field}`))),
            })
          : t(`history.kind.${kind}`),
      current: revision.version === currentVersion.value,
      author: author.is === 'nobody' ? null : author.participant,
      byline:
        author.is === 'you'
          ? t('history.rowByYou', { when })
          : author.is === 'named'
            ? t('history.rowBy', { name: author.participant.name, when })
            : t('history.rowByNobody', { when }),
      total: money(after),
      // The total before an edit that moved it, in its own currency.
      was:
        before !== null && !sameTotal(before, after)
          ? t('history.was', { amount: money(before) })
          : null,
    };
  });
});

useHead({ title: () => t('history.title') });
</script>

<template>
  <NuxtLayout name="form" :title="$t('history.title')" :parent="detail">
    <h2 v-if="expense" class="section-heading wrap-anywhere">{{ expense.title }}</h2>
    <ul v-if="rows.length > 0" class="card divide-y divide-default overflow-hidden">
      <li v-for="row in rows" :key="row.version">
        <NuxtLink :to="`${detail}/history/${row.version}`" class="card-row">
          <ParticipantAvatar v-if="row.author" :participant="row.author" size="md" />
          <UIcon v-else name="i-lucide-user-round" class="size-8 shrink-0 text-dimmed" />
          <span class="min-w-0 flex-1 leading-snug">
            <!-- The title, then the byline with Current after it; nothing cuts short: Current
            moves under the byline when both don't fit. -->
            <span class="block font-medium text-highlighted">{{ row.title }}</span>
            <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <span>{{ row.byline }}</span>
              <UBadge
                v-if="row.current"
                :label="$t('history.current')"
                color="neutral"
                variant="soft"
                size="md"
                class="shrink-0 text-caption text-toned ring ring-default ring-inset"
              />
            </span>
          </span>
          <span class="shrink-0 text-end leading-snug tabular-nums">
            <span class="block font-medium text-highlighted">{{ row.total }}</span>
            <span v-if="row.was" class="block text-sm text-muted">{{ row.was }}</span>
          </span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-5 shrink-0 text-dimmed"
            aria-hidden="true"
          />
        </NuxtLink>
      </li>
    </ul>
    <UEmpty
      v-else-if="status === 'error'"
      icon="i-lucide-cloud-off"
      variant="naked"
      :title="$t('history.offline')"
      :actions="[
        {
          label: $t('form.tryAgain'),
          color: 'neutral',
          variant: 'outline',
          onClick: () => refresh(),
        },
      ]"
    />
    <UEmpty
      v-else-if="status === 'success'"
      icon="i-lucide-history"
      variant="naked"
      :title="$t('history.empty')"
    />
    <div v-else class="flex justify-center py-16">
      <UIcon
        name="i-lucide-loader-circle"
        class="size-6 animate-spin text-muted"
        :aria-label="$t('history.loading')"
      />
    </div>
  </NuxtLayout>
</template>
