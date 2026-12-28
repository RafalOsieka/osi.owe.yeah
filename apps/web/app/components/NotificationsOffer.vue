<script setup lang="ts">
import type { BrowserSubscription } from '~/sync/db';

// The explanation before the browser's permission prompt (#41): what notifications tell (the
// page's header says they are for this Trip, on this device). "Turn on Notifications" asks the browser and
// gives its subscription. Where the browser can't ask, it says why instead: blocked, with
// neutral steps to unblock first (where the setting is, labelled by platform: the browser, the
// installed app on Android, on iPhone or iPad), what they tell under them, and "Check again",
// which asks once more; iOS outside the installed app; or no web push.
const emit = defineEmits<{ subscribed: [subscription: BrowserSubscription] }>();

const { support, subscribe } = usePushNotifications();
// Where the notification setting is, by platform.
const places = ['inBrowser', 'inAndroidApp', 'inAppleApp'] as const;
const asking = ref(false);
const failed = ref(false);
// Checked again while still blocked: says so, as the button changes nothing visible.
const stillBlocked = ref(false);

async function turnOn(): Promise<void> {
  const blocked = support.value === 'denied';
  asking.value = true;
  failed.value = false;
  stillBlocked.value = false;
  const result = await subscribe();
  asking.value = false;
  if (result.status === 'subscribed') {
    emit('subscribed', result.subscription);
  } else {
    failed.value = result.status === 'failed';
  }
  stillBlocked.value = blocked && result.status === 'denied';
}
</script>

<template>
  <div class="space-y-4">
    <!-- Blocked, the way out comes first, right under the page's header, which already says
         they're blocked; what they tell follows, quieter, under a divider as wide as the card. -->
    <section v-if="support === 'denied'" aria-labelledby="unblock-heading" class="text-sm">
      <h2 id="unblock-heading" class="font-semibold text-highlighted">
        {{ $t('notifications.unblock') }}
      </h2>
      <ol class="mt-2 list-decimal space-y-2 ps-5 text-toned marker:text-muted">
        <li>
          {{ $t('notifications.blockedStep1') }}
          <ul class="mt-2 space-y-3">
            <li v-for="where in places" :key="where">
              <span class="block font-medium text-highlighted">
                {{ $t(`notifications.${where}.label`) }}
              </span>
              <i18n-t :keypath="`notifications.${where}.how`" tag="span" scope="global">
                <template #icon>
                  <UIcon
                    name="i-lucide-sliders-horizontal"
                    class="inline-block size-4 align-[-0.1875em]"
                    role="img"
                    :aria-label="$t('notifications.siteIcon')"
                  />
                </template>
              </i18n-t>
            </li>
          </ul>
        </li>
        <li>{{ $t('notifications.blockedStep2') }}</li>
        <li>{{ $t('notifications.blockedStep3') }}</li>
      </ol>
    </section>
    <p
      class="text-sm"
      :class="
        support === 'denied' ? '-mx-4 border-t border-default px-4 pt-4 text-muted' : 'text-toned'
      "
    >
      {{ $t('notifications.what') }}
    </p>
    <UAlert
      v-if="support === 'homeScreen'"
      color="neutral"
      variant="subtle"
      icon="i-lucide-smartphone"
      :title="$t('notifications.homeScreen')"
      :description="$t('notifications.homeScreenHelp')"
    />
    <UAlert
      v-else-if="support === 'unsupported'"
      color="neutral"
      variant="subtle"
      icon="i-lucide-bell-off"
      :title="$t('notifications.unsupported')"
    />
    <p v-if="stillBlocked" role="status" class="text-sm text-muted">
      {{ $t('notifications.stillBlocked') }}
    </p>
    <UAlert
      v-if="failed"
      color="error"
      variant="subtle"
      icon="i-lucide-cloud-off"
      :title="$t('notifications.failed')"
    />

    <div class="flex flex-col gap-2">
      <UButton
        v-if="support === 'available'"
        block
        size="xl"
        :label="$t('notifications.turnOn')"
        :loading="asking"
        @click="turnOn"
      />
      <UButton
        v-else-if="support === 'denied'"
        block
        size="xl"
        color="neutral"
        variant="outline"
        icon="i-lucide-refresh-cw"
        :label="$t('notifications.checkAgain')"
        :loading="asking"
        @click="turnOn"
      />
    </div>
  </div>
</template>
