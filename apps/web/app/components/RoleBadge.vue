<script setup lang="ts">
import type { Role } from '@osi/owe-yeah-domain';

// "Owner" or "Admin" after a Participant's name, as the "you" chip sits there; nothing for an
// Account without a role or a Participant without an Account.
const { role } = defineProps<{ role: Role | null | undefined }>();
</script>

<template>
  <UBadge
    v-if="role"
    :label="role === 'owner' ? $t('people.owner') : $t('people.admin')"
    :icon="role === 'owner' ? 'i-lucide-crown' : 'i-lucide-shield-check'"
    color="neutral"
    variant="outline"
    size="md"
    class="ms-1.5 shrink-0 align-middle text-[0.8125rem]"
  />
</template>
