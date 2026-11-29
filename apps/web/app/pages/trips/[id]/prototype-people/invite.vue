<script setup lang="ts">
// PROTOTYPE, throw away. Variant B's Invite, full screen: for the Participant in `?for`, or
// someone new named here; `?email` only changes an Invitation's email.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });
const { trip } = useOpenTrip();
const { people } = usePeoplePrototype();
const route = useRoute();
const back = useBack();
const fixed = computed(
  () => people.value.find(({ participant }) => participant.id === route.query.for) ?? null,
);
const emailOnly = computed(() => route.query.email === '1');
const parent = computed(() => `/trips/${trip.value.id}/prototype-people?variant=B`);
</script>

<template>
  <NuxtLayout
    name="form"
    :title="emailOnly ? 'Invitation email' : fixed ? `Invite ${fixed.participant.name}` : 'Invite someone new'"
    :parent="parent"
    close
  >
    <div class="card p-4">
      <PrototypeInviteForm
        :fixed="fixed"
        :email-only="emailOnly"
        :new-only="!fixed"
        @done="back(parent)"
      />
    </div>
    <p v-if="!fixed" class="mt-3 px-4 text-sm text-muted">
      They're added to the Trip now, so Expenses can be entered for them before they join.
    </p>
    <PrototypeSwitcher />
  </NuxtLayout>
</template>
