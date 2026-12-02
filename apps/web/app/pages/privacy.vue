<script setup lang="ts">
// The privacy notice (GDPR Art. 13 and 14) for this instance, run by the `OPERATOR`. Each
// section is its message keys under `privacy.<section>` (`LegalDocument`).
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });

const { t } = useI18n();
useHead({ title: () => t('privacy.title') });

const sections = [
  { id: 'controller', blocks: [{ p: 'who' }, { p: 'contact' }] },
  {
    id: 'data',
    blocks: [
      { p: 'intro' },
      {
        ul: ['account', 'trips', 'invitations', 'allowlist', 'notifications', 'reminders', 'ip'],
        lead: true,
      },
      { p: 'none' },
    ],
  },
  {
    id: 'namedByOthers',
    blocks: [{ p: 'participant' }, { p: 'invitation' }, { p: 'allowlist' }, { p: 'notice' }],
  },
  {
    id: 'purposes',
    blocks: [
      { p: 'account' },
      { p: 'sync' },
      { p: 'invitations' },
      { p: 'security' },
      { p: 'voluntary' },
    ],
  },
  {
    id: 'recipients',
    blocks: [
      { p: 'people' },
      { p: 'providers' },
      { p: 'cloudflare' },
      { p: 'push' },
      { p: 'server' },
    ],
  },
  {
    id: 'retention',
    blocks: [
      { p: 'test' },
      { p: 'sessions' },
      { p: 'invitations' },
      { p: 'backups' },
      { p: 'notifications' },
      { p: 'ip' },
      { p: 'logs' },
      { p: 'device' },
    ],
  },
  {
    id: 'rights',
    blocks: [
      { p: 'list' },
      { p: 'how' },
      { p: 'noAccount' },
      { p: 'erasure' },
      { p: 'inApp' },
      { p: 'complaint' },
    ],
  },
  {
    id: 'storage',
    blocks: [
      { p: 'intro' },
      {
        ul: [
          'sessionCookie',
          'signInCookie',
          'indexedDb',
          'localStorage',
          'sessionStorage',
          'serviceWorker',
        ],
        lead: true,
      },
      { p: 'remove' },
    ],
  },
  { id: 'changes', blocks: [{ p: 'body' }] },
];
</script>

<template>
  <NuxtLayout name="form" :title="$t('privacy.title')" parent="/" title-hidden>
    <LegalDocument doc="privacy" :sections="sections" />
  </NuxtLayout>
</template>
