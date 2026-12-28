<script setup lang="ts">
// The link of an Invitation just made, shown this once: the server keeps only its token's
// hash, so Replace link is how an Admin gets one again, which the sheet says. It passes the link
// on by a QR code made on this device, the share sheet, or copying it, which the sheet shows
// shortened; centred, header to note, around the code. Done closes it.
const open = defineModel<boolean>('open', { required: true });
const { name, link, email } = defineProps<{
  /** The name of the Participant the Invitation is for. */
  name: string;
  link: string;
  /** The email whose Account joins as them; `null` for a link that only shows the Trip. */
  email: string | null;
}>();

const { t } = useI18n();
const toast = useToast();
const canShare = 'share' in navigator;

// The link without its scheme, e.g. "oweyeah.app/invitations/0193…", ellipsed by the layout.
const shownLink = computed(() => link.replace(/^https?:\/\//, ''));

async function share(): Promise<void> {
  try {
    await navigator.share({ title: t('invitationLink.title', { name }), url: link });
  } catch (error) {
    // Closed without sharing; anything else, e.g. a refused share, falls back to copying.
    if (error instanceof DOMException && error.name === 'AbortError') {
      return;
    }
    await copy();
  }
}

// The clipboard may be refused, e.g. while the page isn't focused: then the user hears it.
async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(link);
    toast.add({ title: t('invitationLink.copied'), icon: 'i-lucide-check' });
  } catch {
    toast.add({ title: t('invitationLink.copyFailed'), color: 'error' });
  }
}
</script>

<template>
  <UDrawer
    v-model:open="open"
    :title="$t('invitationLink.title', { name })"
    :description="
      email
        ? $t('invitationLink.help', { name, email })
        : $t('invitationLink.helpWithoutEmail', { name })
    "
    :ui="{ header: 'text-center', description: 'text-balance' }"
  >
    <template #body>
      <div class="space-y-4">
        <!-- Framed the same in both color modes: a white plate holding the code. -->
        <figure class="mx-auto w-full max-w-52">
          <QrCode
            :text="link"
            :label="$t('invitationLink.qr')"
            class="block w-full ring-1 ring-default"
          />
        </figure>
        <div
          class="flex items-center gap-2 rounded-xl bg-elevated py-1 ps-3.5 pe-1 ring-1 ring-default ring-inset"
        >
          <UIcon name="i-lucide-link" class="size-4 shrink-0 text-dimmed" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate text-sm text-toned">{{ shownLink }}</span>
          <UButton
            variant="ghost"
            icon="i-lucide-copy"
            :label="$t('invitationLink.copyShort')"
            :aria-label="$t('invitationLink.copy')"
            @click="copy"
          />
        </div>
        <AttentionNote icon="i-lucide-eye-off">{{ $t('invitationLink.once') }}</AttentionNote>
      </div>
    </template>
    <template #footer>
      <UButton
        v-if="canShare"
        block
        size="xl"
        icon="i-lucide-share-2"
        :label="$t('invitationLink.share')"
        @click="share"
      />
      <UButton
        color="neutral"
        variant="soft"
        block
        size="xl"
        :label="$t('form.done')"
        @click="open = false"
      />
    </template>
  </UDrawer>
</template>
