<script setup lang="ts">
import type { Role } from '~/composables/usePeoplePrototype';

// PROTOTYPE, throw away. "Owner" or "Admin" after a name; nothing for anyone else.
const { role } = defineProps<{ role: Role | null }>();
</script>

<template>
  <UBadge
    v-if="role === 'owner' || role === 'admin'"
    :label="role === 'owner' ? 'Owner' : 'Admin'"
    :icon="role === 'owner' ? 'i-lucide-crown' : 'i-lucide-shield-check'"
    color="neutral"
    variant="outline"
    size="md"
    class="ms-1.5 shrink-0 align-middle text-[0.8125rem]"
  />
</template>
