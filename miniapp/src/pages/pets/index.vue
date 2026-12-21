<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import type { Pet } from '../../../../src/lib/types'
import {
  healthNames,
  type HealthRecord,
  type PetRecords,
  type PetTravelBooking,
} from '../../../../src/h5/business'
import { api, genderNames, go, toast, user } from '../../lib/client'
import { listPets, scanPetIdentity } from '../../lib/pets'
import { pageLoad, submitAction } from '../../lib/page'
import { bookingLabel } from '../../lib/travel'
import { useTabPage } from '../../lib/tab-page'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import PetImage from '../../components/PetImage.vue'
import PetIdentityCodes from '../../components/PetIdentityCodes.vue'
import UiIcon from '../../components/UiIcon.vue'

const tabLayout = useTabPage('pages/pets/index')
const pets = ref<Pet[]>([])
const selectedId = ref('')
const selected = computed(() => pets.value.find(pet => pet.id === selectedId.value))
const speciesNames = { cat: '猫咪', dog: '狗狗', other: '其他宠物' }

const records = ref<PetRecords | null>(null)
const models = ref<string[] | null>(null)
const sheet = ref<'codes' | null>(null)
const { busy, run, error: enrollmentError } = submitAction()
const scanTarget = ref('')

const registration = computed(() => {
  const pet = selected.value
  if (pet?.identityNumber) return 'issued'
  if (!pet || pet.species === 'other') return 'unavailable'
  if (models.value === null) return 'unknown'
  return models.value.includes(pet.species) ? 'available' : 'unavailable'
})

const ageLabel = computed(() => {
  const b = selected.value?.birthday
  if (!b) return ''
  const parts = b.split('-').map(Number)
  if (parts.length < 2 || !parts[0] || !parts[1]) return ''
  const now = new Date()
  let months = (now.getFullYear() - parts[0]) * 12 + (now.getMonth() + 1 - parts[1])
  if (months < 0) return ''
  if (months < 1) return '未满月'
  if (months < 12) return `${months}个月`
  const years = Math.floor(months / 12)
  const rem = months % 12
  return rem ? `${years}岁${rem}个月` : `${years}岁`
})

const medicalList = computed<HealthRecord[]>(() => records.value?.health ?? [])
const travelBookings = computed<PetTravelBooking[]>(() => records.value?.travelBookings ?? [])
const travelEngagements = computed(() =>
  (records.value?.engagements ?? []).filter(item => item.module === 'travel'),
)
const otherEngagements = computed(() =>
  (records.value?.engagements ?? []).filter(item => item.module !== 'travel'),
)
const travelCount = computed(() => travelBookings.value.length + travelEngagements.value.length)

// 临期行程：仅当存在待受理 / 已受理 / 运输中或入住中的行程时浮现
const upcomingTrip = computed(() =>
  travelBookings.value.find(tk => ['requested', 'accepted', 'started'].includes(tk.status)) ?? null,
)

const latestMedicalSummary = computed(() => {
  const latest = medicalList.value[0]
  if (!latest) return '登记病历与医生诊断'
  return `${healthNames[latest.kind] || '记录'} · ${latest.title}`
})

const latestTravelSummary = computed(() => {
  const latest = travelBookings.value[0]
  if (latest) {
    const label = latest.category === 'hotels' ? '携宠酒店' : '宠物专线'
    return `${label} · ${bookingLabel(latest.status, latest.category === 'hotels')}`
  }
  const latestActivity = travelEngagements.value[0]
  if (latestActivity) return `出行活动 · ${latestActivity.title}`
  return '专线托运与携宠酒店'
})

const albumSummary = computed(() => {
  const p = selected.value
  if (!p) return '上传照片与成长日记'
  const photos = p.assetCount ?? 0
  const memories = p.memoryCount ?? 0
  if (!photos && !memories) return '记录照片与成长日记'
  return `照片 ${photos} · 记忆 ${memories}`
})

const engagementSummary = computed(() => {
  const first = otherEngagements.value[0]
  if (first) return first.title
  return '医疗预约 · 资料与纪念馆'
})

let loadVersion = 0
let recordsVersion = 0

