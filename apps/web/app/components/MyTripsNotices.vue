<script setup lang="ts">
// The Notices on My Trips, first on it until dismissed: those of the device rather than of a
// Trip. Each says a Trip left this phone as the Account is no longer in it, and how many
// changes made here weren't saved, without saying why (#317 S-06).
const device = useDevice();
const notices = useLiveQuery(() => device.readNotices());
</script>

<template>
  <ul v-if="notices?.length" class="mb-4 space-y-2">
    <NoticeItem
      v-for="notice in notices"
      :key="notice.id"
      @dismiss="device.dismissNotice(notice.id)"
    >
      <p class="text-sm text-default">
        {{
          $t(
            'notices.noLongerInTrip',
            { name: notice.tripName, count: notice.unsaved },
            notice.unsaved,
          )
        }}
      </p>
    </NoticeItem>
  </ul>
</template>
