<script setup lang="ts">
// A different Account signed in on a phone holding another Account's unsent changes (#317 S-01):
// sync waits until this is answered, and nothing else is. Delete and continue forgets the
// phone's Trips and changes and syncs as the Account signed in now; Cancel signs it out again,
// and the changes wait for their own Account, as after an expired session.
const device = useDevice();
const { continueAsOtherAccount, keepPreviousAccount } = useSignIn();
const asked = device.otherAccount;
const answering = ref(false);
const { t } = useI18n();
const toast = useToast();

async function answer(choice: () => Promise<void>): Promise<void> {
  answering.value = true;
  try {
    await choice();
  } catch {
    toast.add({ title: t('otherAccount.failed'), color: 'error' });
  } finally {
    answering.value = false;
  }
}
</script>

<template>
  <UDrawer
    :open="asked !== null"
    :dismissible="false"
    :title="$t('otherAccount.title')"
    :ui="{ description: 'text-pretty', footer: 'pb-2' }"
  >
    <template v-if="asked" #description>
      {{
        $t(
          'otherAccount.body',
          { previous: asked.previous.name, next: asked.next.name, count: asked.unsent },
          asked.unsent,
        )
      }}
    </template>
    <template #footer>
      <UButton
        color="error"
        block
        size="xl"
        icon="i-lucide-trash-2"
        :label="$t('otherAccount.delete')"
        :disabled="answering"
        @click="answer(continueAsOtherAccount)"
      />
      <UButton
        variant="ghost"
        color="neutral"
        block
        size="xl"
        :label="$t('form.cancel')"
        :disabled="answering"
        @click="answer(keepPreviousAccount)"
      />
    </template>
  </UDrawer>
</template>
