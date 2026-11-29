<script setup lang="ts">
// PROTOTYPE, throw away. The sheets every variant shares: a confirmation (red only for what
// can't be undone) and the link of an Invitation just made, shown this once: the server keeps
// only its hash, so Replace is how an Admin gets a link again.
const { sheets } = usePrototypeSheets();
const toast = useToast();

const confirmOpen = computed({
  get: () => sheets.confirm !== null,
  set: (open) => {
    if (!open) sheets.confirm = null;
  },
});
const linkOpen = computed({
  get: () => sheets.link !== null,
  set: (open) => {
    if (!open) sheets.link = null;
  },
});

function run(): void {
  const confirm = sheets.confirm;
  sheets.confirm = null;
  confirm?.run();
}

async function copy(link: string): Promise<void> {
  await navigator.clipboard.writeText(link).catch(() => {});
  toast.add({ title: 'Link copied', icon: 'i-lucide-check' });
}
</script>

<template>
  <UDrawer
    v-model:open="confirmOpen"
    :title="sheets.confirm?.title"
    :description="sheets.confirm?.description"
    :ui="{ description: 'text-pretty', footer: 'pb-2' }"
  >
    <template v-if="sheets.confirm?.note || sheets.confirm?.blocked" #body>
      <AttentionNote v-if="sheets.confirm?.blocked" icon="i-lucide-lock">
        {{ sheets.confirm.blocked }}
      </AttentionNote>
      <AttentionNote v-else-if="sheets.confirm?.note" icon="i-lucide-cloud-off">
        {{ sheets.confirm.note }}
      </AttentionNote>
    </template>
    <template #footer>
      <UButton
        v-if="!sheets.confirm?.blocked"
        :color="sheets.confirm?.danger ? 'error' : 'primary'"
        block
        size="xl"
        :label="sheets.confirm?.label"
        @click="run"
      />
      <UButton variant="ghost" color="neutral" block label="Cancel" @click="sheets.confirm = null" />
    </template>
  </UDrawer>

  <UDrawer
    v-model:open="linkOpen"
    :title="`Invitation for ${sheets.link?.name ?? ''}`"
    :description="
      sheets.link?.email
        ? `Send this link to ${sheets.link.name}. Signing in as ${sheets.link.email} joins the Trip; anyone else who opens it sees the Trip read-only, as ${sheets.link.name}.`
        : `Send this link to ${sheets.link?.name}. It shows the Trip read-only, as ${sheets.link?.name}. Add an email to let them join.`
    "
    :ui="{ header: 'text-center', description: 'text-balance' }"
  >
    <template v-if="sheets.link" #body>
      <div class="space-y-4">
        <figure class="mx-auto w-full max-w-52">
          <QrCode :text="sheets.link.link" label="QR code" class="block w-full ring-1 ring-default" />
        </figure>
        <div
          class="flex items-center gap-2 rounded-xl bg-elevated py-1 ps-3.5 pe-1 ring-1 ring-default ring-inset"
        >
          <UIcon name="i-lucide-link" class="size-4 shrink-0 text-dimmed" />
          <span class="min-w-0 flex-1 truncate text-sm text-toned">
            {{ sheets.link.link.replace(/^https?:\/\//, '') }}
          </span>
          <UButton variant="ghost" icon="i-lucide-copy" label="Copy" @click="copy(sheets.link.link)" />
        </div>
        <AttentionNote icon="i-lucide-eye-off">
          This link shows only now. To send it again later, use Replace link, which also stops this one.
        </AttentionNote>
      </div>
    </template>
    <template #footer>
      <UButton block size="xl" icon="i-lucide-share-2" label="Share link" @click="copy(sheets.link?.link ?? '')" />
      <UButton color="neutral" variant="soft" block size="xl" label="Done" @click="sheets.link = null" />
    </template>
  </UDrawer>
</template>
