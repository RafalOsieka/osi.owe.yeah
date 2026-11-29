<script setup lang="ts">
// PROTOTYPE, throw away. What a signed-out device shows on every page but the privacy notice,
// the terms and an Invitation, three ways: A, My Trips' welcome with the provider buttons in
// place of New Trip; B, a branded hero with the buttons in a panel at the bottom; C, a plain
// "Sign in" page with the buttons fixed at the bottom, like a form's main action. The
// Allowlist's refusal takes the same place.
const { state, anotherAccount, continueWithout } = useAccountPrototype();
const facts = [
  { icon: 'i-lucide-receipt-text', text: 'Add what anyone paid, in any currency' },
  { icon: 'i-lucide-scale', text: 'See who owes whom, and settle up' },
  { icon: 'i-lucide-wifi-off', text: 'Keeps working offline on the road' },
];
</script>

<template>
  <!-- A · My Trips' welcome -->
  <NuxtLayout v-if="state.variant === 'A'" name="default">
    <div class="flex flex-1 flex-col items-center justify-center px-2 py-8 text-center">
      <template v-if="!state.refused">
        <span class="grid size-20 place-items-center rounded-3xl bg-primary/10 text-primary" aria-hidden="true">
          <UIcon name="i-lucide-luggage" class="size-9" />
        </span>
        <p class="mt-6 text-2xl font-semibold tracking-tight text-balance text-highlighted">
          Split a Trip's Expenses among its Participants
        </p>
        <p class="mt-2 max-w-80 text-balance text-muted">
          Add what everyone paid and see who owes whom. It works offline too.
        </p>
        <PrototypeProviderButtons class="mt-8 w-full max-w-80" />
        <p class="mt-4 max-w-72 text-sm text-balance text-muted">
          No password: sign in with an account you already have. Your Trips follow you to every device.
        </p>
      </template>
      <PrototypeRefused v-else class="w-full" @another="anotherAccount" @without="continueWithout" />
    </div>
    <LegalLinks class="mt-auto pt-6" />
  </NuxtLayout>

  <!-- B · Branded hero -->
  <div v-else-if="state.variant === 'B'" class="flex min-h-dvh flex-1 flex-col">
    <div
      class="relative flex flex-1 flex-col justify-end overflow-hidden bg-primary px-6 pt-[calc(env(safe-area-inset-top)+3rem)] pb-14 text-inverted"
    >
      <div class="absolute -end-16 -top-16 size-64 rounded-full bg-white/10" aria-hidden="true" />
      <div class="absolute -start-10 top-40 size-32 rounded-full bg-white/10" aria-hidden="true" />
      <AppBrandMark class="relative size-14" />
      <p class="relative mt-5 text-4xl font-semibold tracking-tight">Owe Yeah</p>
      <p class="relative mt-2 max-w-72 text-lg text-balance text-inverted/85">
        Split a Trip's Expenses among its Participants.
      </p>
      <ul v-if="!state.refused" class="relative mt-7 space-y-3">
        <li v-for="fact in facts" :key="fact.text" class="flex items-center gap-3">
          <span class="grid size-9 place-items-center rounded-full bg-white/15">
            <UIcon :name="fact.icon" class="size-5" />
          </span>
          <span class="font-medium">{{ fact.text }}</span>
        </li>
      </ul>
    </div>
    <div class="-mt-6 rounded-t-3xl bg-default px-5 pt-6 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgb(0_0_0/0.08)]">
      <template v-if="!state.refused">
        <p class="text-lg font-semibold text-highlighted">Sign in to start</p>
        <p class="mt-1 mb-5 text-sm text-muted">No password: use an account you already have.</p>
        <PrototypeProviderButtons />
      </template>
      <PrototypeRefused v-else align="start" @another="anotherAccount" @without="continueWithout" />
      <LegalLinks class="mt-3" />
    </div>
  </div>

  <!-- C · A plain sign-in page, buttons at the bottom -->
  <div v-else class="flex min-h-dvh flex-1 flex-col">
    <header class="flex h-16 items-center gap-2.5 px-4 pt-[env(safe-area-inset-top)]">
      <AppBrandMark class="size-6 text-primary" />
      <span class="text-lg font-semibold tracking-tight text-highlighted">Owe Yeah</span>
    </header>
    <main class="flex flex-1 flex-col px-4 pt-6 pb-4">
      <template v-if="!state.refused">
        <h1 class="text-3xl font-semibold tracking-tight text-highlighted">Sign in</h1>
        <p class="mt-2 text-muted">Owe Yeah splits a Trip's Expenses among its Participants.</p>
        <div class="card mt-7 divide-y divide-default">
          <div class="flex gap-3 p-4">
            <UIcon name="i-lucide-user-round" class="mt-0.5 size-5 shrink-0 text-primary" />
            <p class="text-sm text-default">
              <span class="font-semibold text-highlighted">No password here.</span>
              Google or Microsoft tells us your name and email; nothing else.
            </p>
          </div>
          <div class="flex gap-3 p-4">
            <UIcon name="i-lucide-smartphone" class="mt-0.5 size-5 shrink-0 text-primary" />
            <p class="text-sm text-default">
              <span class="font-semibold text-highlighted">Your Trips follow you.</span>
              Sign in on another phone and they're there.
            </p>
          </div>
          <div class="flex gap-3 p-4">
            <UIcon name="i-lucide-wifi-off" class="mt-0.5 size-5 shrink-0 text-primary" />
            <p class="text-sm text-default">
              <span class="font-semibold text-highlighted">Sign in once, then go offline.</span>
              Changes sync when you're back.
            </p>
          </div>
        </div>
      </template>
      <PrototypeRefused v-else align="start" @another="anotherAccount" @without="continueWithout" />
      <LegalLinks class="mt-auto pt-6" />
    </main>
    <div
      v-if="!state.refused"
      class="sticky bottom-0 border-t border-default bg-canvas px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
    >
      <PrototypeProviderButtons />
    </div>
  </div>
</template>
