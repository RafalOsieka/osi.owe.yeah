<script setup lang="ts">
// Any path no other page matches: says, as its heading, that the page doesn't exist, in the
// app's layout and language, and leads to My Trips. Without it, Nuxt shows its own
// untranslated error page.
const { t } = useI18n();
useHead({ title: () => t('notFound.title') });
</script>

<template>
  <NuxtLayout name="default">
    <PageState
      icon="i-lucide-file-search"
      tone="neutral"
      heading="h1"
      :title="$t('notFound.title')"
      :help="$t('notFound.help')"
    >
      <UButton icon="i-lucide-house" :label="$t('myTrips.title')" to="/" size="xl" class="px-6" />
    </PageState>
  </NuxtLayout>
</template>
