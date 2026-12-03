<script setup lang="ts">
import type { LegalPlaceholder } from '~/components/LegalText.vue';

// What a legal page's message places by name (`LegalText`): the operator's details, and the
// links of the authorities, registers and documents it cites.
defineProps<{ name: LegalPlaceholder }>();

const link = 'text-primary underline underline-offset-2';
// The complaint authority's site and the company register's search, by their address in
// every language.
const uodo = new URL('https://uodo.gov.pl');
const ceidg = new URL('https://www.biznes.gov.pl/pl/wyszukiwarka-firm/');
// The client bundle's licenses, which the server answers (`modules/client-licenses.ts`), so
// a plain link, past the router.
const licenses = '/licenses.txt';
</script>

<template>
  <template v-if="name === 'name'">{{ OPERATOR.name }}</template>
  <template v-else-if="name === 'business'">{{ OPERATOR.business }}</template>
  <template v-else-if="name === 'nip'">{{ OPERATOR.nip }}</template>
  <a v-else-if="name === 'email'" :href="`mailto:${OPERATOR.email}`" :class="link">
    {{ OPERATOR.email }}
  </a>
  <a
    v-else-if="name === 'dpa'"
    href="https://www.cloudflare.com/cloudflare-customer-dpa/"
    target="_blank"
    rel="noopener"
    :class="link"
  >
    {{ $t('privacy.recipients.dpa') }}
  </a>
  <a
    v-else-if="name === 'google'"
    href="https://policies.google.com/privacy"
    target="_blank"
    rel="noopener"
    :class="link"
  >
    {{ $t('privacy.recipients.google') }}
  </a>
  <a
    v-else-if="name === 'microsoft'"
    href="https://privacy.microsoft.com/privacystatement"
    target="_blank"
    rel="noopener"
    :class="link"
  >
    {{ $t('privacy.recipients.microsoft') }}
  </a>
  <a v-else-if="name === 'uodo'" :href="uodo.href" target="_blank" rel="noopener" :class="link">
    {{ uodo.host }}
  </a>
  <a v-else-if="name === 'ceidg'" :href="ceidg.href" target="_blank" rel="noopener" :class="link">
    {{ ceidg.host }}
  </a>
  <NuxtLink v-else-if="name === 'privacy'" to="/privacy" :class="link">
    {{ $t('legal.privacyLink') }}
  </NuxtLink>
  <NuxtLink v-else-if="name === 'terms'" to="/terms" :class="link">
    {{ $t('legal.termsLink') }}
  </NuxtLink>
  <a v-else :href="licenses" :class="link">{{ licenses }}</a>
</template>
