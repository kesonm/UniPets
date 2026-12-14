<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { onShareAppMessage, onShareTimeline, onLoad } from '@dcloudio/uni-app'
import { ref, computed } from 'vue'
import {
  activityPublisherTypes,
  listActivities,
  performanceLabels,
  formatActivityRange,
  formatActivityFee,
  type OfflineActivity,
  type PerformanceType,
} from '../../lib/activities'
import { go } from '../../lib/client'
import { useApprovedPublishers } from '../../lib/qualifications'
import { pageLoad } from '../../lib/page'
import LoadState from '../../components/LoadState.vue'

const category = ref<PerformanceType>('runway')
onLoad((options) => {
  if (options?.category && Object.prototype.hasOwnProperty.call(performanceLabels, options.category))
    category.value = options.category as PerformanceType
})
const activities = ref<OfflineActivity[]>([])
const publishers = useApprovedPublishers()
const organizers = computed(() => publishers.value.filter((p) => activityPublisherTypes.has(p.type)))
let revision = 0
const { loading, error, refresh } = pageLoad(async () => {
  const seq = ++revision
  const all: OfflineActivity[] = []
  for (let page = 1; ; page++) {
    const result = await listActivities({ performance: category.value, page })
    if (seq !== revision) return
    all.push(...result.activities.filter((activity) => activity.performanceType === category.value))
    if (!result.hasMore) break
  }
  activities.value = all
})
function choose(type: PerformanceType) {
  category.value = type
  void refresh()
}
function publish() {
  const choices = organizers.value
  if (!choices.length) return go('qualification')
  uni.showActionSheet({
    itemList: choices.map((p) => p.subjectName || p.name),
    success: ({ tapIndex }) => {
      const grant = choices[tapIndex]
      if (grant) go('activity-edit', { id: grant.id, performance: category.value })
    },
  })
}

const share = publicShare('performances', () => ({
  title: performanceLabels[category.value],
  params: { category: category.value },
}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>
<template>
  <view class="screen">
    <view class="actions">
      <button @tap="publish">主办方发布</button>
      <button @tap="go('activity')">我的报名</button>
      <TimelineShare inline />
    </view>

    <view class="chips">
      <button
        v-for="(label, key) in performanceLabels"
        :key="key"
        :class="['chip', { active: category === key }]"
        @tap="choose(key)"
      >
        {{ label }}
      </button>
    </view>
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="!loading && !error">
      <text v-if="!activities.length" class="empty">暂无{{ performanceLabels[category] }}</text>
      <button
        v-for="event in activities"
        :key="event.id"
        class="card"
        @tap="go('activity-detail', { id: event.id })"
      >
        <text class="heading">{{ event.title }}</text>
        <text class="sub">{{ event.provider }} · {{ event.venue }}</text>
        <text class="line">
          {{ formatActivityRange(event.startsAt, event.endsAt) }} · {{ formatActivityFee(event.priceCents) }}
        </text>
      </button>
    </template>
  </view>
</template>
