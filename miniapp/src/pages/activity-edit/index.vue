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
import { api, go, message, toast, user } from '../../lib/client'
import { institutionsPath } from '../../lib/institutions'
import { openMapPicker, type MapLocation } from '../../lib/location'
import { submitAction } from '../../lib/page'
import { choosePhotoPath, postPhotoLimitMb, readPhoto } from '../../lib/photo'
import type { QualificationProfile } from '../../lib/qualifications'

function defaultDate(daysOffset: number) {
  const d = new Date(Date.now() + 8 * 3600_000 + daysOffset * 86400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

const performance = ref<PerformanceType>()
const qualificationId = ref('')
const orgName = ref('')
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

onLoad(async o => {
  qualificationId.value = o?.id || ''
  if (o?.performance && Object.prototype.hasOwnProperty.call(performanceLabels, o.performance)) performance.value = o.performance as PerformanceType
  if (!qualificationId.value) return
  try {
    const res = await api<{ profile: QualificationProfile }>(
      institutionsPath + '/qualifications/' + encodeURIComponent(qualificationId.value),
    )
    const p = res.profile
    orgName.value = p.name || ''
    if (p.phone && !contactPhone.value) contactPhone.value = p.phone
    if (p.address && !venue.value) venue.value = p.address
    if (p.location) fallbackCoords.value = p.location
  } catch {
    // Allow manual input if profile fetch fails.
  }
})

const { run, busy, error } = submitAction()

async function addPhoto() {
  if (photoPaths.value.length >= 3) return
  try {
    const path = await choosePhotoPath(undefined, postPhotoLimitMb)
    if (path) photoPaths.value.push(path)
  } catch (e) {
    toast(message(e))
  }
}

function removePhoto(index: number) {
  photoPaths.value.splice(index, 1)
}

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
    if (!user.value) throw new Error('请先登录账号')
    if (!qualificationId.value) throw new Error('缺少机构资质信息')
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
    const { id } = await createActivity({
      qualificationId: qualificationId.value,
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

    toast('同城线下活动已发布')
    uni.redirectTo({
      url: '/pages/activity-detail/index?id=' + encodeURIComponent(id),
      fail: () => go('activities'),
    })
  })
}
</script>

<template>
  <view class="screen edit-page">
    <view class="card">
      <text class="heading">发布同城线下活动</text>
      <text class="sub">
        {{ orgName ? `主办机构：${orgName} · ` : '' }}{{ performance ? performanceLabels[performance] : '同城活动' }}
      </text>

      <text class="label">活动配图（1–3 张，每张最多 {{ postPhotoLimitMb }} MB，首张为封面）</text>
      <view class="photo-row">
        <view v-for="(p, idx) in photoPaths" :key="p + idx" class="photo-item">
          <image class="photo-img" :src="p" mode="aspectFill" />
          <button class="photo-del" @tap="removePhoto(idx)">✕</button>
        </view>
        <button v-if="photoPaths.length < 3" class="photo-add" @tap="addPhoto">+ 上传图片</button>
      </view>

      <text class="label">活动标题 *</text>
      <input v-model="title" :always-embed="true" maxlength="120" placeholder="如：周末草坪狗狗社交派对 & 免费行为评估" />

      <text class="label">活动介绍 *（写明活动内容、流程与亮点）</text>
      <textarea
        v-model="description"
        class="desc-box"
        maxlength="3000"
        placeholder="请详细介绍这场线下活动是做什么的、适合哪些宠主/毛孩子、现场流程与福利等…"
      />
    </view>

    <view class="card">
      <text class="heading">时间与同城地点</text>

      <text class="label">开始时间 *</text>
      <view class="dt-row">
        <picker mode="date" :value="startDate" @change="startDate = $event.detail.value">
          <view class="picker-box">{{ startDate }}</view>
        </picker>
        <picker mode="time" :value="startTime" @change="startTime = $event.detail.value">
          <view class="picker-box">{{ startTime }}</view>
        </picker>
      </view>

      <text class="label">结束时间 *</text>
      <view class="dt-row">
        <picker mode="date" :value="endDate" @change="endDate = $event.detail.value">
          <view class="picker-box">{{ endDate }}</view>
        </picker>
        <picker mode="time" :value="endTime" @change="endTime = $event.detail.value">
          <view class="picker-box">{{ endTime }}</view>
        </picker>
      </view>

      <text class="label">同城定位（用于同城筛选与地图导航）</text>
      <button class="loc-btn" @tap="pickLocation">
        {{
          pickedLocation
            ? areaLabel(null, pickedLocation.district) + '（已定位，点此重选）'
            : '地图选择活动所在区县与坐标 ›'
        }}
      </button>

      <text class="label">详细场地地址 *</text>
      <input v-model="venue" :always-embed="true" maxlength="160" placeholder="如：红谷滩区万象天地南广场草坪" />
    </view>

    <view class="card">
      <text class="heading">名额、费用与携宠规则</text>

      <view class="two-col">
        <view class="col">
          <text class="label">名额上限（组）*</text>
          <input v-model="capacityText" type="number" :always-embed="true" maxlength="5" placeholder="30" />
        </view>
        <view class="col">
          <text class="label">活动费用（元，0 为免费）</text>
          <input v-model="priceYuan" type="digit" :always-embed="true" maxlength="8" placeholder="0" />
        </view>
      </view>

      <text class="label">是否携宠参加 *</text>
      <view class="opt-row">
        <button class="opt" :class="{ active: petPolicy === 'required' }" @tap="petPolicy = 'required'">必须带宠</button>
        <button class="opt" :class="{ active: petPolicy === 'optional' }" @tap="petPolicy = 'optional'">可带可不带</button>
        <button class="opt" :class="{ active: petPolicy === 'none' }" @tap="petPolicy = 'none'">仅限主人</button>
      </view>

      <template v-if="petPolicy !== 'none'">
        <text class="label">允许的宠物类型</text>
        <view class="opt-row">
          <button class="opt" :class="{ active: allowedSpecies === 'all' }" @tap="allowedSpecies = 'all'">猫狗皆可</button>
          <button class="opt" :class="{ active: allowedSpecies === 'dog' }" @tap="allowedSpecies = 'dog'">仅限犬类</button>
          <button class="opt" :class="{ active: allowedSpecies === 'cat' }" @tap="allowedSpecies = 'cat'">仅限猫咪</button>
        </view>
      </template>

      <text class="label">入场安全须知（一键勾选，选填）</text>
      <view class="opt-row">
        <button
          v-for="tag in activitySafetyPresets"
          :key="tag"
          class="opt soft"
          :class="{ active: safetyTags.includes(tag) }"
          @tap="toggleSafetyTag(tag)"
        >
          {{ safetyTags.includes(tag) ? '✓ ' : '+ ' }}{{ tag }}
        </button>
      </view>

      <text class="label">现场联系电话（默认带出机构电话）</text>
      <input v-model="contactPhone" type="number" :always-embed="true" maxlength="20" placeholder="方便报名宠主咨询与当天联系" />
    </view>

    <text v-if="error" class="error">{{ error }}</text>
    <button class="primary submit-btn" :disabled="busy" :loading="busy" @tap="submit">发布同城线下活动</button>
  </view>
</template>

<style scoped>
.edit-page { padding-top: 12px; padding-bottom: 36px; gap: 12px; }
.photo-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 6px; }
.photo-item { position: relative; width: 88px; height: 88px; overflow: hidden; border-radius: 12px; }
.photo-img { width: 100%; height: 100%; }
.photo-del {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 20px;
  height: 20px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.58);
  color: #fff;
  font-size: 11px;
  line-height: 20px;
}
.photo-add {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 88px;
  height: 88px;
  margin: 0;
  padding: 0;
  border: 1px dashed #c8d6bc;
  border-radius: 12px;
  background: #f6f9f2;
  color: #4f6647;
  font-size: 12px;
  font-weight: 600;
}
.desc-box { height: 112px; }
.dt-row { display: grid; grid-template-columns: 1.3fr 1fr; gap: 8px; margin-top: 6px; }
.picker-box {
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fafcf8;
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
}
.loc-btn {
  width: 100%;
  margin: 6px 0 0;
  padding: 9px 12px;
  border: 1px solid #d2dfc6;
  border-radius: 10px;
  background: #f4f9ee;
  color: #35542b;
  font-size: 12.5px;
  font-weight: 650;
  text-align: left;
}
.two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.col { min-width: 0; }
.opt-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.opt {
  min-height: 30px;
  margin: 0;
  padding: 5px 12px;
  border: 1px solid #dbe4d3;
  border-radius: 999px;
  background: #f8faf5;
  color: #556351;
  font-size: 12px;
  font-weight: 600;
}
.opt.active { border-color: #2f4e27; background: #2f4e27; color: #fff; }
.opt.soft.active { border-color: #3e6934; background: #eaf4e2; color: #2b4d23; }
.submit-btn { width: 100%; }
</style>
