<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { areaLabel } from '../../../../src/h5/business'
import {
  activitySafetyPresets, performanceLabels, type PerformanceType,
  createActivity,
  type ActivityAllowedSpecies,
  type ActivityPetPolicy,
} from '../../lib/activities'
import { go, toast, user } from '../../lib/client'
import { openMapPicker, type MapLocation } from '../../lib/location'
import { pageLoad, submitAction } from '../../lib/page'
import { requireStorePublisher } from '../../lib/stores'
import { usePublicationKey } from '../../lib/publication-key'
import type { StorePublisher } from '../../lib/qualification-home'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import UiIcon from '../../components/UiIcon.vue'
import PostPhotoPicker from '../../components/PostPhotoPicker.vue'
import { postPhotoLimitMb, readPhoto } from '../../lib/photo'

function defaultDate(daysOffset: number) {
  const d = new Date(Date.now() + 8 * 3600_000 + daysOffset * 86400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

const performance = ref<PerformanceType>()
const performanceTypes = Object.keys(performanceLabels) as PerformanceType[]
const storeId = ref('')
const publisher = ref<StorePublisher>()
const title = ref('')
const description = ref('')
const startDate = ref(defaultDate(3))
const startTime = ref('14:00')
const endDate = ref(defaultDate(3))
const endTime = ref('17:00')
const venue = ref('')
const pickedLocation = ref<MapLocation | null>(null)
const fallbackCoords = ref<{ latitude: number; longitude: number } | null>(null)
const capacityText = ref('30')
const priceYuan = ref('0')
const petPolicy = ref<ActivityPetPolicy>('optional')
const allowedSpecies = ref<ActivityAllowedSpecies>('all')
const safetyTags = ref<string[]>(['需完成基础疫苗', '犬只全程牵引'])
const contactPhone = ref('')
const photoPaths = ref<string[]>([])
const choosingPhoto = ref(false)

onLoad(o => {
  storeId.value = o?.storeId || ''
  if (o?.performance && Object.prototype.hasOwnProperty.call(performanceLabels, o.performance)) {
    performance.value = o.performance as PerformanceType
    uni.setNavigationBarTitle({ title: '发布演出比赛' })
  }
})
const { loading, error: loadError, refresh } = pageLoad(async () => {
  if (!user.value) return
  const store = await requireStorePublisher('offlineActivity', storeId.value)
  if (!publisher.value) {
    contactPhone.value = store.phone || ''
    venue.value = store.address || ''
    fallbackCoords.value = store.location || null
  }
  storeId.value = store.storeId
  publisher.value = store
}, () => {
  publisher.value = undefined
  pickedLocation.value = null
  title.value = description.value = venue.value = contactPhone.value = ''
  photoPaths.value = []
})
const requestKey = usePublicationKey(() => [
  storeId.value, performance.value, title.value, description.value, startDate.value, startTime.value,
  endDate.value, endTime.value, venue.value, pickedLocation.value, capacityText.value, priceYuan.value,
  petPolicy.value, allowedSpecies.value, safetyTags.value, contactPhone.value, photoPaths.value,
])

const { run, busy, error } = submitAction()

function pickLocation() {
  void openMapPicker(loc => {
    pickedLocation.value = loc
  }, pickedLocation.value, Boolean(pickedLocation.value))
}

function toggleSafetyTag(tag: string) {
  const idx = safetyTags.value.indexOf(tag)
  if (idx >= 0) safetyTags.value.splice(idx, 1)
  else safetyTags.value.push(tag)
}

function toIsoBeijing(dateStr: string, timeStr: string) {
  return `${dateStr}T${timeStr}:00+08:00`
}

function submit() {
  return run(async () => {
    const owner = user.value?.id
    if (!owner || !publisher.value || loading.value || loadError.value || choosingPhoto.value) return
    const cleanTitle = title.value.trim()
    const cleanDesc = description.value.trim()
    const cleanVenue = venue.value.trim()
    const capacity = Number(capacityText.value.trim())
    const yuan = Number(priceYuan.value.trim() || '0')

    if (!photoPaths.value.length) throw new Error('请至少上传 1 张活动封面图')
    if (cleanTitle.length < 2) throw new Error('请填写活动标题（至少 2 个字）')
    if (cleanDesc.length < 10) throw new Error('请在活动介绍中详细说明活动内容（至少 10 个字）')
    if (cleanVenue.length < 2) throw new Error('请填写详细的活动场地地址')
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 2000) {
      throw new Error('请填写有效的名额上限（1–2000）')
    }
    if (!Number.isFinite(yuan) || yuan < 0 || yuan > 100000) {
      throw new Error('请填写有效的活动费用（0 表示免费活动）')
    }

    const startsAt = toIsoBeijing(startDate.value, startTime.value)
    const endsAt = toIsoBeijing(endDate.value, endTime.value)
    if (Date.parse(endsAt) <= Date.parse(startsAt)) {
      throw new Error('活动结束时间必须晚于开始时间')
    }

    const images = await Promise.all(photoPaths.value.map(p => readPhoto(p, postPhotoLimitMb)))
    if (owner !== user.value?.id || !publisher.value) return
    const { id,reviewStatus } = await createActivity({
      storeId: publisher.value.storeId,
      requestKey: requestKey(),
      performanceType: performance.value,
      title: cleanTitle,
      description: cleanDesc,
      startsAt,
      endsAt,
      districtCode: pickedLocation.value?.district.id,
      venue: cleanVenue,
      location: pickedLocation.value?.coordinates ?? fallbackCoords.value,
      capacity,
      priceCents: Math.round(yuan * 100),
      petPolicy: petPolicy.value,
      allowedSpecies: petPolicy.value === 'none' ? 'all' : allowedSpecies.value,
      safetyTags: safetyTags.value,
      contactPhone: contactPhone.value.trim(),
      images,
    })

    if (reviewStatus && reviewStatus!=='approved') {
      uni.redirectTo({url:'/pages/my-content/index?tab=reviews'})
      return
    }
    toast(performance.value ? performanceLabels[performance.value] + '已发布' : '同城线下活动已发布')
    uni.redirectTo({
      url: '/pkg-channels/activity-detail/index?id=' + encodeURIComponent(id),
      fail: () => performance.value ? go('performances', { category: performance.value }) : go('activities'),
    })
  })
}
</script>

<template>
  <view class="pub-page">
    <LoginCard v-if="!user" />
    <LoadState v-else-if="!publisher || loadError" :loading="loading" :error="loadError" @retry="refresh" />
    <template v-else>
      <view class="pub-byline">
        <UiIcon :name="performance ? 'channel-performances' : 'channel-activities'" :size="24" />
        <text class="pub-name">{{ publisher.storeName }}</text>
        <text class="pub-note">主办门店</text>
      </view>

      <view class="pub-section">
        <PostPhotoPicker v-model="photoPaths" v-model:choosing="choosingPhoto" appearance="publish"
          label="活动配图" required :disabled="busy" />
        <text class="pub-note photo-hint">首张作为封面，每张不超过 {{ postPhotoLimitMb }} MB</text>
      </view>

      <view class="pub-section">
        <view class="pub-head">
          <text class="pub-title">{{ performance ? '演出与赛事' : '活动内容' }}</text>
          <text class="pub-note">必填</text>
        </view>
        <template v-if="performance">
          <text class="pub-label">演出比赛类型</text>
          <view class="pub-tags performance-types">
            <button v-for="type in performanceTypes" :key="type" class="pub-chip" :disabled="busy"
              :class="{ selected: performance === type }" :aria-pressed="performance === type" @tap="performance = type">
              {{ performanceLabels[type] }}
            </button>
          </view>
        </template>

        <text class="pub-label">活动标题</text>
        <input class="pub-input" v-model="title" :always-embed="true" maxlength="120"
          :placeholder="performance ? '例如 春日萌宠才艺秀' : '例如 周末草坪狗狗社交派对'" />
        <text class="pub-label">活动介绍</text>
        <textarea v-model="description" class="pub-area" :cursor-spacing="96" maxlength="3000"
          placeholder="介绍活动亮点、适合谁参加、现场流程和准备事项，至少 10 个字" />
        <text class="pub-count field-count">{{ description.length }} / 3000</text>
      </view>

      <view class="pub-section">
        <view class="pub-head">
          <text class="pub-title">时间与地点</text>
          <text class="pub-note">北京时间</text>
        </view>
        <view class="pub-row schedule">
          <text class="schedule-label">开始</text>
          <picker class="pub-col" mode="date" :value="startDate" @change="startDate = $event.detail.value">
            <view class="pub-pick">{{ startDate }} <UiIcon name="down" :size="11" /></view>
          </picker>
          <picker class="time" mode="time" :value="startTime" @change="startTime = $event.detail.value">
            <view class="pub-pick">{{ startTime }} <UiIcon name="down" :size="11" /></view>
          </picker>
        </view>
        <view class="pub-row schedule">
          <text class="schedule-label">结束</text>
          <picker class="pub-col" mode="date" :value="endDate" @change="endDate = $event.detail.value">
            <view class="pub-pick">{{ endDate }} <UiIcon name="down" :size="11" /></view>
          </picker>
          <picker class="time" mode="time" :value="endTime" @change="endTime = $event.detail.value">
            <view class="pub-pick">{{ endTime }} <UiIcon name="down" :size="11" /></view>
          </picker>
        </view>
        <button class="map-link" @tap="pickLocation">
          <UiIcon name="location" :size="15" />
          <text class="pub-col">{{ pickedLocation ? areaLabel(null, pickedLocation.district) : fallbackCoords ? '使用门店定位' : '地图选择活动地点' }}</text>
          <text class="map-action">{{ pickedLocation || fallbackCoords ? '重新定位' : '选择位置' }}</text>
          <UiIcon name="right" :size="12" />
        </button>
        <text class="pub-label">详细场地地址</text>
        <input class="pub-input" v-model="venue" :always-embed="true" maxlength="160" placeholder="填写集合入口、楼层或门牌号" />
        <text class="pub-label">现场联系电话</text>
        <input class="pub-input" v-model="contactPhone" type="number" :always-embed="true" maxlength="20" placeholder="方便报名后联系，选填" />
      </view>

      <view class="pub-section">
        <view class="pub-head">
          <text class="pub-title">报名设置</text>
          <text class="pub-note">费用填 0 表示免费</text>
        </view>
        <view class="pub-row registration">
          <view class="pub-col">
            <text class="pub-label">名额上限（组）</text>
            <input class="pub-input" v-model="capacityText" type="number" :always-embed="true" maxlength="5" placeholder="1–2000" />
          </view>
          <view class="pub-col">
            <text class="pub-label">费用（元）</text>
            <input class="pub-input" v-model="priceYuan" type="digit" :always-embed="true" maxlength="8" placeholder="0" />
          </view>
        </view>
        <text v-if="performance" class="pub-note policy-hint">参赛方须携宠并绑定宠物档案，观众不携宠。</text>
        <template v-else>
          <text class="pub-label">参与方式</text>
          <view class="pub-tags policy">
            <button class="pub-chip" :class="{ selected: petPolicy === 'required' }" @tap="petPolicy = 'required'">必须带宠</button>
            <button class="pub-chip" :class="{ selected: petPolicy === 'optional' }" @tap="petPolicy = 'optional'">携宠自选</button>
            <button class="pub-chip" :class="{ selected: petPolicy === 'none' }" @tap="petPolicy = 'none'">仅限主人</button>
          </view>
        </template>
        <template v-if="petPolicy !== 'none'">
          <text class="pub-label">{{ performance ? '参赛宠物类型' : '允许的宠物类型' }}</text>
          <view class="pub-tags policy">
            <button class="pub-chip" :class="{ selected: allowedSpecies === 'all' }" @tap="allowedSpecies = 'all'">猫狗皆可</button>
            <button class="pub-chip" :class="{ selected: allowedSpecies === 'dog' }" @tap="allowedSpecies = 'dog'">仅限犬类</button>
            <button class="pub-chip" :class="{ selected: allowedSpecies === 'cat' }" @tap="allowedSpecies = 'cat'">仅限猫咪</button>
          </view>
        </template>
        <text class="pub-label">入场安全须知 <text class="pub-note">选填，可多选</text></text>
        <view class="pub-tags safety-options">
          <button v-for="tag in activitySafetyPresets" :key="tag" class="pub-chip"
            :class="{ selected: safetyTags.includes(tag) }" :aria-pressed="safetyTags.includes(tag)" @tap="toggleSafetyTag(tag)">
            {{ safetyTags.includes(tag) ? '✓ ' : '+ ' }}{{ tag }}
          </button>
        </view>
      </view>

      <view class="pub-footer">
        <text v-if="error" class="pub-error">{{ error }}</text>
        <button class="pub-primary" :disabled="busy || loading || choosingPhoto" :loading="busy" @tap="submit">
          {{ performance ? '发布' + performanceLabels[performance] : '发布同城线下活动' }}
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.field-count { display: block; text-align: right; margin-top: 4px }
.photo-hint, .policy-hint { display: block; margin-top: 10px }
.schedule + .schedule { margin-top: 9px }
.schedule-label { width: 36px; font-size: 13px; font-weight: 650 }
.schedule .time { flex: 0 0 31% }
.schedule .pub-pick { font-variant-numeric: tabular-nums }
.map-link {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 44px;
  margin: 8px 0 0;
  padding: 8px 0;
  border: none;
  border-radius: 0;
  border-bottom: 1px solid var(--border);
  background: transparent;
  text-align: left;
  font-size: 13px;
}
.map-action { color: var(--accent-strong); font-size: 12px }
.registration .pub-label { margin-top: 0 }
.policy .pub-chip { flex: 1; padding-left: 3px; padding-right: 3px }
.safety-options.pub-tags, .performance-types.pub-tags {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.safety-options .pub-chip { padding: 7px 3px; font-size: 12px }
</style>
