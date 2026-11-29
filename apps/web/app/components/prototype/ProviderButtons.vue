<script setup lang="ts">
// PROTOTYPE, throw away. One button per configured provider, each going to the provider and
// back (stood in by a short wait); offline they are disabled and a note says why.
const { state, online, signIn } = useAccountPrototype();
const providers = [
  { id: 'google', label: 'Continue with Google' },
  { id: 'microsoft', label: 'Continue with Microsoft' },
] as const;
</script>

<template>
  <div>
    <AttentionNote v-if="!online" icon="i-lucide-wifi-off" class="mb-3">
      Signing in needs a connection. Once you're signed in, Owe Yeah works offline.
    </AttentionNote>
    <div class="space-y-2.5">
      <UButton
        v-for="provider in providers"
        :key="provider.id"
        color="neutral"
        variant="outline"
        size="xl"
        block
        :loading="state.signingIn === provider.id"
        :disabled="!online || (state.signingIn !== null && state.signingIn !== provider.id)"
        class="h-13 justify-center bg-default font-semibold"
        @click="signIn(provider.id)"
      >
        <template #leading>
          <svg v-if="provider.id === 'google'" viewBox="0 0 24 24" class="size-5" aria-hidden="true">
            <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z" />
            <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24Z" />
            <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
            <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z" />
          </svg>
          <svg v-else viewBox="0 0 24 24" class="size-5" aria-hidden="true">
            <path fill="#F25022" d="M1 1h10.5v10.5H1z" />
            <path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" />
            <path fill="#00A4EF" d="M1 12.5h10.5V23H1z" />
            <path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" />
          </svg>
        </template>
        {{ provider.label }}
      </UButton>
    </div>
  </div>
</template>
