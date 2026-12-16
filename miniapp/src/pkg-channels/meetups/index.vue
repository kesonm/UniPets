<script setup lang="ts">
import ContentReport from '../../components/ContentReport.vue'
import { showReviewResult, type SubmissionResult } from '../../lib/community-feedback'
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { newOrderKey } from '../../lib/cart'
import { api, confirm, go, toast, user } from '../../lib/client'
import {
  browseDistrict,
  openMapPicker,
  selectedLocation,
  saveBrowseLocation,
  type MapLocation,
} from '../../lib/location'
import { pageLoad, submitAction } from '../../lib/page'
import { useMenuLayout } from '../../lib/tab-page'
import BrowseLocation from '../../components/BrowseLocation.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'
import UiIcon from '../../components/UiIcon.vue'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'

type Meetup = {
  id: string
  title: string
  venue: string
  host: string
  district: string
  startsAt: string
  capacity: number
  joined: number
  attending: boolean
  isOwner: boolean
  meters: number | null
}

const layout = useMenuLayout()
const endpoint = '/h5/activities/meetups'
const id = ref('')
const items = ref<Meetup[]>([])
const nearest = ref(false)
const compose = ref(false)
let requestId = newOrderKey()
const mine = ref(false)
const participants = ref<{ name: string }[]>([])
const participantNames = computed(() => participants.value.map(person => person.name).join('、'))

const title = ref('')
const venue = ref('')
const day = ref('')
const time = ref('')
const capacity = ref('4')
const place = ref<MapLocation | null>(null)

onLoad(q => {
  id.value = q?.id || ''
  if (q?.compose === '1' && !id.value) compose.value = true
})

let sequence = 0
const { loading, error, refresh } = pageLoad(async () => {
  const version = ++sequence
  const params: string[] = []
  if (id.value) params.push('id=' + encodeURIComponent(id.value))
  else if (mine.value) params.push('mine=1')
  else if (browseDistrict.value) params.push('district=' + encodeURIComponent(browseDistrict.value.id))
  const point = selectedLocation.value?.coordinates
  if (nearest.value && point) params.push('lat=' + point.latitude.toFixed(3), 'lng=' + point.longitude.toFixed(3))
  const result = await api<{ items: Meetup[]; participants: { name: string }[] }>(endpoint + '?' + params.join('&'))
  if (version === sequence) {
    items.value = result.items
    participants.value = result.participants
  }
})

const { run, busy, error: actionError } = submitAction()

function toggleCompose() {
  actionError.value = ''
  compose.value = !compose.value
}

function back() {
  uni.navigateBack({ fail: () => go('activities') })
}

async function changeSort() {
  if (!nearest.value && !selectedLocation.value) {
    await openMapPicker(saveBrowseLocation)
    if (!selectedLocation.value) return
  }
  nearest.value = !nearest.value
  await refresh()
}

function save() {
  return run(async () => {
    if (!day.value || !time.value || !place.value || !title.value.trim() || !venue.value.trim()) {
      throw Error('请填写主题、时间、集合点与详细位置')
    }
    const startsAt = new Date(day.value + 'T' + time.value + ':00+08:00').toISOString()
    const result = await api<SubmissionResult & { id: string }>(endpoint, 'POST', {
      requestId,
      title: title.value.trim(),
      venue: venue.value.trim(),
      startsAt,
      capacity: Number(capacity.value),
      coordinates: place.value.coordinates,
    })
    requestId = newOrderKey()
    if (!showReviewResult(result, true)) {
      toast('拼玩邀约已发布')
      go('meetups', { id: result.id })
    }
    compose.value = false
    title.value = ''
    venue.value = ''
    place.value = null
  })
}

function attend(item: Meetup) {
  if (!user.value) {
    if (!id.value) go('meetups', { id: item.id })
    return toast('请先登录后报名')
  }
  return run(async () => {
    await api(endpoint + '/' + item.id + '/attendance', 'PUT', { active: !item.attending })
    toast(item.attending ? '已退出拼玩' : '加入成功')
    await refresh()
  })
}

function cancel(item: Meetup) {
  return run(async () => {
    if (!(await confirm('取消拼玩', '取消后，所有人的报名将一并撤销。'))) return
    await api(endpoint + '/' + item.id, 'DELETE')
    await refresh()
  })
}

function localTime(iso: string) {
  return new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
}

function changeDistrict() {
  nearest.value = nearest.value && !!selectedLocation.value
  void refresh()
}

function toggleMine() {
  mine.value = !mine.value
  void refresh()
}

