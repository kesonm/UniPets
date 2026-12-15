<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { Engagement, WalletSummary } from '../../../../src/h5/business'
import type { H5Creator } from '../../../../src/h5/types'
import { api, user, confirm, go, toast } from '../../lib/client'
import { pageLoad, submitAction } from '../../lib/page'
import { statusName } from '../../lib/cart'
import { cancelActivitySignup, formatActivityDeadline, formatActivityFee, formatActivityRange } from '../../lib/activities'
import type { TravelReservation } from '../../lib/travel'
import TravelBookingHistory from '../../components/TravelBookingHistory.vue'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'

interface Course {
  id: string
  taskId: string
  petId: string | null
  petName: string | null
  title: string
  provider: string | null
  total: number
  completed: number
  available: number
}
interface History {
  bookings: TravelReservation[]
  courses: Course[]
  meetups: { id: string; title: string; venue: string; startsAt: string; isOwner: number }[]
  activities: {
    id: string; title: string; provider: string | null; venue: string; startsAt: string; endsAt: string
    petName: string; checkinCode: string; paidCents: number; available: number
  }[]
  engagements: Array<Engagement & { available: number }>
  hasMore: boolean
}
function emptyHistory(): History {
  return { bookings: [], courses: [], meetups: [], activities: [], engagements: [], hasMore: false }
}
const records = ref<History>(emptyHistory())
const wallet = ref<WalletSummary>()
const creator = ref<H5Creator | null>(null)
const page = ref(1)
let request = 0
const titles = {
  all: '我的报名',
  appointments: '预约记录',
  assets: '资产中心',
  learning: '我的课程',
  creator: '达人权益',
  charity: '公益记录',
} as const
const panel = ref<keyof typeof titles>('all')
const recordsPanel = computed(() => panel.value !== 'assets' && panel.value !== 'creator')
const empty = computed(() => {
  const { bookings, courses, meetups, activities, engagements } = records.value
  return !bookings.length && !courses.length && !meetups.length && !activities.length && !engagements.length
})
onLoad((query) => {
  const value = query?.panel || ''
  if (Object.prototype.hasOwnProperty.call(titles, value)) panel.value = value as keyof typeof titles
  uni.setNavigationBarTitle({ title: titles[panel.value] })
})
function readHistory(pageNumber: number) {
  return api<History>('/h5/participation-history?panel=' + panel.value + '&page=' + pageNumber)
}