async function loadPetRecords(petId: string) {
  const ver = ++recordsVersion
  if (!petId || !user.value) {
    records.value = null
    return
  }
  try {
    const data = await api<PetRecords>('/h5/pet-records/' + petId)
    if (ver === recordsVersion && selectedId.value === petId) {
      records.value = data
    }
  } catch {
    if (ver === recordsVersion) records.value = null
  }
}

async function load() {
  const version = ++loadVersion
  const owner = user.value?.id
  if (!owner) return
  const owned = await listPets()
  if (version !== loadVersion || user.value?.id !== owner) return
  pets.value = owned
  if (!owned.some(pet => pet.id === selectedId.value)) selectedId.value = owned[0]?.id || ''
  if (selectedId.value) void loadPetRecords(selectedId.value)
  if (!owned.some(pet => !pet.identityNumber && pet.species !== 'other')) return
  try {
    const result = await api<{ species: string[] }>('/pets/identity')
    if (version === loadVersion && user.value?.id === owner) models.value = result.species
  } catch (error) {
    if (version === loadVersion && user.value?.id === owner) models.value = null
    throw error
  }
}

const { loading, error, refresh } = pageLoad(load, () => {
  ++loadVersion
  ++recordsVersion
  sheet.value = null
  pets.value = []
  selectedId.value = ''
  records.value = null
  models.value = null
  scanTarget.value = ''
  enrollmentError.value = ''
})

watch(selectedId, nextId => {
  sheet.value = null
  enrollmentError.value = ''
  if (nextId && user.value) void loadPetRecords(nextId)
  else records.value = null
})

watch(
  sheet,
  (open, _, onCleanup) => {
    // #ifdef MP-WEIXIN
    if (!open) return
    const pages = getCurrentPages<{ getTabBar?(): { setData(data: { overlayOpen: boolean }): void } }>()
    const bar = pages[pages.length - 1]?.getTabBar?.()
    bar?.setData({ overlayOpen: true })
    onCleanup(() => bar?.setData({ overlayOpen: false }))
    // #endif
  },
  { flush: 'sync' },
)
onHide(() => { sheet.value = null })

function createPet() {
  const owner = user.value?.id
  if (!owner || pets.value.length >= 3) return
  uni.navigateTo({
    url: '/pages/pet-edit/index',
    events: {
      petCreated(id: string) {
        if (user.value?.id === owner) selectedId.value = id
      },
    },
  })
}

function openArchive(tab = '资料') {
  if (selected.value) go('pet', { id: selected.value.id, tab })
}

function copyNumber() {
  const number = selected.value?.identityNumber
  if (number) uni.setClipboardData({ data: number, fail: () => toast('请长按证号复制') })
}

function enroll() {
  const pet = selected.value
  if (!pet || registration.value !== 'available') return
  return run(async () => {
    scanTarget.value = pet.id
    const updated = await scanPetIdentity(pet.id)
    if (!updated) return
    pets.value = pets.value.map(item => (item.id === updated.id ? updated : item))
    await refresh()
  })
}
</script>