const detail = computed(() => items.value.find(row => row.id === id.value))
const canShareTimeline = computed(
  () => !compose.value && !mine.value && !loading.value && !error.value && (!id.value || !!detail.value),
)
const share = publicShare(
  'meetups',
  () => ({
    title: detail.value?.title || '宠友拼玩',
    params: { id: detail.value?.id },
  }),
  { visible: () => !compose.value && !mine.value, timeline: canShareTimeline },
)
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="mp-page" :class="{ writing: compose && user }" :style="layout">
    <!-- 顶部深森绿导航栏 -->
    <view class="mp-header">
      <view class="mp-nav">
        <button class="mp-back" aria-label="返回" @tap="back">
          <view class="mp-chevron" />
        </button>
        <text class="mp-title">{{ id ? '拼玩详情' : compose && user ? '发起拼玩' : '宠友拼玩' }}</text>
        <button v-if="!id && user && !compose" class="mp-mine-pill" @tap="toggleMine">
          {{ mine ? '返回附近' : '我的拼玩' }}
        </button>
      </view>

      <view v-if="!id && !(compose && user)" class="mp-tools">
        <BrowseLocation v-if="!mine" @change="changeDistrict" />
        <button :class="['mp-tool-btn', { active: nearest }]" @tap="changeSort">
          {{ nearest ? '📍 距离优先' : '📍 按距离排序' }}
        </button>
        <button class="mp-tool-btn primary" @tap="toggleCompose">
          {{ compose ? '收起表单' : '＋ 发起拼玩' }}
        </button>
      </view>
    </view>

    <TimelineShare v-if="id && canShareTimeline" />

    <view class="mp-body">
      <LoginCard v-if="!user && (compose || id)" />

      <view v-if="compose && user" class="pub-page">
        <view class="pub-section">
          <view class="pub-head">
            <text class="pub-title">拼玩邀约</text>
            <text class="pub-count">{{ title.length }} / 80</text>
          </view>
          <input v-model="title" class="pub-input" :always-embed="true" maxlength="80"
            placeholder="写个主题，例如周末公园草坪遛狗" />
          <text class="pub-label">集合时间</text>
          <view class="pub-row">
            <picker mode="date" class="pub-col" :value="day" @change="day = $event.detail.value">
              <view class="pub-pick">{{ day || '选择日期' }} <UiIcon name="down" :size="11" /></view>
            </picker>
            <picker mode="time" class="pub-col" :value="time" @change="time = $event.detail.value">
              <view class="pub-pick">{{ time || '选择时间' }} <UiIcon name="down" :size="11" /></view>
            </picker>
          </view>
          <text class="pub-label">人数上限 <text class="pub-note">含自己，2–100 人</text></text>
          <input v-model="capacity" class="pub-input" type="number" :always-embed="true" maxlength="3" placeholder="填写人数" />
        </view>
        <view class="pub-section">
          <view class="pub-head">
            <text class="pub-title">集合地点</text>
            <text class="pub-note">定位用于附近排序</text>
          </view>
          <button class="pub-pick mp-loc-btn" @tap="openMapPicker(p => (place = p), place)">
            <UiIcon name="location" :size="15" />
            <text class="pub-col">{{ place?.district.name || '通过地图选择集合点' }}</text>
            <text v-if="place" class="pub-note">重新定位</text>
            <UiIcon name="right" :size="11" />
          </button>
          <text class="pub-label">详细位置</text>
          <input v-model="venue" class="pub-input" :always-embed="true" :cursor-spacing="96" maxlength="120" placeholder="例如 公园南门入口处" />
        </view>

        <view class="pub-footer">
          <text v-if="actionError" class="pub-error">{{ actionError }}</text>
          <button class="pub-secondary" :disabled="busy" @tap="toggleCompose">收起</button>
          <button class="pub-primary" :disabled="busy" :loading="busy" @tap="save">发布拼玩邀约</button>
        </view>
      </view>

      <template v-else>
        <LoadState :loading="loading" :error="error" @retry="refresh" />
        <text v-if="actionError" class="error">{{ actionError }}</text>

        <!-- 拼玩卡片列表 -->
        <view v-if="items.length" class="mp-list">
          <view v-for="item in items" :key="item.id" class="mp-card" @tap="!id && go('meetups', { id: item.id })">
            <view class="mp-card-head">
              <view class="mp-host">
                <view class="mp-avatar">{{ (item.host || '宠').slice(0, 1) }}</view>
                <text class="mp-host-name">{{ item.host }} 发起</text>
              </view>
              <text class="mp-dist">
                {{ item.meters == null ? item.district : '📍 ' + (item.meters / 1000).toFixed(1) + ' km' }}
              </text>
            </view>

            <text class="mp-item-title">{{ item.title }}</text>
            <text class="mp-meta">🕒 {{ localTime(item.startsAt) }}</text>
            <text class="mp-meta">📍 {{ item.district }} · {{ item.venue }}</text>
            <ContentReport v-if="id && !item.isOwner" kind="meetup" :source-id="item.id" />

            <view class="mp-progress-row">
              <view class="mp-progress-bar">
                <view
                  class="mp-progress-fill"
                  :style="{ width: Math.min(100, Math.round((item.joined / Math.max(1, item.capacity)) * 100)) + '%' }"
                />
              </view>
              <text class="mp-seats">{{ item.joined }} / {{ item.capacity }} 人</text>
            </view>

            <text v-if="id && item.isOwner && participants.length" class="mp-participants">
              已加入宠友：{{ participantNames }}
            </text>

            <view class="mp-card-foot">
              <text class="mp-hint">{{ id ? '到场与发起人碰面即可' : '点开查看详情 ›' }}</text>
              <button v-if="item.isOwner" class="mp-btn cancel" :disabled="busy" @tap.stop="cancel(item)">取消邀约</button>
              <button
                v-else
                class="mp-btn join"
                :class="{ joined: item.attending }"
                :disabled="busy || (!item.attending && item.joined >= item.capacity) || Date.parse(item.startsAt) <= Date.now()"
                @tap.stop="attend(item)"
              >
                {{ item.attending ? '退出拼玩' : item.joined >= item.capacity ? '已满员' : '加入拼玩' }}
              </button>
            </view>
          </view>
        </view>

        <view v-if="!items.length && !loading && !error" class="mp-empty">
          <text class="mp-empty-title">{{ id ? '此拼玩邀约已取消' : '当前地区暂无待参加的拼玩' }}</text>
          <text v-if="!id" class="mp-empty-sub">点击右上角「＋ 发起拼玩」约附近宠友一起遛宠吧</text>
        </view>
      </template>
    </view>
    <FloatingDeskPet v-if="!compose" />
  </view>
