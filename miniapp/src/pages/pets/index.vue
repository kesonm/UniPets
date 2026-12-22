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
import { identityModels, listPets, openIdentityScan } from '../../lib/pets'
import { identifiableSpecies, petScanMode, scanLabels, type IdentityModels } from '../../lib/pet-identity'
import { pageLoad } from '../../lib/page'
import { bookingLabel } from '../../lib/travel'
import { useTabPage } from '../../lib/tab-page'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import PetImage from '../../components/PetImage.vue'
import PetIdentityCodes from '../../components/PetIdentityCodes.vue'

const tabLayout = useTabPage('pages/pets/index')
const pets = ref<Pet[]>([])
const selectedId = ref('')
const selected = computed(() => pets.value.find(pet => pet.id === selectedId.value))
const speciesNames = { cat: '猫咪', dog: '狗狗', other: '其他宠物' }

const records = ref<PetRecords | null>(null)
const models = ref<IdentityModels>()
const sheet = ref<'codes' | null>(null)
const mode = computed(() => petScanMode(selected.value, models.value))
const canIdentify = computed(() => identifiableSpecies(pets.value, models.value).length > 0)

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
  if (!p) return '记录照片与成长日记'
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
  else void loadPetRecords(selectedId.value)
  models.value = undefined
  if (!owned.some(pet => pet.species !== 'other')) return
  const result = await identityModels()
  if (version === loadVersion && user.value?.id === owner) models.value = result
}

const { loading, error, refresh } = pageLoad(load, () => {
  ++loadVersion
  ++recordsVersion
  sheet.value = null
  pets.value = []
  selectedId.value = ''
  records.value = null
  models.value = undefined
})

