<script setup lang="ts">
// PROTOTYPE, throw away. Variant B, "People page": the Trip tab keeps only a summary of who is
// in the Trip; managing them is its own full-screen page (People), and each person has their
// own page, with sections for their name, their Invitation and their place in the Trip.
const { trip } = useOpenTrip();
const { people, accounts, isAdmin, online } = usePersonActions();
const invited = computed(() => people.value.filter(({ invitation }) => invitation).length);
const faces = computed(() => people.value.slice(0, 5).map(({ participant }) => participant));
const more = computed(() => Math.max(0, people.value.length - 5));
const base = computed(() => `/trips/${trip.value.id}/prototype-people`);
</script>

<template>
  <section aria-labelledby="people-heading">
    <h2 id="people-heading" class="section-heading">People</h2>
    <div class="card divide-y divide-default overflow-hidden">
      <NuxtLink
        :to="{ path: base, query: { variant: 'B' } }"
        class="flex min-h-14 items-center gap-3 px-4 py-3.5 transition-colors hover:bg-elevated/60 active:bg-elevated"
      >
        <span class="flex shrink-0">
          <ParticipantAvatar
            v-for="(face, index) in faces"
            :key="face.id"
            :participant="face"
            size="sm"
            class="ring-2 ring-(--ui-bg)"
            :class="{ '-ms-1.5': index > 0 }"
          />
          <span
            v-if="more > 0"
            class="-ms-1.5 grid size-8 place-items-center rounded-full bg-elevated text-xs font-semibold ring-2 ring-(--ui-bg)"
          >
            +{{ more }}
          </span>
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-highlighted">{{ people.length }} Participants</span>
          <span class="block text-sm text-muted">
            {{ accounts.length }} with an Account
            <template v-if="isAdmin && online && invited > 0"> · {{ invited }} invited</template>
          </span>
        </span>
        <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-dimmed" />
      </NuxtLink>
      <NuxtLink
        v-if="isAdmin"
        :to="online ? { path: `${base}/invite`, query: { variant: 'B' } } : ''"
        class="flex min-h-12 items-center justify-center gap-2 px-3 font-medium text-primary transition-colors hover:bg-elevated/60"
        :class="{ 'pointer-events-none text-dimmed': !online }"
      >
        <UIcon name="i-lucide-send" class="size-5" />
        {{ online ? 'Invite' : 'Invite needs a connection' }}
      </NuxtLink>
    </div>
  </section>
</template>
