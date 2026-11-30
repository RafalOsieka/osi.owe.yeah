<script setup lang="ts">
import {
  invitationResponseSchema,
  invitationTokenSchema,
  joinResponseSchema,
  type InvitationResponse,
} from '@osi/owe-yeah-domain';
import type { AvatarColor } from '~/utils/avatar';

// An Invitation's link (`/invitations/:id#<token>`), the one page a signed-out device opens
// without the sign-in screen (#317 A-04). It asks the server for the Invitation with the
// token from the fragment, which reaches no server log. Signed out, it shows the Trip, whom the
// Invitation is for, and a card to join as them by signing in with its email, which returns
// here with the token kept (`useSignIn`). Signed in, it joins, and the Trip opens; an Account
// in the Trip already opens it as itself. Signed in with another email, it stays, saying so.
// Under the card, "Continue without an account" (or, signed in, "Continue read-only") opens the
// Trip read-only as the Invitation's Participant (#311). A sign-in the server refused shows why
// in the page's place, with the way back to it and, first, the read-only view. An Invitation
// that doesn't work shows one neutral screen whatever the reason (S-07); offline, the page says
// it needs a connection, and any other failure offers to try again.
const route = useRoute();
const { t } = useI18n();
const { status, refusal, account, providers, dismissRefusal } = useSignIn();
const online = useOnline();

const id = String(route.params.id);
const token = computed(() => invitationTokenSchema.safeParse(route.hash.slice(1)).data ?? null);
const refused = computed(() => (refusal.value?.refused === 'rateLimited' ? null : refusal.value));

/** What the page shows. `otherEmail`: signed in with an email the Invitation isn't for. */
type Shown =
  | { is: 'loading' | 'offline' | 'dead' | 'failed' }
  | { is: 'invitation'; invitation: InvitationResponse; otherEmail: boolean };

const shown = ref<Shown>({ is: 'loading' });

// Each load that started, so an answer to an older one, e.g. from before signing in, is dropped.
let loads = 0;

async function load(): Promise<void> {
  const current = ++loads;
  const show = (next: Shown) => {
    if (current === loads) shown.value = next;
  };
  if (!online.value) return show({ is: 'offline' });
  // A refusal's fragment holds no token until the one the sign-in started with is back.
  if (!token.value) return show({ is: refusal.value ? 'loading' : 'dead' });
  if (status.value === 'checking') return show({ is: 'loading' });
  show({ is: 'loading' });

  const asked = await askInvitation(`/api/invitations/${id}`, token.value);
  const invitation = asked?.ok && invitationResponseSchema.safeParse(asked._data).data;
  if (!invitation) return show({ is: invitationFailure(asked?.ok ? { status: 500 } : asked) });
  if (status.value !== 'signedIn') return show({ is: 'invitation', invitation, otherEmail: false });

  const joining = await askInvitation(`/api/invitations/${id}/join`, token.value, 'POST');
  const joined = joining?.ok && joinResponseSchema.safeParse(joining._data).data;
  if (joined) {
    if (current !== loads) return;
    endReadOnlyView();
    await navigateTo(`/trips/${joined.tripId}`, { replace: true });
    return;
  }
  // Signed in with another email, or a session the server no longer has.
  if (joining?.status === 403 || joining?.status === 401) {
    return show({ is: 'invitation', invitation, otherEmail: joining.status === 403 });
  }
  show({ is: invitationFailure(joining?.ok ? { status: 500 } : joining) });
}

watch([online, token, status], load, { immediate: true });

/** Opens the Invitation's Trip read-only, in this tab only, so Back returns here. */
async function continueReadOnly(): Promise<void> {
  if (shown.value.is !== 'invitation' || !token.value) return;
  const tripId = shown.value.invitation.trip.id;
  startReadOnlyView({ invitationId: id, token: token.value, tripId });
  // From the refused sign-in screen too, which Back to this page no longer shows.
  dismissRefusal();
  await navigateTo(`/trips/${tripId}`);
}
// What the refused sign-in screen offers instead, once the Invitation is known.
const readOnlyOffer = computed(() =>
  shown.value.is === 'invitation'
    ? { tripName: shown.value.invitation.trip.name, name: shown.value.invitation.you.name }
    : null,
);

const you = computed(() => (shown.value.is === 'invitation' ? shown.value.invitation.you : null));
// The first faces of the Trip, the Invitation's Participant always among them.
const faces = computed(() => {
  if (shown.value.is !== 'invitation') return [];
  const { participants, you } = shown.value.invitation;
  const first = participants.slice(0, 5);
  return first.some(({ id }) => id === you.id) ? first : [...first.slice(0, 4), you];
});
// Tinted as in the Trip, as far as its live Participants tell.
const colors = computed(() =>
  shown.value.is === 'invitation'
    ? participantAvatarColors({ ...shown.value.invitation, removedParticipants: [] })
    : new Map<string, AvatarColor>(),
);
useHead({ title: () => t('invitation.title') });
</script>