</template>

<style scoped>
.mp-page {
  min-height: 100vh;
  padding-bottom: calc(36px + env(safe-area-inset-bottom));
  background: #f5f7f1;
  color: #21301e;
}
.mp-header {
  padding-bottom: 13px;
  border-radius: 0 0 22px 22px;
  background: linear-gradient(160deg, #2d4c26 0%, #3d6234 100%);
  color: #fff;
}
.mp-nav {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 12px) 0 14px;
}
.mp-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
}
.mp-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #fff;
  border-left: 1.8px solid #fff;
  transform: rotate(45deg);
}
.mp-title { color: #fff; font-size: 17px; font-weight: 800; }
.mp-mine-pill {
  margin: 0 0 0 auto;
  padding: 4px 11px;
  border: 1px solid rgba(206, 232, 174, 0.45);
  border-radius: 999px;
  background: rgba(206, 232, 174, 0.16);
  color: #e9f6d7;
  font-size: 11px;
  font-weight: 650;
}
.mp-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px 14px 0;
}
.mp-tool-btn {
  margin: 0;
  padding: 5px 12px;
  border: 0;
  border-radius: 999px;
  background: rgba(230, 241, 219, 0.92);
  color: #2b4826;
  font-size: 12px;
  font-weight: 700;
}
.mp-tool-btn::after { border: 0; }
.mp-tool-btn.active { background: #f9dd96; color: #362506; }
.mp-tool-btn.primary { background: #f6faf0; color: #20421b; }

.mp-body { padding: 12px 14px 0; }
.mp-page.writing { background: white; padding-bottom: 0 }
.writing .mp-header { border-radius: 0 }
.writing .mp-body { padding: 0 }
.writing .pub-page { min-height: 0 }
.mp-loc-btn { text-align: left; font-weight: 600; color: var(--pub-green) }

.mp-list { display: flex; flex-direction: column; gap: 12px; }
.mp-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 14px;
  border: 1px solid #e1e9d8;
  border-radius: 18px;
  background: #ffffff;
}
.mp-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mp-host { display: flex; align-items: center; gap: 7px; }
.mp-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #e3f0d9;
  color: #2f5127;
  font-size: 11px;
  font-weight: 800;
}
.mp-host-name { color: #4d5d49; font-size: 12px; font-weight: 650; }
.mp-dist {
  padding: 2px 8px;
  border-radius: 999px;
  background: #f1f6ec;
  color: #2e5930;
  font-size: 11px;
  font-weight: 700;
}
.mp-item-title { color: #1f2e1c; font-size: 16px; font-weight: 800; line-height: 1.35; }
.mp-meta { color: #677564; font-size: 12px; }
.mp-progress-row { display: flex; align-items: center; gap: 9px; margin-top: 2px; }
.mp-progress-bar { flex: 1; overflow: hidden; height: 6px; border-radius: 999px; background: #eaf0e4; }
.mp-progress-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #569d49 0%, #2f6c3a 100%); }
.mp-seats { flex: none; color: #3c5936; font-size: 11.5px; font-weight: 700; }
.mp-participants {
  padding: 8px 10px;
  border-radius: 10px;
  background: #f5f9f1;
  color: #3d5738;
  font-size: 12px;
}
.mp-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 8px;
  border-top: 1px dashed #e8eee1;
}
.mp-hint { color: #7e8c7b; font-size: 11.5px; }
.mp-btn {
  min-height: 32px;
  margin: 0;
  padding: 5px 15px;
  border: 0;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 750;
}
.mp-btn::after { border: 0; }
.mp-btn.join { background: #2f5127; color: #f4fae9; }
.mp-btn.join.joined { background: #edf2e8; color: #4f5f4c; }
.mp-btn.cancel { background: #fdf0ec; color: #a8422f; }

.mp-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 54px 20px;
  text-align: center;
}
.mp-empty-title { color: #2b3b27; font-size: 15px; font-weight: 750; }
.mp-empty-sub { color: #7c8979; font-size: 12px; }
</style>