<template>
  <view class="screen tab-screen wallet-page" :style="tabLayout">
    <view v-if="!user" class="guest-state"><LoginCard /></view>
    <template v-else>
      <view v-if="error || (!selected && loading)" :class="{ 'initial-state': !selected }">
        <LoadState :error="error" :loading="loading" @retry="refresh" />
      </view>

      <template v-if="selected">
        <!-- 1. 顶部多宠横滑切换栏（像翻卡包一样丝滑切换） -->
        <view class="pet-switcher-bar">
          <scroll-view class="pet-switcher-scroll" scroll-x :show-scrollbar="false">
            <view class="pet-switcher-row">
              <button
                v-for="pet in pets"
                :key="pet.id"
                :id="'choose-' + pet.id"
                :class="['pet-pill', { active: pet.id === selectedId }]"
                :aria-pressed="pet.id === selectedId"
                @tap="selectedId = pet.id"
              >
                <view class="pet-pill-avatar">
                  <PetImage :asset-id="pet.avatarAssetId" :size="24" :previewable="false" />
                </view>
                <text class="pet-pill-name">{{ pet.name }}</text>
              </button>
              <button v-if="pets.length < 3" id="create-pet" class="pet-pill add" @tap="createPet">
                <text class="pet-pill-plus">+</text>
                <text>新建</text>
              </button>
            </view>
          </scroll-view>
        </view>

        <!-- 2. 精装实体质感「宠物身份证主卡」 -->
        <view class="id-card">
          <view class="id-glow-gold" aria-hidden="true" />
          <view class="id-glow-sage" aria-hidden="true" />
          <view class="id-seal" aria-hidden="true">✦</view>

          <view class="id-head">
            <view class="id-brand">
              <view class="id-crest"><text>✦</text></view>
              <text class="id-brand-text">拼宠宠 · 宠物身份证</text>
            </view>
            <text :class="['id-status', registration]">
              {{ registration === 'issued' ? '鼻纹已认证' : registration === 'available' ? '待登记鼻纹' : '电子档案' }}
            </text>
          </view>

          <view class="id-body">
            <view class="id-portrait" @tap="openArchive('资料')">
              <PetImage :key="selected.id" :asset-id="selected.avatarAssetId" :size="82" :previewable="false" />
            </view>
            <view class="id-info">
              <view class="id-name-line">
                <text class="id-name">{{ selected.name }}</text>
                <text v-if="selected.gender !== 'unknown' || ageLabel" class="id-sub-meta">
                  {{ [selected.gender !== 'unknown' ? genderNames[selected.gender] : '', ageLabel].filter(Boolean).join(' · ') }}
                </text>
              </view>
              <text class="id-breed">
                {{ speciesNames[selected.species] }}{{ selected.breed ? ' · ' + selected.breed : '' }}{{ selected.birthday ? ' · ' + selected.birthday + '生' : '' }}
              </text>

              <button
                v-if="selected.identityNumber"
                id="copy-pet-number"
                class="id-number-chip"
                aria-label="复制宠物身份证号"
                @tap="copyNumber"
              >
                <text class="id-number-prefix">NO.</text>
                <text class="id-number-val" user-select>{{ selected.identityNumber }}</text>
                <text class="id-number-copy">复制</text>
              </button>
              <text v-else class="id-number-empty">
                {{ registration === 'available' ? '登记鼻纹后生成专属防伪证号' : '当前宠物品类使用电子档案号管理' }}
              </text>
            </view>
          </view>

          <text v-if="enrollmentError && scanTarget === selected.id" class="id-error" role="alert">{{ enrollmentError }}</text>

          <view class="id-foot">
            <text class="id-foot-note">就医 · 托运 · 携宠酒店通用核验</text>
            <button v-if="registration === 'issued'" id="show-pet-pass" class="id-pass-btn" @tap="sheet = 'codes'">
              出示亮证码 ›
            </button>
            <button v-else-if="registration === 'available'" id="scan-nose" class="id-pass-btn" :disabled="busy" @tap="enroll">
              {{ busy ? '识别中…' : '扫描鼻纹认证 ›' }}
            </button>
            <button v-else class="id-pass-btn" @tap="openArchive('资料')">查看资料 ›</button>
          </view>
        </view>

        <!-- 3. 临期出行登机牌条（仅存在进行中的宠物专线/携宠酒店时出现） -->
        <button v-if="upcomingTrip" class="next-trip-bar" hover-class="card-pressed" @tap="openArchive('出行票夹')">
          <view class="next-trip-left">
            <view class="next-trip-top">
              <text class="next-trip-tag">{{ upcomingTrip.category === 'hotels' ? '待入住' : '待出行' }}</text>
              <text class="next-trip-title">{{ upcomingTrip.title }}</text>
            </view>
            <text class="next-trip-sub">
              {{ upcomingTrip.travelDay }}{{ upcomingTrip.checkoutDay ? ' 至 ' + upcomingTrip.checkoutDay : '' }} · 已绑定此身份证
            </text>
          </view>
          <text class="next-trip-go">票夹 ›</text>
        </button>

        <!-- 4. 精炼 2x2 专项电子档案入口宫格（一级看摘要，点击进二级看完整记录） -->
        <view class="archive-grid">
          <button class="archive-tile" hover-class="card-pressed" @tap="openArchive('病历诊断')">
            <view class="tile-top">
              <view class="tile-icon med"><UiIcon name="entry-medical" :size="19" /></view>
              <text class="tile-count med">{{ medicalList.length }} 份 ›</text>
            </view>
            <view class="tile-copy">
              <text class="tile-title">病历与诊断</text>
              <text class="tile-desc">{{ latestMedicalSummary }}</text>
            </view>
          </button>

          <button class="archive-tile" hover-class="card-pressed" @tap="openArchive('出行票夹')">
            <view class="tile-top">
              <view class="tile-icon travel"><UiIcon name="entry-travel" :size="19" /></view>
              <text class="tile-count travel">{{ travelCount }} 张 ›</text>
            </view>
            <view class="tile-copy">
              <text class="tile-title">出行票夹</text>
              <text class="tile-desc">{{ latestTravelSummary }}</text>
            </view>
          </button>

          <button class="archive-tile" hover-class="card-pressed" @tap="openArchive('相册')">
            <view class="tile-top">
              <view class="tile-icon album"><UiIcon name="picture" :size="19" /></view>
              <text class="tile-count album">{{ selected.assetCount ?? 0 }} 张 ›</text>
            </view>
            <view class="tile-copy">
              <text class="tile-title">相册与成长</text>
              <text class="tile-desc">{{ albumSummary }}</text>
            </view>
          </button>

          <button class="archive-tile" hover-class="card-pressed" @tap="openArchive(otherEngagements.length ? '预约活动' : '资料')">
            <view class="tile-top">
              <view class="tile-icon more"><UiIcon name="account-pets" :size="19" /></view>
              <text class="tile-count more">{{ otherEngagements.length ? otherEngagements.length + ' 项 ›' : '完整 ›' }}</text>
            </view>
            <view class="tile-copy">
              <text class="tile-title">预约与档案</text>
              <text class="tile-desc">{{ engagementSummary }}</text>
            </view>
          </button>
        </view>
      </template>

      <!-- 空态：未创建任何宠物身份证 -->
      <view v-else-if="!loading && !error" class="id-card empty-card">
        <view class="id-head">
          <view class="id-brand">
            <view class="id-crest"><text>✦</text></view>
            <text class="id-brand-text">拼宠宠 · 宠物身份证</text>
          </view>
        </view>
        <view class="empty-body">
          <text class="empty-title">为毛孩子创建专属身份证</text>
          <text class="empty-desc">统一管理鼻纹防伪证号、就医病历与诊断记录，以及宠物专线和携宠酒店出行票夹。</text>
        </view>
        <button id="create-first-pet" class="id-empty-btn" @tap="createPet">立即创建宠物身份证</button>
      </view>

      <!-- 亮证核验码弹窗 -->
      <view v-if="selected && sheet === 'codes' && selected.identityNumber" class="identity-overlay">
        <view class="overlay-backdrop" @tap="sheet = null" @touchmove.stop.prevent />
        <view class="identity-dialog" role="dialog" aria-label="出示宠物身份证">
          <view class="dialog-head">
            <view>
              <text class="dialog-title">{{ selected.name }}的宠物身份证</text>
              <text class="dialog-number" user-select>NO. {{ selected.identityNumber }}</text>
            </view>
            <button class="text-button dialog-close" aria-label="关闭弹窗" @tap="sheet = null">关闭</button>
          </view>
          <PetIdentityCodes :key="selected.id" :pet-id="selected.id" :number="selected.identityNumber" switchable />
          <text class="dialog-tip">宠物医院就诊、专线托运交接、携宠酒店入住时可出示核验</text>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.wallet-page {
  min-height: 100vh;
  background: #f7f6f0;
}
.guest-state, .initial-state {
  padding-top: var(--tab-row-height, 40px);
}

