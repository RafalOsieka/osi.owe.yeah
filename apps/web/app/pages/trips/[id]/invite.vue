<script setup lang="ts">
import {
  invitationEmailSchema,
  newInvitationSchema,
  participantNameSchema,
} from '@osi/owe-yeah-domain';
import type { InvitationRequest } from '@osi/owe-yeah-domain';
import type { FormError } from '@nuxt/ui';
import { v7 as uuidv7 } from 'uuid';

// Invite (#315 B-08), for Admins: from the Trip tab or the People page it names someone new,
// whom the Invitation adds to the Trip at once; from a Participant's row or page (`?for=<id>`)
// it is for that Participant without an Account, and asks only for the email. The email is
// optional; the help under it says what each choice does. Online only, never queued: offline
// it is disabled, saying it needs a connection. The new link then shows once
// (`InvitationLinkSheet`), and closing it returns to where Invite was opened, where the device
// has pulled the new Participant meanwhile.
definePageMeta({ viewTransition: { toTypes: ['forward'], fromTypes: ['back'] } });

const { trip, sync } = useOpenTrip();
const { t } = useI18n();
const toast = useToast();
const back = useBack();
const online = useOnline();
const route = useRoute();

// The Participant without an Account it is for, when opened for one.
const invited = computed(() =>
  trip.value.participants.find(
    ({ id }) =>
      id === route.query.for &&
      !trip.value.accounts.some(({ participantId }) => participantId === id),
  ),
);
// Opened for a Participant the Trip no longer has, or who has an Account by now: back to People.
watch(
  invited,
  (now) => {
    if (route.query.for && !now) {
      void back(`/trips/${trip.value.id}/people`);
    }
  },
  { immediate: true },
);
const parent = computed(() =>
  invited.value ? `/trips/${trip.value.id}/people` : `/trips/${trip.value.id}/settings`,
);
const title = computed(() =>
  invited.value ? t('invite.titleFor', { name: invited.value.name }) : t('invite.title'),
);
const state = reactive({ name: '', email: '' });
// Made once, so a retry after a lost answer names the same Participant, not a second one.
const participantId = uuidv7();
const sending = ref(false);
// The new Invitation's link, its Participant's name and its email, while its sheet shows.
const created = ref<{ name: string; link: string; email: string | null } | null>(null);
const linkOpen = ref(false);
watch(linkOpen, (open) => {
  if (!open) {
    void back(parent.value);
  }
});

function validate(form: Partial<typeof state>): Array<FormError> {
  const errors: Array<FormError> = [];
  if (!invited.value && !participantNameSchema.safeParse(form.name).success) {
    errors.push({ name: 'name', message: t('participants.nameInvalid') });
  }
  if (form.email?.trim() && !invitationEmailSchema.safeParse(form.email).success) {
    errors.push({ name: 'email', message: t('invite.emailInvalid') });
  }
  return errors;
}

async function invite(): Promise<void> {
  if (sending.value || !online.value) {
    return;
  }
  const email = state.email.trim() ? invitationEmailSchema.parse(state.email) : null;
  const name = invited.value?.name ?? participantNameSchema.parse(state.name);
  const request: InvitationRequest = {
    participant: invited.value
      ? { kind: 'existing', id: invited.value.id }
      : { kind: 'new', id: participantId, name },
    email,
  };
  sending.value = true;
  try {
    const link = invitationLink(
      newInvitationSchema.parse(
        await syncApi(`/api/trips/${trip.value.id}/invitations`, { method: 'POST', body: request }),
      ),
    );
    created.value = { name, link, email };
    linkOpen.value = true;
    void sync();
  } catch {
    toast.add({ title: t('invite.failed'), color: 'error' });
  } finally {
    sending.value = false;
  }
}

useHead({ title });
</script>

<template>
  <NuxtLayout name="form" :title="title" :parent="parent" close>
    <UForm
      id="invite"
      :state="state"
      :validate="validate"
      class="card space-y-4 p-4"
      @submit="invite"
    >
      <UFormField
        v-if="!invited"
        name="name"
        :label="$t('invite.name')"
        :help="$t('invite.nameHelp')"
      >
        <UInput
          v-model="state.name"
          :placeholder="$t('participants.namePlaceholder')"
          enterkeyhint="next"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="email"
        :label="$t('invite.email')"
        :help="state.email.trim() ? $t('invite.emailHelp') : $t('invite.noEmailHelp')"
      >
        <UInput
          v-model="state.email"
          type="email"
          inputmode="email"
          autocomplete="off"
          :placeholder="$t('invite.emailPlaceholder')"
          enterkeyhint="done"
          class="w-full"
        />
      </UFormField>
    </UForm>

    <template #action>
      <AttentionNote v-if="!online" icon="i-lucide-wifi-off" class="mb-3">
        {{ $t('invite.offline') }}
      </AttentionNote>
      <UButton
        type="submit"
        form="invite"
        block
        size="xl"
        icon="i-lucide-send"
        :loading="sending"
        :disabled="!online || (!invited && state.name.trim() === '')"
        :label="$t('invite.create')"
      />
    </template>

    <InvitationLinkSheet
      v-if="created"
      v-model:open="linkOpen"
      :name="created.name"
      :link="created.link"
      :email="created.email"
    />
  </NuxtLayout>
</template>
