<script setup lang="ts">
import type { LeadMessage } from '~/composables/useLeadMessage';

// A Notice's message (`NoticeItem`): what happened in the title style, then the rest.
const { message } = defineProps<{ message: LeadMessage }>();
</script>

<template>
  <p class="text-sm wrap-break-word text-default">
    <span class="font-semibold text-highlighted">{{ message.lead }}</span>
    {{ message.rest }}
  </p>
</template>