/* 1. 顶部多宠横滑切换栏 */
.pet-switcher-bar {
  margin-bottom: 12px;
  padding-right: max(0px, calc(var(--tab-clearance, 0px) - 24px));
}
.pet-switcher-scroll {
  width: 100%;
  white-space: nowrap;
}
.pet-switcher-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
}
.pet-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  margin: 0;
  padding: 0 12px 0 5px;
  border: 1px solid #e2e6db;
  border-radius: 999px;
  background: #ffffff;
  color: #4f5e52;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1;
}
.pet-pill::after { border: 0; }
.pet-pill.active {
  border-color: #1c4a35;
  background: linear-gradient(135deg, #1d4a36 0%, #285f46 100%);
  color: #fae6b4;
  box-shadow: 0 6px 14px -8px rgba(24, 66, 46, 0.55);
}
.pet-pill.add {
  padding: 0 11px;
  gap: 3px;
  border-style: dashed;
  border-color: #c2cfb9;
  background: rgba(255, 255, 255, 0.72);
  color: #2a5f43;
}
.pet-pill-plus {
  font-size: 14px;
  font-weight: 800;
}
.pet-pill-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  overflow: hidden;
  background: #eef2e8;
  line-height: 0;
}
.pet-pill-name {
  max-width: 76px;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 2. 实体质感「宠物身份证主卡」 */
.id-card {
  position: relative;
  overflow: hidden;
  padding: 16px 16px 14px;
  border: 1px solid #d7e2ca;
  border-radius: 24px;
  background: linear-gradient(136deg, #fcfbf4 0%, #eff5e7 54%, #e2edd8 100%);
  box-shadow: 0 14px 28px -18px rgba(34, 62, 42, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.85);
}
.id-glow-gold {
  position: absolute;
  top: -36px;
  right: -28px;
  width: 148px;
  height: 148px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(235, 198, 118, 0.34) 0%, rgba(235, 198, 118, 0) 70%);
  pointer-events: none;
}
.id-glow-sage {
  position: absolute;
  bottom: -44px;
  left: -24px;
  width: 136px;
  height: 136px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(143, 194, 152, 0.24) 0%, rgba(143, 194, 152, 0) 70%);
  pointer-events: none;
}
.id-seal {
  position: absolute;
  right: 16px;
  bottom: 42px;
  font-size: 64px;
  line-height: 1;
  color: rgba(29, 74, 54, 0.055);
  pointer-events: none;
}

