<script setup lang="ts">
import type { PendingInvitation } from '~/composables/usePeoplePrototype';

// PROTOTYPE, throw away. A pending Invitation to the signed-in Account's email on My Trips,
// with Join and Decline, three ways: A, its own section above the Trips with both buttons on
// the card; B, a row among the Trips that opens a sheet; C, a compact row with Join, and
// Decline in a menu.
const { variant } = defineProps<{ variant: string }>();
const { state, answer, resetPending } = usePeoplePrototypeState();
const open = ref<PendingInvitation | null>(null);
const sheetOpen = computed({
  get: () => open.value !== null,
  set: (value) => {
    if (!value) open.value = null;
  },
});
const dev = import.meta.dev;
const tile = 'grid size-12 shrink-0 place-items-center rounded-[0.875rem] bg-primary/10 text-xl font-semibold text-primary';
</script>

<template>
  <section v-if="state.pending.length > 0" class="mb-7">
    <template v-if="variant === 'A'">
      <h2 class="section-heading">Invitations</h2>
      <ul class="space-y-3">
        <li v-for="invitation in state.pending" :key="invitation.id" class="card p-4">
          <div class="flex items-center gap-3.5">
            <span :class="tile">{{ invitation.trip[0] }}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-lg font-semibold tracking-tight text-highlighted">
                {{ invitation.trip }}
              </span>
              <span class="block text-sm text-muted">You're invited to join as {{ invitation.as }}</span>
            </span>
          </div>
          <div class="mt-3.5 grid grid-cols-2 gap-2">
            <UButton color="neutral" variant="soft" size="lg" block label="Decline" @click="answer(invitation.id, false)" />
            <UButton size="lg" block label="Join" @click="answer(invitation.id, true)" />
          </div>
        </li>
      </ul>
    </template>

    <ul v-else-if="variant === 'B'" class="space-y-3">
      <li v-for="invitation in state.pending" :key="invitation.id">
        <button
          type="button"
          class="flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border-2 border-dashed border-primary/40 p-4 text-start transition-colors hover:bg-primary/5"
          @click="open = invitation"
        >
          <span :class="tile">{{ invitation.trip[0] }}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-lg font-semibold tracking-tight text-highlighted">
              {{ invitation.trip }}
            </span>
            <span class="mt-1 flex items-center gap-2 text-sm text-muted">
              <span class="flex">
                <ParticipantAvatar
                  v-for="(face, index) in invitation.faces"
                  :key="face.id"
                  :participant="face"
                  size="xs"
                  class="ring-2 ring-(--ui-bg)"
                  :class="{ '-ms-1': index > 0 }"
                />
              </span>
              Invitation
            </span>
          </span>
          <UBadge label="New" variant="subtle" />
        </button>
      </li>
    </ul>

    <div v-else class="card divide-y divide-default overflow-hidden">
      <div v-for="invitation in state.pending" :key="invitation.id" class="flex items-center gap-3 py-2.5 ps-4 pe-2">
        <UIcon name="i-lucide-mail-open" class="size-5 shrink-0 text-primary" />
        <span class="min-w-0 flex-1 text-sm">
          <span class="block truncate font-medium text-highlighted">{{ invitation.trip }}</span>
          <span class="block truncate text-muted">Invited as {{ invitation.as }}</span>
        </span>
        <UButton size="md" label="Join" @click="answer(invitation.id, true)" />
        <UDropdownMenu :items="[[{ label: 'Decline', icon: 'i-lucide-x', onSelect: () => answer(invitation.id, false) }]]" :content="{ align: 'end' }">
          <UButton variant="ghost" color="neutral" icon="i-lucide-ellipsis-vertical" aria-label="More" class="size-11 justify-center" />
        </UDropdownMenu>
      </div>
    </div>

    <UDrawer
      v-model:open="sheetOpen"
      :title="open ? `Join ${open.trip}?` : ''"
      :description="open ? `You're invited as ${open.as}. Joining shows you every Expense entered for ${open.as}, and lets you add your own.` : ''"
      :ui="{ description: 'text-pretty', footer: 'pb-2' }"
    >
      <template v-if="open" #body>
        <div class="flex flex-wrap gap-2">
          <span
            v-for="face in open.faces"
            :key="face.id"
            class="flex items-center gap-2 rounded-full py-1 ps-1 pe-3 ring-1 ring-default"
          >
            <ParticipantAvatar :participant="face" size="sm" />
            {{ face.name }}
            <YouBadge v-if="face.name === open.as" class="ms-0" />
          </span>
        </div>
      </template>
      <template #footer>
        <UButton block size="xl" :label="`Join as ${open?.as}`" @click="open && answer(open.id, true); open = null" />
        <UButton color="neutral" variant="ghost" block label="Decline" @click="open && answer(open.id, false); open = null" />
      </template>
    </UDrawer>
  </section>
  <button v-else-if="dev" type="button" class="mb-4 text-xs text-dimmed underline" @click="resetPending">
    Prototype: bring the pending Invitation back
  </button>
</template>