<template>
  <SignInScreen v-if="refused" :read-only="readOnlyOffer" @continue-read-only="continueReadOnly" />
  <NuxtLayout v-else name="default">
    <UEmpty
      v-if="shown.is === 'offline'"
      icon="i-lucide-wifi-off"
      :title="$t('invitation.offline')"
      :description="$t('invitation.offlineHelp')"
    />
    <UEmpty
      v-else-if="shown.is === 'dead'"
      icon="i-lucide-link-2-off"
      :title="$t('invitation.dead')"
      :description="$t('invitation.deadHelp')"
      :actions="[
        {
          label: status === 'signedOut' ? $t('invitation.signIn') : $t('myTrips.title'),
          to: '/',
          color: 'neutral',
          variant: 'outline',
        },
      ]"
    />
    <UEmpty
      v-else-if="shown.is === 'failed'"
      icon="i-lucide-cloud-off"
      :title="$t('invitation.loadFailed')"
      :actions="[
        { label: $t('invitation.tryAgain'), color: 'neutral', variant: 'outline', onClick: load },
      ]"
    />
    <template v-else-if="shown.is === 'invitation' && you">
      <div class="flex flex-col items-center pt-4 text-center">
        <span
          class="grid size-16 place-items-center rounded-2xl bg-primary/10 text-2xl font-semibold text-primary"
          aria-hidden="true"
        >
          {{ [...shown.invitation.trip.name][0] }}
        </span>
        <p class="mt-4 text-sm font-medium text-muted">{{ $t('invitation.title') }}</p>
        <h1 class="text-3xl font-semibold tracking-tight text-balance text-highlighted">
          {{ shown.invitation.trip.name }}
        </h1>
        <p class="mt-1.5 text-lg text-default">
          {{ $t('invitation.invitedAs', { name: you.name }) }}
        </p>
        <div class="mt-4 flex" aria-hidden="true">
          <ParticipantAvatar
            v-for="(face, index) in faces"
            :key="face.id"
            :participant="face"
            :color="colors.get(face.id)"
            size="md"
            class="ring-2"
            :class="[index > 0 && '-ms-2', face.id === you.id ? 'ring-primary' : 'ring-(--ui-bg)']"
          />
        </div>
      </div>

      <section class="card mt-8 p-4" aria-labelledby="join-heading">
        <template v-if="shown.invitation.email">
          <h2 id="join-heading" class="font-semibold text-highlighted">
            {{ $t('invitation.joinAs', { name: you.name }) }}
          </h2>
          <i18n-t
            keypath="invitation.signInWith"
            tag="p"
            scope="global"
            class="mt-1 mb-4 text-sm text-muted"
          >
            <template #email>
              <span class="font-medium wrap-break-word text-highlighted">
                {{ shown.invitation.email }}
              </span>
            </template>
            <template #name>{{ you.name }}</template>
          </i18n-t>
          <AttentionNote v-if="shown.otherEmail" icon="i-lucide-mail-x">
            {{
              account
                ? $t('invitation.otherEmail', { email: account.email })
                : $t('invitation.otherEmailUnknown')
            }}
          </AttentionNote>
          <template v-else>
            <AttentionNote
              v-if="refusal?.refused === 'rateLimited'"
              icon="i-lucide-hourglass"
              class="mb-3"
            >
              {{ $t('signIn.rateLimited') }}
            </AttentionNote>
            <div class="space-y-2.5">
              <ProviderButton v-for="provider in providers" :key="provider" :provider />
            </div>
          </template>
        </template>
        <p v-else id="join-heading" class="text-sm text-muted">
          {{ $t('invitation.withoutEmail') }}
        </p>
      </section>

      <div class="my-6 flex items-center gap-3 text-sm text-muted" aria-hidden="true">
        <span class="h-px flex-1 bg-(--ui-border)" />
        {{ $t('invitation.or') }}
        <span class="h-px flex-1 bg-(--ui-border)" />
      </div>
      <UButton
        :label="
          status === 'signedIn'
            ? $t('invitation.continueReadOnly')
            : $t('invitation.continueWithout')
        "
        icon="i-lucide-eye"
        color="neutral"
        variant="outline"
        size="xl"
        block
        aria-describedby="read-only-help"
        class="h-13 justify-center bg-default font-semibold"
        @click="continueReadOnly"
      />
      <p id="read-only-help" class="mt-2 text-center text-sm text-balance text-muted">
        {{ $t('invitation.readOnlyHelp', { name: you.name }) }}
      </p>

      <p v-if="shown.invitation.email" class="mt-auto pt-8 text-center text-sm text-muted">
        {{ $t('invitation.emailAdded') }}
        <NuxtLink to="/privacy" class="underline underline-offset-2">
          {{ $t('invitation.privacy') }}
        </NuxtLink>
      </p>
    </template>
    <div v-else class="flex flex-1 items-center justify-center">
      <UIcon
        name="i-lucide-loader-circle"
        class="size-6 animate-spin text-muted"
        :aria-label="$t('invitation.loading')"
      />
    </div>
  </NuxtLayout>
</template>