.id-head {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}
.id-brand {
  display: flex;
  align-items: center;
  gap: 6px;
}
.id-crest {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: linear-gradient(135deg, #d7a64c 0%, #f1d38c 55%, #be8a32 100%);
  color: #3a2406;
  font-size: 10px;
  font-weight: 900;
}
.id-brand-text {
  font-size: 12.5px;
  font-weight: 850;
  letter-spacing: 0.4px;
  color: #1f4834;
}
.id-status {
  padding: 2.5px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 750;
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid #cce0c4;
  color: #215b3d;
}
.id-status.available {
  border-color: #e6d4ae;
  color: #8f5c14;
}

.id-body {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 14px;
}
.id-portrait {
  flex: none;
  padding: 3px;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: 0 6px 16px -10px rgba(26, 48, 34, 0.26);
  line-height: 0;
  overflow: hidden;
}
.id-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.id-name-line {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 8px;
}
.id-name {
  font-size: 22px;
  font-weight: 900;
  color: #163224;
  line-height: 1.15;
}
.id-sub-meta {
  font-size: 12px;
  font-weight: 650;
  color: #5b6e5f;
}
.id-breed {
  font-size: 12px;
  color: #4b6051;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.id-number-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  align-self: flex-start;
  max-width: 100%;
  margin: 4px 0 0;
  padding: 4px 9px;
  border: 1px solid rgba(29, 74, 54, 0.14);
  border-radius: 8px;
  background: rgba(29, 74, 54, 0.06);
  line-height: 16px;
}
.id-number-chip::after { border: 0; }
.id-number-prefix {
  font-size: 10px;
  font-weight: 800;
  color: #5b7263;
}
.id-number-val {
  font-size: 12.5px;
  font-weight: 800;
  color: #194530;
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}
.id-number-copy {
  margin-left: 2px;
  font-size: 10px;
  font-weight: 700;
  color: #2b6e4b;
}
.id-number-empty {
  margin-top: 4px;
  font-size: 11.5px;
  color: #748175;
}

.id-error {
  position: relative;
  z-index: 2;
  display: block;
  margin-top: 8px;
  font-size: 12px;
  color: #b44329;
}

.id-foot {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 15px;
  padding-top: 11px;
  border-top: 1px solid rgba(182, 200, 168, 0.65);
}
.id-foot-note {
  font-size: 11px;
  font-weight: 600;
  color: #5b6d5f;
}
.id-pass-btn {
  flex: none;
  margin: 0;
  padding: 5px 13px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #1d4a36 0%, #276046 100%);
  color: #fae5b2;
  font-size: 11.5px;
  font-weight: 800;
  line-height: 18px;
  box-shadow: 0 6px 14px -8px rgba(20, 58, 39, 0.6);
}
.id-pass-btn::after { border: 0; }

/* 3. 临期行程登机牌条 */
.next-trip-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 12px 0 0;
  padding: 11px 14px;
  border: 1px solid #cce0ef;
  border-radius: 18px;
  background: linear-gradient(135deg, #edf6fc 0%, #f7fbfe 100%);
  text-align: left;
  box-shadow: 0 8px 18px -16px rgba(32, 84, 128, 0.35);
  box-sizing: border-box;
}
.next-trip-bar::after { border: 0; }
.next-trip-left {
  flex: 1;
  min-width: 0;
}
.next-trip-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.next-trip-tag {
  flex: none;
  padding: 1.5px 6px;
  border-radius: 5px;
  background: #22649a;
  color: #ffffff;
  font-size: 10px;
  font-weight: 800;
  line-height: 14px;
}
.next-trip-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 800;
  color: #173a56;
}
.next-trip-sub {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: #56738c;
}
.next-trip-go {
  flex: none;
  font-size: 12px;
  font-weight: 800;
  color: #22649a;
}

