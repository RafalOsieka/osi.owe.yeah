<script setup lang="ts">
// PROTOTYPE, throw away. An Invitation link (`/invitations/:id#<token>` in the real app; here
// the id is a Trip on this device, and the Invitation is for its Participant Kasia, with
// kasia@gmail.com). `dead` stands for one that no longer works: one neutral screen whatever
// the reason. Signed in and already in the Trip, the Trip opens. Signed out:
// A, this page asks first: sign in to join, or continue without an account;
// B, the read-only Trip opens straight away, with a bar to join;
// C, the read-only Trip opens with the Join sheet on top.
const route = useRoute();
const device = useDevice();
const toast = useToast();
const { state, online, continueWithout } = useAccountPrototype();
const id = String(route.params.id);
const dead = id === 'dead';
const local = dead ? undefined : await device.read(id);
const trip = local?.trip ?? null;
const participant = trip?.participants.find(({ name }) => name === 'Kasia') ?? trip?.participants.at(-1) ?? null;

if (trip && participant) {
  state.invitation = {
    tripId: trip.id,
    tripName: trip.name,
    participant,
    email: 'kasia@gmail.com',
    faces: trip.participants.slice(0, 5),
  };
}

onMounted(() => {
  if (dead || !trip || !online.value) return;
  if (state.auth !== 'signedOut') {
    toast.add({ title: `You're already in ${trip.name}`, icon: 'i-lucide-check' });
    void navigateTo(`/trips/${trip.id}`, { replace: true });
    return;
  }
  if (state.variant === 'B') continueWithout();
  if (state.variant === 'C') {
    state.joinSheetShown = false;
    continueWithout();
  }
});
</script>

<template>
  <NuxtLayout name="default">
    <UEmpty
      v-if="dead || !trip || !participant"
      icon="i-lucide-link-2-off"
      title="This Invitation no longer works"
      description="Ask someone in the Trip for a new one."
      :actions="[
        state.auth === 'signedOut'
          ? { label: 'Sign in', to: '/', color: 'neutral', variant: 'outline' }
          : { label: 'My Trips', to: '/', color: 'neutral', variant: 'outline' },
      ]"
    />
    <UEmpty
      v-else-if="!online"
      icon="i-lucide-wifi-off"
      title="Opening an Invitation needs a connection"
      description="Connect to the internet and open the link again."
    />
    <template v-else-if="state.variant === 'A' && state.invitation">
      <div class="flex flex-col items-center pt-4 text-center">
        <span
          class="grid size-16 place-items-center rounded-2xl bg-primary/10 text-2xl font-semibold text-primary"
          aria-hidden="true"
        >
          {{ trip.name[0] }}
        </span>
        <p class="mt-4 text-sm font-medium text-muted">Invitation</p>
        <h1 class="text-3xl font-semibold tracking-tight text-highlighted">{{ trip.name }}</h1>
        <p class="mt-1.5 text-lg text-default">You're invited as {{ participant.name }}</p>
        <div class="mt-4 flex" aria-hidden="true">
          <ParticipantAvatar
            v-for="(face, index) in state.invitation.faces"
            :key="face.id"
            :participant="face"
            size="md"
            class="ring-2 ring-(--ui-bg)"
            :class="{ '-ms-2': index > 0, 'ring-primary': face.id === participant.id }"
          />
        </div>
      </div>

      <section class="card mt-8 p-4">
        <p class="font-semibold text-highlighted">Join as {{ participant.name }}</p>
        <p class="mt-1 mb-4 text-sm text-muted">
          Sign in with <span class="font-medium text-highlighted">kasia@gmail.com</span>. The Expenses
          entered for {{ participant.name }} stay theirs, and you can add and edit too.
        </p>
        <PrototypeProviderButtons />
      </section>

      <div class="my-5 flex items-center gap-3 text-sm text-muted">
        <span class="h-px flex-1 bg-(--ui-border)" />or<span class="h-px flex-1 bg-(--ui-border)" />
      </div>

      <UButton
        color="neutral"
        variant="outline"
        size="xl"
        block
        icon="i-lucide-eye"
        label="Continue without an account"
        class="justify-center"
        @click="continueWithout"
      />
      <p class="mt-2 text-center text-sm text-muted">
        See the Trip read-only, as {{ participant.name }}. Nothing is kept on this phone.
      </p>
      <p class="mt-auto pt-8 text-center text-sm text-muted">
        An Admin of the Trip added your email to this Invitation.
        <NuxtLink to="/privacy" class="underline underline-offset-2">How we use it</NuxtLink>
      </p>
    </template>
    <div v-else class="flex flex-1 items-center justify-center">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-muted" />
    </div>
  </NuxtLayout>
</template>