async function load() {
  const owner = user.value?.id
  const current = ++request
  if (!owner) return
  if (recordsPanel.value) {
    const result = await readHistory(1)
    if (current !== request || owner !== user.value?.id) return
    records.value = result
    page.value = 1
  } else if (panel.value === 'creator') {
    const result = await api<{ creator: H5Creator | null }>('/h5/creator-account')
    if (current === request && owner === user.value?.id) creator.value = result.creator
  }
  if (panel.value === 'all' || panel.value === 'assets') {
    const result = await api<WalletSummary>('/h5/wallet')
    if (current === request && owner === user.value?.id) wallet.value = result
  }
}
const { run, busy, error: actionError } = submitAction()
const { loading, error, refresh } = pageLoad(load, () => {
  request++
  records.value = emptyHistory()
  actionError.value = ''
  wallet.value = undefined
  creator.value = null
})
function loadMore() {
  if (!records.value.hasMore || loading.value) return
  return run(async () => {
    const current = request
    const result = await readHistory(page.value + 1)
    if (current !== request) return
    records.value.activities.push(...result.activities)
    records.value.courses.push(...result.courses)
    records.value.meetups.push(...result.meetups)
    records.value.bookings.push(...result.bookings)
    records.value.engagements.push(...result.engagements)
    records.value.hasMore = result.hasMore
    page.value++
  })
}
function openCourse(course: Course) {
  if (!course.available) return
  go('education-task', { id: course.taskId, ...(course.petId ? { petId: course.petId } : {}) })
}
function cancelled(id: string) {
  const record = records.value.bookings.find(item => item.id === id)
  if (record) record.status = 'cancelled'
}
function cancelOfflineActivity(id: string) {
  return run(async () => {
    const owner = user.value?.id
    if (!owner || !await confirm('取消报名', '确定取消这场活动的报名？')) return
    if (owner !== user.value?.id) return
    const { refund } = await cancelActivitySignup(id)
    toast(refund ? '已取消，已申请原路退款' : '报名已取消')
    await load()
  })
}
function change(id: string, action: 'cancel' | 'check-in') {
  return run(async () => {
    if (action === 'cancel' && !(await confirm('取消参与', '确认取消这条记录？'))) return
    await api('/h5/engagements/' + id, 'PUT', { action })
    await load()
    toast('记录已更新')
  })
}
</script>
<template>
  <view class="screen">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <view v-if="panel === 'creator' && creator" class="card">
        <text class="heading">{{ creator.name }}</text>
        <text class="body">{{ creator.bio }}</text>
        <button class="text-button" @tap="go('social', { creator: creator.id })">查看达人主页</button>
      </view>
      <view v-else-if="panel === 'creator' && !loading && !error" class="card empty-card">你的账号尚未开通达人主页</view>
      <view v-if="panel === 'all' && (records.activities.length || empty)" class="spread section-head">
        <text class="heading">同城活动与演出</text>
        <button class="text-button" @tap="go('activities')">逛同城活动 ›</button>
      </view>
      <view
        v-for="act in records.activities"
        :key="act.id"
        class="card"
        @tap="act.available && go('activity-detail', { id: act.id })"
      >
        <text class="sub">{{ act.provider || '线下活动' }} · {{ formatActivityFee(act.paidCents) }}</text>
        <text class="heading">{{ act.title }}</text>
        <text class="sub">时间 {{ formatActivityRange(act.startsAt, act.endsAt) }}</text>
        <text class="sub">场地 {{ act.venue }}</text>
        <text v-if="act.petName" class="sub">携宠 {{ act.petName }}</text>
        <view v-if="!act.available" class="spread">
          <text class="sub">活动已下架</text>
          <button v-if="Date.parse(act.startsAt) > Date.now()" class="small" :disabled="busy" @tap.stop="cancelOfflineActivity(act.id)">取消报名</button>
        </view>
        <text v-else-if="act.checkinCode" class="sub" user-select>入场核销码 {{ act.checkinCode }}</text>
      </view>
      <view v-if="records.meetups.length" class="spread section-head">
        <text class="heading">宠友拼玩</text>
        <button class="text-button" @tap="go('meetups')">更多拼玩 ›</button>
      </view>
      <view v-for="meetup in records.meetups" :key="meetup.id" class="card" @tap="go('meetups', { id: meetup.id })">
        <text class="sub">{{ meetup.isOwner ? '我发起的' : '我参加的' }} · {{ formatActivityDeadline(meetup.startsAt) }}</text>
        <text class="heading">{{ meetup.title }} ›</text>
        <text class="sub">{{ meetup.venue }}</text>
      </view>
      <text v-if="records.courses.length && panel === 'all'" class="heading section-head">我的课程</text>
      <view v-for="course in records.courses" :key="course.id" class="card" @tap="openCourse(course)">
        <text class="sub">{{ course.petName || '宠主课程' }}{{ course.provider ? ' · ' + course.provider : '' }}</text>
        <text class="heading">{{ course.title }}</text>
        <view class="spread">
          <text class="sub">已完成 {{ course.completed }} / {{ course.total }} 项学习任务</text>
          <text class="course-action">{{ !course.available ? '课程已下架' : course.total > 0 && course.completed >= course.total ? '查看结业证书 ›' : '继续学习 ›' }}</text>
        </view>
      </view>
      <view v-if="records.bookings.length" class="card">
        <text class="heading">酒店与托运预约</text>
        <TravelBookingHistory :records="records.bookings" @cancelled="cancelled" @refresh="refresh" />
      </view>
      <view v-if="recordsPanel && !loading && !error && empty" class="card empty-card">暂无相关记录</view>
      <text v-if="records.engagements.length && panel === 'all'" class="heading section-head">其他参与记录</text>
      <view v-for="i in records.engagements" :key="i.id" class="card">
        <text class="sub">{{ statusName[i.status] }} · {{ i.provider }}</text>
        <text class="heading">{{ i.title }}</text>
        <text v-if="i.petName" class="sub">{{ i.petName }}</text>
        <text v-if="i.note" class="body">{{ i.note }}</text>
        <text v-if="!i.available" class="sub">项目已下架</text>
        <text class="sub" user-select>编号 {{ i.id }}</text>
        <view class="actions">
          <button
            v-if="i.available && i.kind !== 'group'"
            class="small"
            @tap="go('directory', { module: i.module, id: i.itemId })"
          >查看详情</button>
          <button
            v-if="i.kind === 'group' && i.status === 'joined'"
            class="small"
            @tap="go('social', { group: i.itemId })"
          >
            群聊
          </button>
          <button
            v-if="i.module === 'education' && i.kind === 'enrollment' && i.status !== 'cancelled'"
            class="small"
            :disabled="busy || !!i.checkedInAt"
            @tap="change(i.id, 'check-in')"
          >
            {{ i.checkedInAt ? '已打卡' : '打卡' }}
          </button>
          <button
            v-if="i.status !== 'cancelled' && i.status !== 'completed' && !i.checkedInAt"
            class="small"
            :disabled="busy"
            @tap="change(i.id, 'cancel')"
          >
            取消参与
          </button>
        </view>
      </view>
      <button v-if="records.hasMore" class="small" :disabled="loading || busy" @tap="loadMore">加载更多记录</button>
      <view v-if="wallet" class="sheet">
        <text class="heading">数字永生积分与云上游戏币</text>
        <text>积分 {{ wallet.balances.points }}　·　游戏币 {{ wallet.balances.coins }}</text>
        <text v-for="e in wallet.entries" :key="e.id" class="line">{{ e.label }}　{{ e.quantity }}</text>
      </view>
    </template>
  </view>
</template>

<style scoped>
.section-head { margin: 10px 0; }
.section-head .heading { margin: 0; }
.card .heading { margin: 5px 0; font-size: 16px; }
.course-action { color: var(--accent-strong); font-size: 12px; font-weight: 700; }
</style>