/* 4. 2x2 专项档案宫格 */
.archive-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}
.archive-tile {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 112px;
  margin: 0;
  padding: 13px 13px 12px;
  border: 1px solid #e6eae0;
  border-radius: 20px;
  background: #ffffff;
  text-align: left;
  box-shadow: 0 8px 20px -16px rgba(32, 50, 36, 0.22);
  box-sizing: border-box;
  transition: transform 0.14s ease;
}
.archive-tile::after { border: 0; }
.card-pressed {
  transform: scale(0.98);
}

.tile-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}
.tile-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
}
.tile-icon.med { background: #eaf6f0; }
.tile-icon.travel { background: #ebf3fc; }
.tile-icon.album { background: #fdf4e4; }
.tile-icon.more { background: #f3eefb; }

.tile-count {
  font-size: 12px;
  font-weight: 800;
}
.tile-count.med { color: #1f6845; }
.tile-count.travel { color: #225c91; }
.tile-count.album { color: #9c6218; }
.tile-count.more { color: #633e99; }

.tile-copy {
  margin-top: 12px;
  width: 100%;
}
.tile-title {
  display: block;
  font-size: 15px;
  font-weight: 850;
  color: #1a3124;
  line-height: 1.25;
}
.tile-desc {
  display: block;
  margin-top: 3px;
  font-size: 11.5px;
  color: #707c72;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 空态卡片 */
.empty-card {
  margin-top: 8px;
}
.empty-body {
  padding: 12px 0 18px;
}
.empty-title {
  display: block;
  font-size: 19px;
  font-weight: 850;
  color: #173325;
  margin-bottom: 6px;
}
.empty-desc {
  display: block;
  font-size: 12.5px;
  color: #5b6d5f;
  line-height: 1.6;
}
.id-empty-btn {
  width: 100%;
  min-height: 44px;
  border: 0;
  border-radius: 14px;
  background: linear-gradient(135deg, #1d4a36 0%, #276046 100%);
  color: #fae5b2;
  font-size: 14.5px;
  font-weight: 800;
}
.id-empty-btn::after { border: 0; }

/* 亮证核验码弹窗 */
.identity-overlay {
  position: fixed;
  z-index: 100;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--tab-start, 24px) 18px max(16px, env(safe-area-inset-bottom));
}
.overlay-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(20, 34, 24, 0.52);
}
.identity-dialog {
  position: relative;
  width: 100%;
  max-width: 348px;
  padding: 18px 18px 16px;
  border-radius: 24px;
  background: #ffffff;
  box-shadow: 0 18px 40px rgba(18, 36, 24, 0.22);
}
.dialog-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.dialog-title {
  display: block;
  font-size: 16.5px;
  font-weight: 850;
  color: #183224;
}
.dialog-number {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  font-weight: 700;
  color: #296346;
  font-variant-numeric: tabular-nums;
}
button.dialog-close {
  flex: none;
  min-height: 32px;
  font-size: 13px;
}
.dialog-tip {
  display: block;
  margin-top: 10px;
  text-align: center;
  font-size: 11.5px;
  color: #707d72;
  line-height: 1.5;
}
</style>