watch(selectedId, nextId => {
  sheet.value = null
  records.value = null
  if (nextId && user.value) void loadPetRecords(nextId)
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

function identify() {
  openIdentityScan('identify', undefined, id => {
    if (pets.value.some(pet => pet.id === id)) selectedId.value = id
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
        <!-- 1. 顶部多宠横滑头像切换条 -->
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

        <!-- 2. 暖阳香槟特种艺术纸实体质感「宠物身份证主卡」 -->
        <view class="id-card">
          <image class="id-bg" src="/static/pet-id-card-bg.webp" mode="aspectFill" aria-hidden="true" />
          <view class="id-veil" aria-hidden="true" />
          <view class="id-inset-frame" aria-hidden="true" />

          <view class="id-inner">
            <view class="id-head">
              <view class="id-brand">
                <view class="id-crest"><text>✦</text></view>
                <text class="id-brand-text">拼宠宠 · 宠物身份证</text>
              </view>
              <text :class="['id-status', { available: mode === 'enroll' || mode === 'upgrade' }]">
                {{ mode === 'upgrade' ? '待补录特征' : selected.identityNumber ? '已签发' : mode === 'enroll' ? '待登记' : '电子档案' }}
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
                  {{ mode !== 'enroll' ? '当前宠物使用电子档案号管理' : selected.species === 'cat' ? '登记面部与鼻纹后生成专属证号' : '登记鼻纹后生成专属证号' }}
                </text>
              </view>
            </view>

            <view class="id-foot">
              <button v-if="mode && selected.identityNumber" id="verify-nose" class="id-pass-btn secondary"
                @tap="openIdentityScan(mode, selected.id)">{{ scanLabels[mode] }} ›</button>
              <text v-else class="id-foot-note">{{ selected.identityNumber ? '查看二维码和条形码' : mode === 'enroll' ? '自动连拍，检查重复登记' : '查看基本信息和备注' }}</text>
              <button v-if="selected.identityNumber" id="show-pet-pass" class="id-pass-btn" @tap="sheet = 'codes'">
                出示亮证码 ›
              </button>
              <button v-else-if="mode" id="scan-nose" class="id-pass-btn" @tap="openIdentityScan(mode, selected.id)">
                自动扫描登记 ›
              </button>
              <button v-else class="id-pass-btn" @tap="openArchive('资料')">查看资料 ›</button>
            </view>
          </view>
        </view>

        <button v-if="canIdentify" id="identify-pet" class="identify-pet" hover-class="card-pressed" @tap="identify">
          <image class="dossier-icon" src="/static/icons/identity-card.png" mode="aspectFit" aria-hidden="true" />
          <view class="dossier-copy">
            <text class="dossier-title">识别我的宠物</text>
            <text class="dossier-desc">拍摄宠物，在本账号内查找对应的身份证</text>
          </view>
          <view class="dossier-chevron" aria-hidden="true" />
        </button>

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

        <!-- 4. 精装「宠物档案目录」统一单卡列表（高定纸感 × 深森绿鎏金双色线框） -->
        <view class="dossier-card">
          <view class="dossier-head">
            <view class="dossier-head-left">
              <text class="dossier-head-en">ARCHIVE</text>
              <text class="dossier-head-title">专属档案</text>
            </view>
            <text class="dossier-head-pet">{{ selected.name }}</text>
          </view>

          <view class="dossier-list">
            <button class="dossier-row" hover-class="row-pressed" @tap="openArchive('病历诊断')">
              <view class="dossier-medallion">
                <image class="dossier-icon" src="/static/icons/dossier-medical.png" mode="aspectFit" aria-hidden="true" />
              </view>
              <view class="dossier-copy">
                <text class="dossier-title">病历与诊断</text>
                <text class="dossier-desc">{{ latestMedicalSummary }}</text>
              </view>
              <view class="dossier-right">
                <text :class="['dossier-badge', { muted: !medicalList.length }]">{{ medicalList.length }} 份</text>
                <view class="dossier-chevron" aria-hidden="true" />
              </view>
            </button>

            <view class="dossier-divider" />

            <button class="dossier-row" hover-class="row-pressed" @tap="openArchive('出行票夹')">
              <view class="dossier-medallion">
                <image class="dossier-icon" src="/static/icons/dossier-travel.png" mode="aspectFit" aria-hidden="true" />
              </view>
              <view class="dossier-copy">
                <text class="dossier-title">出行票夹</text>
                <text class="dossier-desc">{{ latestTravelSummary }}</text>
              </view>
              <view class="dossier-right">
                <text :class="['dossier-badge', { muted: !travelCount }]">{{ travelCount }} 张</text>
                <view class="dossier-chevron" aria-hidden="true" />
              </view>
            </button>

            <view class="dossier-divider" />

            <button class="dossier-row" hover-class="row-pressed" @tap="openArchive('相册')">
              <view class="dossier-medallion">
                <image class="dossier-icon" src="/static/icons/dossier-album.png" mode="aspectFit" aria-hidden="true" />
              </view>
              <view class="dossier-copy">
                <text class="dossier-title">相册与成长</text>
                <text class="dossier-desc">{{ albumSummary }}</text>
              </view>
              <view class="dossier-right">
                <text :class="['dossier-badge', { muted: !(selected.assetCount ?? 0) }]">{{ selected.assetCount ?? 0 }} 张</text>
                <view class="dossier-chevron" aria-hidden="true" />
              </view>
            </button>

            <view class="dossier-divider" />

            <button class="dossier-row" hover-class="row-pressed" @tap="openArchive(otherEngagements.length ? '预约活动' : '资料')">
              <view class="dossier-medallion">
                <image class="dossier-icon" src="/static/icons/dossier-archive.png" mode="aspectFit" aria-hidden="true" />
              </view>
              <view class="dossier-copy">
                <text class="dossier-title">预约与完整档案</text>
                <text class="dossier-desc">{{ engagementSummary }}</text>
              </view>
              <view class="dossier-right">
                <text :class="['dossier-badge', { muted: !otherEngagements.length }]">
                  {{ otherEngagements.length ? otherEngagements.length + ' 项' : '查看' }}
                </text>
                <view class="dossier-chevron" aria-hidden="true" />
              </view>
            </button>
          </view>
        </view>
      </template>

      <!-- 空态：香槟特种纸精装建档卡 -->
      <view v-else-if="!loading && !error" class="id-card empty-card">
        <image class="id-bg" src="/static/pet-id-card-bg.webp" mode="aspectFill" aria-hidden="true" />
        <view class="id-veil" aria-hidden="true" />
        <view class="id-inset-frame" aria-hidden="true" />
        <view class="id-inner">
          <view class="id-head">
            <view class="id-brand">
              <view class="id-crest"><text>✦</text></view>
              <text class="id-brand-text">拼宠宠 · 宠物身份证</text>
            </view>
          </view>
          <view class="empty-body">
            <text class="empty-title">为毛孩子定制专属身份证</text>
            <text class="empty-desc">为狗狗登记鼻纹，为猫咪登记面部与鼻纹。还可以管理病历、诊断记录和出行票夹。</text>
          </view>
          <button id="create-first-pet" class="id-empty-btn" @tap="createPet">立即创建宠物身份证 ›</button>
        </view>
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
          <text class="dialog-tip">二维码和条形码对应同一证号，请仅向可信人员出示。</text>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.wallet-page {
  min-height: 100vh;
  background: #fffdf8;
}
.guest-state, .initial-state {
  padding-top: var(--tab-row-height, 40px);
}

/* 1. 顶部多宠横滑切换栏 */
.pet-switcher-bar {
  margin-bottom: 14px;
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
  border: 1px solid #ebe2d0;
  border-radius: 999px;
  background: #ffffff;
  color: #554c3c;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 4px 12px -10px rgba(72, 54, 24, 0.2);
}
.pet-pill::after { border: 0; }
.pet-pill.active {
  border-color: #1c4a35;
  background: linear-gradient(135deg, #1d4a36 0%, #275e45 100%);
  color: #fae5b2;
  box-shadow: 0 6px 14px -8px rgba(24, 66, 46, 0.55);
}
.pet-pill.add {
  padding: 0 11px;
  gap: 3px;
  border-style: dashed;
  border-color: #d4c4a2;
  background: #fffcf5;
  color: #7d5b28;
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
  background: #f4efe4;
  line-height: 0;
}
.pet-pill-name {
  max-width: 76px;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 2. 暖阳香槟特种艺术纸实体质感「宠物身份证主卡」 */
.id-card {
  position: relative;
  overflow: hidden;
  border: 1px solid #e3d5b7;
  border-radius: 24px;
  background: #f5eee0;
  box-shadow: 0 16px 32px -20px rgba(84, 62, 28, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.78);
}
.id-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
/* 极轻暖光通透层：完整保留纸张肌理、晨光叶影与右侧烫金爪印桂冠防伪徽章 */
.id-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    112deg,
    rgba(255, 251, 242, 0.34) 0%,
    rgba(255, 250, 238, 0.14) 55%,
    rgba(255, 249, 236, 0.04) 100%
  );
  pointer-events: none;
}
/* 精装实体卡片内嵌细鎏金边线 */
.id-inset-frame {
  position: absolute;
  inset: 7px;
  border: 1px solid rgba(186, 150, 88, 0.28);
  border-radius: 17px;
  pointer-events: none;
  z-index: 1;
}
.id-inner {
  position: relative;
  z-index: 2;
  padding: 18px 18px 16px;
}

.id-head {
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
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: linear-gradient(135deg, #1d4a36 0%, #143627 100%);
  color: #f6d78e;
  font-size: 9.5px;
  font-weight: 900;
  box-shadow: 0 3px 8px -4px rgba(18, 52, 36, 0.55);
}
.id-brand-text {
  font-size: 12.5px;
  font-weight: 850;
  letter-spacing: 0.45px;
  color: #1a3f2d;
}
.id-status {
  padding: 2.5px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 750;
  background: rgba(255, 253, 248, 0.84);
  border: 1px solid rgba(188, 155, 96, 0.36);
  color: #1f563a;
}
.id-status.available {
  color: #8f5712;
}

.id-body {
  display: flex;
  align-items: center;
  gap: 14px;
}
.id-portrait {
  flex: none;
  padding: 3.5px;
  border-radius: 18px;
  border: 1px solid rgba(212, 186, 136, 0.65);
  background: #ffffff;
  box-shadow: 0 8px 18px -12px rgba(68, 48, 20, 0.32);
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
  color: #183426;
  line-height: 1.15;
}
.id-sub-meta {
  font-size: 12px;
  font-weight: 700;
  color: #6b5d47;
}
.id-breed {
  font-size: 12px;
  color: #5c513f;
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
  border: 1px solid rgba(188, 152, 92, 0.42);
  border-radius: 8px;
  background: rgba(255, 252, 245, 0.8);
  line-height: 16px;
}
.id-number-chip::after { border: 0; }
.id-number-prefix {
  font-size: 10px;
  font-weight: 850;
  color: #9b6c2c;
}
.id-number-val {
  font-size: 12.5px;
  font-weight: 850;
  color: #1c3f2e;
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}
.id-number-copy {
  margin-left: 2px;
  font-size: 10px;
  font-weight: 750;
  color: #9e5714;
}
.id-number-empty {
  margin-top: 4px;
  font-size: 11.5px;
  color: #776951;
}

.id-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 15px;
  padding-top: 11px;
  border-top: 1px solid rgba(186, 154, 98, 0.3);
}
.id-foot-note {
  font-size: 11px;
  font-weight: 650;
  color: #6d5f49;
}
.id-pass-btn {
  flex: none;
  margin: 0;
  padding: 5px 13px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #1d4a36 0%, #285f46 100%);
  color: #fae5b2;
  font-size: 11.5px;
  font-weight: 800;
  line-height: 18px;
  box-shadow: 0 6px 14px -8px rgba(20, 58, 39, 0.6);
}
.id-pass-btn::after { border: 0; }
.id-pass-btn.secondary {
  color: #1d4a36;
  background: #fffdf8;
  box-shadow: inset 0 0 0 1px #d3bf96;
}
.identify-pet {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
  padding: 12px 16px;
  text-align: left;
  border-radius: 18px;
  border-color: #dedfcf;
  background: #f3f7ef;
}

/* 3. 临期出行登机牌条（统一暖香槟 × 深森绿气质） */
.next-trip-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 12px 0 0;
  padding: 12px 15px;
  border: 1px solid #e6dac2;
  border-radius: 18px;
  background: linear-gradient(135deg, #fdfaf2 0%, #ffffff 100%);
  text-align: left;
  box-shadow: 0 8px 18px -16px rgba(72, 54, 24, 0.24);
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
  background: #1d4a36;
  color: #fae5b2;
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
  color: #193729;
}
.next-trip-sub {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: #776b57;
}
.next-trip-go {
  flex: none;
  font-size: 12px;
  font-weight: 800;
  color: #1f543b;
}

/* 4. 精装「专属档案」高定暖香槟目录单卡 */
.dossier-card {
  margin-top: 16px;
  overflow: hidden;
  border: 1px solid #e9dec8;
  border-radius: 24px;
  background: linear-gradient(180deg, #fffefb 0%, #fcf9f2 100%);
  box-shadow: 0 14px 32px -22px rgba(78, 58, 24, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.92);
}
.dossier-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 14px 18px 11px;
  border-bottom: 1px solid rgba(214, 198, 168, 0.34);
}
.dossier-head-left {
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.dossier-head-en {
  font-size: 9.5px;
  font-weight: 850;
  letter-spacing: 1.5px;
  color: #b48a44;
}
.dossier-head-title {
  font-size: 13px;
  font-weight: 850;
  color: #1a3f2d;
  letter-spacing: 0.2px;
}
.dossier-head-pet {
  font-size: 11.5px;
  font-weight: 650;
  color: #93866f;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dossier-list {
  padding: 4px 0 6px;
}
.dossier-row {
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  min-height: 68px;
  margin: 0;
  padding: 12px 18px 12px 16px;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
  box-sizing: border-box;
  transition: background-color 0.14s ease;
}
.dossier-row::after { border: 0; }
.dossier-divider {
  height: 1px;
  margin: 0 18px 0 71px;
  background: linear-gradient(90deg, rgba(212, 194, 160, 0.42) 0%, rgba(212, 194, 160, 0.14) 100%);
}
.row-pressed {
  background: rgba(242, 234, 218, 0.48);
}
.card-pressed {
  transform: scale(0.985);
}

.dossier-medallion {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border-radius: 14px;
  border: 1px solid rgba(212, 190, 146, 0.46);
  background: radial-gradient(circle at 28% 24%, #ffffff 0%, #f6efe0 100%);
  box-shadow: 0 4px 10px -6px rgba(96, 72, 32, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.9);
}
.dossier-icon {
  display: block;
  width: 22px;
  height: 22px;
}
.dossier-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dossier-title {
  font-size: 15px;
  font-weight: 850;
  color: #183426;
  letter-spacing: -0.1px;
  line-height: 1.25;
}
.dossier-desc {
  font-size: 11.5px;
  color: #847a69;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.4;
}
.dossier-right {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.dossier-badge {
  padding: 2.5px 9px;
  border-radius: 999px;
  background: #f4eee0;
  border: 1px solid rgba(206, 184, 140, 0.36);
  font-size: 11.5px;
  font-weight: 800;
  color: #1d4c36;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}
.dossier-badge.muted {
  background: rgba(244, 239, 228, 0.58);
  border-color: rgba(212, 198, 170, 0.24);
  color: #8f8470;
  font-weight: 650;
}
.dossier-chevron {
  width: 6.5px;
  height: 6.5px;
  border-top: 1.6px solid #ba9d6b;
  border-right: 1.6px solid #ba9d6b;
  transform: rotate(45deg);
  margin-right: 1px;
}

/* 空态卡片 */
.empty-card {
  margin-top: 8px;
}
.empty-body {
  padding: 10px 0 18px;
}
.empty-title {
  display: block;
  font-size: 19px;
  font-weight: 900;
  color: #183426;
  margin-bottom: 6px;
}
.empty-desc {
  display: block;
  font-size: 12.5px;
  color: #635743;
  line-height: 1.6;
}
.id-empty-btn {
  width: 100%;
  min-height: 44px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #1d4a36 0%, #285f46 100%);
  color: #fae5b2;
  font-size: 14.5px;
  font-weight: 850;
  box-shadow: 0 10px 20px -12px rgba(20, 58, 39, 0.6);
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
  border: 1px solid #e6dac2;
  border-radius: 24px;
  background: #fffdf8;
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
  font-weight: 750;
  color: #9b6c2c;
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
  color: #746c5e;
  line-height: 1.5;
}
</style>
