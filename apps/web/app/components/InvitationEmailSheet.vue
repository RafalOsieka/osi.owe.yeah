<script setup lang="ts">
import { invitationEmailSchema } from '@osi/owe-yeah-domain';
import type { FormError } from '@nuxt/ui';

// Adding or changing the email an Invitation names, from a person's page: the link stays the
// same. Opens with the current email (`email`); an empty field takes the email off. `save` gets
// the checked email, or `null` for none.
const { email } = defineProps<{ email: string | null }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ save: [email: string | null] }>();

const { t } = useI18n();
const state = reactive({ email: '' });
watch(open, (now) => {
  if (now) {
    state.email = email ?? '';
  }
});

function validate(form: Partial<typeof state>): Array<FormError> {
  return form.email?.trim() && !invitationEmailSchema.safeParse(form.email).success
    ? [{ name: 'email', message: t('invite.emailInvalid') }]
    : [];
}

function save(): void {
  emit('save', state.email.trim() ? invitationEmailSchema.parse(state.email) : null);
}
</script>

<template>
  <UDrawer
    v-model:open="open"
    :title="email ? $t('people.invitation.changeEmail') : $t('people.invitation.addEmail')"
    :description="$t('people.invitation.emailKeepsLink')"
  >
    <template #body>
      <UForm id="invitation-email" :state="state" :validate="validate" @submit="save">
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
    </template>
    <template #footer>
      <UButton
        type="submit"
        form="invitation-email"
        block
        size="xl"
        icon="i-lucide-check"
        :label="$t('people.invitation.saveEmail')"
      />
      <UButton
        variant="ghost"
        color="neutral"
        block
        :label="$t('form.cancel')"
        @click="open = false"
      />
    </template>
  </UDrawer>
</template>
