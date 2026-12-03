<script setup lang="ts">
// The note over the sign-in buttons when the rate limiter stopped a sign-in: what happened, then,
// on a line of its own, when to try again.
</script>

<template>
  <AttentionNote icon="i-lucide-hourglass">
    {{ $t('signIn.rateLimited') }}
    <span class="block font-semibold">{{ $t('signIn.rateLimitedRetry') }}</span>
  </AttentionNote>
</template>
