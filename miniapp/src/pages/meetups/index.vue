<script setup lang="ts">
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
import BrowseLocation from '../../components/BrowseLocation.vue'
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
const endpoint = '/h5/activities/meetups'
const id = ref(''),
  items = ref<Meetup[]>([]),
  nearest = ref(false),
  compose = ref(false)
let requestId = newOrderKey()
const mine = ref(false),
  participants = ref<{ name: string }[]>([])
const participantNames = computed(() => participants.value.map((person) => person.name).join('、'))
const title = ref(''),
  venue = ref(''),
  day = ref(''),
  time = ref(''),
  capacity = ref('4'),
  place = ref<MapLocation | null>(null)
onLoad((q) => {
  id.value = q?.id || ''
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
  const result = await api<{ items: Meetup[]; participants: { name: string }[] }>(
    endpoint + '?' + params.join('&'),
  )
  if (version === sequence) {
    items.value = result.items
    participants.value = result.participants
  }
})
const { run, busy, error: actionError } = submitAction()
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
    if (!day.value || !time.value || !place.value || !title.value.trim() || !venue.value.trim())
      throw Error('请填写主题、时间和集合点')
    const startsAt = new Date(day.value + 'T' + time.value + ':00+08:00').toISOString()
    const result = await api<{ id: string }>(endpoint, 'POST', {
      requestId,
      title: title.value.trim(),
      venue: venue.value.trim(),
      startsAt,
      capacity: Number(capacity.value),
      coordinates: place.value.coordinates,
    })
    requestId = newOrderKey()
    go('meetups', { id: result.id })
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
const canShareTimeline = computed(() => !compose.value && !mine.value && !loading.value && !error.value && (!id.value || !!detail.value))
const share = publicShare('meetups', () => ({
  title: detail.value?.title || '宠友拼玩', params: { id: detail.value?.id },
}), { visible: () => !compose.value && !mine.value, timeline: canShareTimeline })
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>
<template>
  <view class="screen">
    <view v-if="!id" class="row tools"
      ><BrowseLocation
        v-if="!mine"
        @change="changeDistrict"
      /><button class="small" @tap="changeSort">{{ nearest ? '距离优先' : '按距离排序' }}</button
      ><button class="small primary" @tap="compose = !compose">{{ compose ? '收起' : '发起拼玩' }}</button></view
    >
    <TimelineShare v-if="id && canShareTimeline" />

    <button
      v-if="!id && user"
      class="small"
      @tap="toggleMine"
    >
      {{ mine ? '返回附近邀约' : '我发起或参加的拼玩' }}
    </button>
    <LoginCard v-if="!user && (compose || id)" />
    <view v-if="compose && user" class="card form">
      <text class="heading">约宠友一起玩</text
      ><input v-model="title" maxlength="80" placeholder="主题，如周末遛狗" />
      <view class="row"
        ><picker mode="date" @change="day = $event.detail.value"
          ><text>{{ day || '选择日期' }}</text></picker
        >
        <picker mode="time" @change="time = $event.detail.value"
          ><text>{{ time || '集合时间' }}</text></picker
        ></view
      >
      <button class="small" @tap="openMapPicker((p) => (place = p), place)">
        {{ place?.district.name || '地图选集合点' }}
      </button>
      <input v-model="venue" maxlength="120" placeholder="具体集合处，如公园南门" />
      <view class="row"
        ><text>人数上限（含自己）</text><input v-model="capacity" type="number" maxlength="3"
      /></view>
      <button class="primary" :disabled="busy" @tap="save">发布邀约</button>
    </view>
    <LoadState :loading="loading" :error="error" @retry="refresh" /><text v-if="actionError" class="error">{{
      actionError
    }}</text>
    <view v-for="item in items" :key="item.id" class="card form">
      <text class="heading" @tap="!id && go('meetups', { id: item.id })"
        >{{ item.title }}{{ id ? '' : ' ›' }}</text
      >
      <text
        >{{ item.district }} · {{ item.venue
        }}{{ item.meters == null ? '' : ' · ' + (item.meters / 1000).toFixed(1) + ' km' }}</text
      >
      <text>{{ localTime(item.startsAt) }} · {{ item.host }} 发起</text>
      <text v-if="id && item.isOwner && participants.length" class="sub">已加入：{{ participantNames }}</text>
      <view class="spread"
        ><text>{{ item.joined }} / {{ item.capacity }} 人</text>
        <button v-if="item.isOwner" class="small" :disabled="busy" @tap="cancel(item)">取消邀约</button>
        <button
          v-else
          class="small primary"
          :disabled="
            busy || (!item.attending && item.joined >= item.capacity) || Date.parse(item.startsAt) <= Date.now()
          "
          @tap="attend(item)"
        >
          {{ item.attending ? '退出拼玩' : item.joined >= item.capacity ? '已满员' : '加入拼玩' }}
        </button></view
      >
    </view>
    <text v-if="!items.length && !loading && !error" class="empty">{{
      id ? '此邀约已取消' : '当前地区暂无待参加的拼玩'
    }}</text>
  </view>
</template>
<style scoped>
.tools {
  flex-wrap: wrap;
}
.form {
  display: grid;
  gap: 12px;
}
.form picker {
  padding: 8px 12px;
  background: #f4f6ee;
  border-radius: 9px;
}
.form input {
  min-height: 38px;
}
.form .row input {
  width: 65px;
}
</style>
