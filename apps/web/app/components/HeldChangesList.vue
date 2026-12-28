<script setup lang="ts">
import type { HeldChange } from '~/composables/useHeldChanges';

// The held changes Leave Trip and Sign out list (`useHeldChanges`): each Expense with whether
// it is a Conflict or rejected, and with `withTrip`, the name of its Trip.
const { held, withTrip = false } = defineProps<{
  held: ReadonlyArray<HeldChange>;
  withTrip?: boolean;
}>();
</script>

<template>
  <ul class="card divide-y divide-default">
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
            withTrip
              ? $t('heldChanges.inTrip', {
                  trip: trip.name,
                  status: $t(`heldChanges.${status}`),
                })
              : $t(`heldChanges.${status}`)
          }}
        </span>
      </span>
    </li>
  </ul>
</template>
