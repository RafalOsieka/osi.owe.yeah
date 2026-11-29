<script setup lang="ts">
// PROTOTYPE, throw away. Variant C: the Account as a card at the end of My Trips, with Sign
// out; an expired session turns it into Sign in again.
const { state } = useAccountPrototype();
</script>

<template>
  <section v-if="state.auth !== 'signedOut'" aria-labelledby="account-heading">
    <h2 id="account-heading" class="section-heading">Your Account</h2>
    <div class="card overflow-hidden">
      <div class="flex items-center gap-3 px-4 py-3.5">
        <span class="grid size-10 shrink-0 place-items-center rounded-full bg-primary/12 font-semibold text-primary">
          {{ state.account.name[0] }}
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-highlighted">{{ state.account.name }}</span>
          <span class="block truncate text-sm text-muted">{{ state.account.email }}</span>
        </span>
      </div>
      <AttentionNote v-if="state.auth === 'expired'" icon="i-lucide-cloud-alert" class="mx-3 mb-3">
        Not syncing: sign in again.<template v-if="state.unsent > 0">&#32;{{ state.unsent }} changes wait on this phone.</template>
        <template #action>
          <UButton icon="i-lucide-log-in" label="Sign in again" @click="state.signInSheet = true" />
        </template>
      </AttentionNote>
      <button
        v-else
        type="button"
        class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-default px-4 py-3 text-start transition-colors hover:bg-elevated/60"
        @click="state.signOutSheet = true"
      >
        <UIcon name="i-lucide-log-out" class="size-5 shrink-0 text-muted" />
        <span class="flex-1 text-highlighted">Sign out</span>
      </button>
    </div>
  </section>
</template>
