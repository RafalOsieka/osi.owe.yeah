<script setup lang="ts">
// The install nudge on My Trips, until dismissed for good: installed, the app opens straight
// from the home screen. "Install" opens the browser's own prompt where it has one; iOS Safari
// has none, so the nudge says how to add the app to the Home Screen instead. Dismissing it
// leaves the Install row on the Trip tab (`InstallRow`). A raised card like the Trips under it,
// told apart by its icon and the ✕ beside its title, which keeps the text clear of it.
const DISMISSED_KEY = 'owe-yeah:install-nudge-dismissed';

const { offer, install } = useInstallOffer();
const dismissed = ref(localStorage.getItem(DISMISSED_KEY) === 'true');

function dismiss(): void {
  dismissed.value = true;
  localStorage.setItem(DISMISSED_KEY, 'true');
}
</script>

<template>
  <aside
    v-if="offer && !dismissed"
    aria-labelledby="install-nudge-title"
    class="card flex items-start gap-3 py-3 ps-4 pe-2"
  >
    <UIcon
      name="i-lucide-square-plus"
      class="mt-0.5 size-5 shrink-0 text-primary"
      aria-hidden="true"
    />
    <div class="min-w-0 flex-1">
      <p id="install-nudge-title" class="font-semibold text-highlighted">
        {{ $t('install.title') }}
      </p>
      <template v-if="offer === 'prompt'">
        <p class="mt-0.5 text-sm text-toned">{{ $t('install.why') }}</p>
        <UButton
          icon="i-lucide-download"
          :label="$t('install.action')"
          class="mt-3"
          @click="install"
        />
      </template>
      <InstallSteps v-else class="mt-0.5 text-sm text-toned" />
    </div>
    <UButton
      icon="i-lucide-x"
      color="neutral"
      variant="ghost"
      class="-mt-2.5 shrink-0 text-dimmed"
      :aria-label="$t('form.close')"
      @click="dismiss"
    />
  </aside>
</template>
