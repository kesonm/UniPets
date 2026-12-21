<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import type { Pet } from '../../../../src/lib/types'
import {
  engagementNames,
  healthNames,
  type HealthKind,
  type HealthRecord,
  type PetRecords,
  type PetTravelBooking,
} from '../../../../src/h5/business'
import { api, confirm, genderNames, go, toast, today, user } from '../../lib/client'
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
const shortcuts = [
  { tab: '相册', label: '相册', icon: 'picture' },
  { tab: '成长记忆', label: '成长记忆', icon: 'account-pets' },
  { tab: '健康', label: '完整病历', icon: 'entry-medical' },
]

const records = ref<PetRecords | null>(null)
const recordsLoading = ref(false)
const recordsError = ref('')
const recordTab = ref<'medical' | 'travel' | 'other'>('medical')

const healthKindOptions: { id: HealthKind; label: string }[] = [
  { id: 'case', label: '病历' },
  { id: 'diagnosis', label: '诊断记录' },
  { id: 'exam', label: '体检' },
  { id: 'consultation', label: '问诊' },
  { id: 'medicine', label: '用药' },
  { id: 'care', label: '养护' },
]

const models = ref<string[] | null>(null)
const sheet = ref<'pets' | 'codes' | 'addMedical' | null>(null)
const { busy, run, error: enrollmentError } = submitAction()
const scanTarget = ref('')

// 新增病历/诊断表单
const formKind = ref<HealthKind>('case')
const formDate = ref(today())
const formTitle = ref('')
const formHospital = ref('')
const formDoctor = ref('')
const formDiagnosis = ref('')
const formTreatment = ref('')
const formNote = ref('')

const registration = computed(() => {
  const pet = selected.value
  if (pet?.identityNumber) return 'issued'
  if (!pet || pet.species === 'other') return 'unavailable'
  if (models.value === null) return 'unknown'
  return models.value.includes(pet.species) ? 'available' : 'unavailable'
})

const medicalList = computed<HealthRecord[]>(() => records.value?.health ?? [])
const travelBookings = computed<PetTravelBooking[]>(() => records.value?.travelBookings ?? [])
const travelEngagements = computed(() =>
  (records.value?.engagements ?? []).filter(item => item.module === 'travel'),
)
const otherEngagements = computed(() =>
  (records.value?.engagements ?? []).filter(item => item.module !== 'travel'),
)
const travelTotalCount = computed(() => travelBookings.value.length + travelEngagements.value.length)

let loadVersion = 0
let recordsVersion = 0

async function loadPetRecords(petId: string) {
  const ver = ++recordsVersion
  if (!petId || !user.value) {
    records.value = null
    recordsError.value = ''
    return
  }
  recordsLoading.value = true
  recordsError.value = ''
  try {
    const data = await api<PetRecords>('/h5/pet-records/' + petId)
    if (ver === recordsVersion && selectedId.value === petId) {
      records.value = data
    }
  } catch (cause) {
    if (ver === recordsVersion) {
      recordsError.value = cause instanceof Error ? cause.message : '档案记录加载失败'
    }
  } finally {
    if (ver === recordsVersion) recordsLoading.value = false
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
  recordsError.value = ''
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

function choosePet(id: string) {
  selectedId.value = id
  sheet.value = null
}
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

function openAddMedical(defaultKind: HealthKind = 'case') {
  formKind.value = defaultKind
  formDate.value = today()
  formTitle.value = ''
  formHospital.value = ''
  formDoctor.value = ''
  formDiagnosis.value = ''
  formTreatment.value = ''
  formNote.value = ''
  enrollmentError.value = ''
  sheet.value = 'addMedical'
}

function submitMedical() {
  const pet = selected.value
  if (!pet || !formTitle.value.trim()) return
  return run(async () => {
    await api(`/h5/pet-records/${pet.id}/health`, 'POST', {
      kind: formKind.value,
      happenedOn: formDate.value,
      title: formTitle.value.trim(),
      hospital: formHospital.value.trim() || null,
      doctor: formDoctor.value.trim() || null,
      diagnosis: formDiagnosis.value.trim() || null,
      treatment: formTreatment.value.trim() || null,
      note: formNote.value.trim(),
    })
    sheet.value = null
    toast('已记录到宠物身份证')
    await loadPetRecords(pet.id)
  })
}

function removeMedical(rec: HealthRecord) {
  const pet = selected.value
  if (!pet) return
  return run(async () => {
    if (!(await confirm('删除记录', `确认删除「${rec.title}」？`))) return
    await api(`/h5/pet-records/${pet.id}/health/${rec.id}`, 'DELETE')
    toast('记录已删除')
    await loadPetRecords(pet.id)
  })
}
</script>

<template>
  <view class="screen tab-screen identity-page" :style="tabLayout">
    <view v-if="!user" class="guest-state"><LoginCard /></view>
    <template v-else>
      <view v-if="selected" class="passport">
        <view class="passport-head">
          <UiIcon name="identity-card" :size="18" />
          <text>宠物身份证</text>
        </view>
        <view class="pet-overview">
          <view class="portrait"><PetImage :key="selected.id" :asset-id="selected.avatarAssetId" :size="96" /></view>
          <view class="pet-bio">
            <view class="pet-name-row">
              <text class="pet-name">{{ selected.name }}</text>
              <button
                v-if="pets.length > 1"
                id="switch-pet"
                class="text-button switch-pet"
                :disabled="busy"
                :aria-label="'切换宠物，当前是' + selected.name"
                @tap="sheet = 'pets'"
              >切换<UiIcon name="down" :size="11" /></button>
            </view>
            <text class="pet-kind">{{ speciesNames[selected.species] }}{{ selected.breed ? ' · ' + selected.breed : '' }}</text>
            <view v-if="selected.gender !== 'unknown' || selected.birthday" class="pet-facts">
              <text v-if="selected.gender !== 'unknown'">{{ genderNames[selected.gender] }}</text>
              <text v-if="selected.birthday">{{ selected.birthday }} 生</text>
            </view>
            <text v-if="registration === 'issued' || registration === 'available'" class="registration-status">
              {{ registration === 'issued' ? '已签发宠物身份证' : '待登记鼻纹' }}
            </text>
          </view>
        </view>
        <view v-if="selected.identityNumber" class="identity-number-row">
          <text class="number-label">身份证号</text>
          <text class="identity-number" user-select>{{ selected.identityNumber }}</text>
          <button id="copy-pet-number" class="text-button copy-number" aria-label="复制宠物身份证号" @tap="copyNumber">复制</button>
        </view>
        <text v-else-if="registration === 'unavailable'" class="registration-note">这类宠物暂未开放鼻纹登记，档案记录仍可正常关联。</text>
        <text v-if="enrollmentError && scanTarget === selected.id && sheet !== 'addMedical'" class="error" role="alert">{{ enrollmentError }}</text>

        <view class="passport-stats">
          <button class="passport-stat" @tap="recordTab = 'medical'">
            <text class="stat-num">{{ medicalList.length }}</text>
            <text class="stat-label">病历诊断</text>
          </button>
          <button class="passport-stat" @tap="recordTab = 'travel'">
            <text class="stat-num">{{ travelTotalCount }}</text>
            <text class="stat-label">出行购票</text>
          </button>
          <button class="passport-stat" @tap="recordTab = 'other'">
            <text class="stat-num">{{ otherEngagements.length }}</text>
            <text class="stat-label">预约与活动</text>
          </button>
        </view>

        <button v-if="registration === 'issued'" id="show-pet-pass" class="primary passport-action" @tap="sheet = 'codes'">出示宠物身份证</button>
        <button v-else-if="registration === 'available'" id="scan-nose" class="primary passport-action" :disabled="busy" @tap="enroll">
          {{ busy ? '正在识别鼻纹…' : '扫描鼻纹生成宠物身份证' }}
        </button>
        <button v-else-if="registration === 'unknown' && loading" class="primary passport-action" disabled>正在查询登记状态…</button>
        <button v-else id="open-pet-archive" class="primary passport-action" @tap="openArchive()">查看完整档案</button>
      </view>

      <view v-else-if="!loading && !error" class="passport empty-passport">
        <view class="passport-head"><UiIcon name="identity-card" :size="18" /><text>宠物身份证</text></view>
        <view class="empty-body">
          <text class="empty-title">还没有宠物身份证</text>
          <text class="sub">先创建宠物档案，即可绑定病历、诊断记录和宠物出行购票记录。</text>
        </view>
        <button id="create-first-pet" class="primary passport-action" @tap="createPet">创建第一份宠物身份证</button>
      </view>

      <view v-if="error || (!selected && loading)" :class="{ 'initial-state': !selected }">
        <LoadState :error="error" :loading="loading" @retry="refresh" />
      </view>

      <template v-if="selected">
        <view class="pet-shortcuts">
          <button v-for="item in shortcuts" :key="item.tab" class="pet-shortcut" @tap="openArchive(item.tab)">
            <view class="shortcut-icon"><UiIcon :name="item.icon" :size="20" /></view>
            <text>{{ item.label }}</text>
          </button>
        </view>

        <!-- 身份证关联信息区：病历与诊断 / 出行购票 / 预约活动 -->
        <view class="dossier-section">
          <view class="dossier-tabs" role="tablist">
            <button :class="['dossier-tab', { active: recordTab === 'medical' }]" @tap="recordTab = 'medical'">
              病历与诊断 <text class="tab-count">{{ medicalList.length }}</text>
            </button>
            <button :class="['dossier-tab', { active: recordTab === 'travel' }]" @tap="recordTab = 'travel'">
              出行购票 <text class="tab-count">{{ travelTotalCount }}</text>
            </button>
            <button :class="['dossier-tab', { active: recordTab === 'other' }]" @tap="recordTab = 'other'">
              医疗与活动 <text class="tab-count">{{ otherEngagements.length }}</text>
            </button>
          </view>

          <view v-if="recordsError" class="dossier-empty">
            <text class="dossier-empty-text">{{ recordsError }}</text>
            <button class="dossier-action-btn" @tap="loadPetRecords(selected.id)">重新加载</button>
          </view>
          <view v-else-if="recordsLoading && !records" class="dossier-empty">
            <text class="dossier-empty-text">正在读取身份证关联档案…</text>
          </view>

          <!-- 1. 病历与诊断记录 -->
          <template v-else-if="recordTab === 'medical'">
            <view class="dossier-bar">
              <text class="dossier-bar-hint">支持登记病历、诊断结论、体检与用药</text>
              <button class="dossier-add-btn" @tap="openAddMedical('case')">+ 登记病历/诊断</button>
            </view>

            <view v-if="medicalList.length" class="dossier-list">
              <view v-for="rec in medicalList" :key="rec.id" class="med-card">
                <view class="med-head">
                  <text :class="['med-kind', rec.kind]">{{ healthNames[rec.kind] || rec.kind }}</text>
                  <text class="med-date">{{ rec.happenedOn }}</text>
                </view>
                <text class="med-title">{{ rec.title }}</text>
                <view v-if="rec.hospital || rec.doctor" class="med-meta">
                  <text v-if="rec.hospital">就诊医院：{{ rec.hospital }}</text>
                  <text v-if="rec.doctor">医生：{{ rec.doctor }}</text>
                </view>
                <view v-if="rec.diagnosis" class="med-box diagnosis">
                  <text class="med-box-label">诊断结论</text>
                  <text class="med-box-text">{{ rec.diagnosis }}</text>
                </view>
                <view v-if="rec.treatment" class="med-box treatment">
                  <text class="med-box-label">治疗 / 用药方案</text>
                  <text class="med-box-text">{{ rec.treatment }}</text>
                </view>
                <text v-if="rec.note" class="med-note">{{ rec.note }}</text>
                <view class="med-foot">
                  <button class="med-del" :disabled="busy" @tap="removeMedical(rec)">删除</button>
                </view>
              </view>
            </view>
            <view v-else class="dossier-empty">
              <text class="dossier-empty-title">暂无病历与诊断记录</text>
              <text class="dossier-empty-text">记录每次就诊病历、医生诊断、体检和用药情况，就医与托运时一键出示。</text>
              <button class="dossier-action-btn" @tap="openAddMedical('case')">登记第一条病历</button>
            </view>
          </template>

          <!-- 2. 宠物出行购票记录 -->
          <template v-else-if="recordTab === 'travel'">
            <view class="dossier-bar">
              <text class="dossier-bar-hint">购票选择宠物身份证后自动同步至此</text>
              <button class="dossier-add-btn" @tap="go('travel')">去出行购票 ›</button>
            </view>

            <view v-if="travelBookings.length || travelEngagements.length" class="dossier-list">
              <button
                v-for="tk in travelBookings"
                :key="tk.id"
                class="ticket-card"
                @tap="go('directory', { module: 'travel', id: tk.itemId })"
              >
                <view class="ticket-top">
                  <text :class="['ticket-type', tk.category]">{{ tk.category === 'hotels' ? '携宠酒店' : '宠物专线购票' }}</text>
                  <text :class="['ticket-status', tk.status]">{{ bookingLabel(tk.status, tk.category === 'hotels') }}</text>
                </view>
                <text class="ticket-title">{{ tk.title }}</text>
                <text v-if="tk.provider" class="ticket-provider">{{ tk.provider }}</text>
                <view class="ticket-meta-grid">
                  <text class="ticket-meta">日期：{{ tk.travelDay }}{{ tk.checkoutDay ? ' 至 ' + tk.checkoutDay : '' }}</text>
                  <text class="ticket-meta ticket-id-line">
                    {{ tk.petIdentityNumber || selected.identityNumber ? '身份证号：' + (tk.petIdentityNumber || selected.identityNumber) : '关联宠物：' + tk.petName }}
                  </text>
                </view>
                <text v-if="tk.details" class="ticket-details">{{ tk.details }}</text>
              </button>

              <button
                v-for="eg in travelEngagements"
                :key="eg.id"
                class="ticket-card"
                @tap="go('directory', { module: eg.module, id: eg.itemId })"
              >
                <view class="ticket-top">
                  <text class="ticket-type activity">出行活动</text>
                  <text class="ticket-status accepted">{{ engagementNames[eg.status] }}</text>
                </view>
                <text class="ticket-title">{{ eg.title }}</text>
                <text v-if="eg.provider" class="ticket-provider">{{ eg.provider }}</text>
                <view class="ticket-meta-grid">
                  <text v-if="eg.startsAt" class="ticket-meta">时间：{{ eg.startsAt.slice(0, 10) }}</text>
                  <text class="ticket-meta ticket-id-line">
                    {{ selected.identityNumber ? '身份证号：' + selected.identityNumber : '关联宠物：' + selected.name }}
                  </text>
                </view>
              </button>
            </view>

            <view v-else class="dossier-empty">
              <text class="dossier-empty-title">暂无出行购票记录</text>
              <text class="dossier-empty-text">在宠物出行频道预订托运专线、携宠酒店或出行套餐时，选择「{{ selected.name }}」的宠物身份证即可自动记录在这里。</text>
              <button class="dossier-action-btn" @tap="go('travel')">去宠物出行看看</button>
            </view>
          </template>

          <!-- 3. 其他医疗预约与参与记录 -->
          <template v-else>
            <view v-if="otherEngagements.length" class="dossier-list">
              <button
                v-for="eg in otherEngagements"
                :key="eg.id"
                class="ticket-card"
                @tap="go('directory', { module: eg.module, id: eg.itemId })"
              >
                <view class="ticket-top">
                  <text class="ticket-type activity">{{ eg.module === 'medical' ? '医疗预约' : eg.module === 'education' ? '升学课程' : '关联参与' }}</text>
                  <text class="ticket-status accepted">{{ engagementNames[eg.status] }}</text>
                </view>
                <text class="ticket-title">{{ eg.title }}</text>
                <text v-if="eg.provider" class="ticket-provider">{{ eg.provider }}</text>
                <text v-if="eg.startsAt || eg.venue" class="ticket-meta">
                  {{ [eg.startsAt ? eg.startsAt.slice(0, 10) : '', eg.venue].filter(Boolean).join(' · ') }}
                </text>
              </button>
            </view>
            <view v-else class="dossier-empty">
              <text class="dossier-empty-title">暂无其他预约或活动记录</text>
              <text class="dossier-empty-text">为「{{ selected.name }}」预约医疗项目、报名宠物升学或线下活动后会显示在这里。</text>
            </view>
          </template>
        </view>

        <view class="archive-links">
          <button v-if="pets.length < 3" id="create-pet" class="text-button" @tap="createPet"><UiIcon name="plus" :size="14" />新建宠物身份证</button>
          <button id="archive-link" class="text-button archive-link" @tap="openArchive()">
            查看完整档案<UiIcon name="right" :size="12" />
          </button>
        </view>
      </template>

      <!-- 弹窗：切换宠物 / 出示宠物身份证码 / 新增病历与诊断 -->
      <view
        v-if="selected && (sheet === 'pets' || sheet === 'addMedical' || (sheet === 'codes' && selected.identityNumber))"
        class="identity-overlay"
      >
        <view class="overlay-backdrop" @tap="sheet = null" @touchmove.stop.prevent />
        <view
          class="identity-dialog"
          role="dialog"
          :aria-label="sheet === 'pets' ? '切换宠物' : sheet === 'addMedical' ? '登记病历与诊断' : '出示宠物身份证'"
        >
          <view class="dialog-head">
            <text class="dialog-title">
              {{ sheet === 'pets' ? '切换宠物' : sheet === 'addMedical' ? '登记病历 / 诊断记录' : selected.name + '的宠物身份证' }}
            </text>
            <button class="text-button dialog-close" aria-label="关闭弹窗" @tap="sheet = null">关闭</button>
          </view>

          <template v-if="sheet === 'pets'">
            <button v-for="pet in pets" :key="pet.id" :id="'choose-' + pet.id" class="pet-option" :aria-pressed="pet.id === selectedId" @tap="choosePet(pet.id)">
              <PetImage :asset-id="pet.avatarAssetId" :size="44" :previewable="false" />
              <view class="option-text">
                <text class="option-name">{{ pet.name }}</text>
                <text class="sub">{{ speciesNames[pet.species] }}{{ pet.breed ? ' · ' + pet.breed : '' }}</text>
                <text v-if="pet.identityNumber" class="option-id">证号 {{ pet.identityNumber }}</text>
              </view>
              <text v-if="pet.id === selectedId" class="current-option">当前</text>
            </button>
          </template>

          <template v-else-if="sheet === 'addMedical'">
            <view class="med-form">
              <text class="med-form-label">记录类型</text>
              <view class="med-kind-chips">
                <button
                  v-for="opt in healthKindOptions"
                  :key="opt.id"
                  :class="['med-kind-chip', { active: formKind === opt.id }]"
                  @tap="formKind = opt.id"
                >{{ opt.label }}</button>
              </view>

              <text class="med-form-label">日期</text>
              <picker mode="date" :value="formDate" @change="formDate = String($event.detail.value)">
                <view class="med-form-input">{{ formDate }}</view>
              </picker>

              <text class="med-form-label">标题（必填）</text>
              <input
                v-model="formTitle"
                class="med-form-input"
                maxlength="100"
                placeholder="如 急性肠胃炎病历 / 年度体检诊断"
              />

              <view class="med-form-row">
                <view class="med-form-col">
                  <text class="med-form-label">就诊医院</text>
                  <input v-model="formHospital" class="med-form-input" maxlength="120" placeholder="选填" />
                </view>
                <view class="med-form-col">
                  <text class="med-form-label">主治医生</text>
                  <input v-model="formDoctor" class="med-form-input" maxlength="60" placeholder="选填" />
                </view>
              </view>

              <text class="med-form-label">诊断结论</text>
              <textarea
                v-model="formDiagnosis"
                class="med-form-area"
                maxlength="500"
                placeholder="填写医生诊断结果、指标异常或体征说明（选填）"
              />

              <text class="med-form-label">治疗 / 用药方案</text>
              <textarea
                v-model="formTreatment"
                class="med-form-area"
                maxlength="1000"
                placeholder="填写处方药品、剂量、复查时间或护理医嘱（选填）"
              />

              <text class="med-form-label">补充备注</text>
              <input v-model="formNote" class="med-form-input" maxlength="1500" placeholder="其他注意事项（选填）" />

              <text v-if="enrollmentError" class="error">{{ enrollmentError }}</text>
              <button class="primary med-submit" :loading="busy" :disabled="busy || !formTitle.trim()" @tap="submitMedical">
                保存到宠物身份证
              </button>
            </view>
          </template>

          <template v-else-if="selected.identityNumber">
            <text class="dialog-number" user-select>身份证号 {{ selected.identityNumber }}</text>
            <PetIdentityCodes :key="selected.id" :pet-id="selected.id" :number="selected.identityNumber" switchable />
          </template>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.guest-state, .initial-state { padding-top: var(--tab-row-height, 40px); }
.passport {
  padding: 0 17px 17px;
  border: 1px solid var(--accent-edge);
  border-radius: 22px;
  background: linear-gradient(135deg, #f7faef, #e9f0de 65%, #deebcf);
  box-shadow: 0 6px 18px rgba(55, 79, 42, 0.07);
}
.passport-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: var(--tab-row-height, 40px);
  margin-right: max(0px, calc(var(--tab-clearance, 0px) - 32px));
  color: var(--accent-ink);
  font-size: 13.5px;
  font-weight: 750;
}
.pet-overview { display: flex; align-items: center; gap: 15px; margin: 5px 0 14px; }
.portrait { display: flex; flex: none; overflow: hidden; padding: 3px; border-radius: 17px; background: var(--paper); line-height: 0; }
.pet-bio, .option-text { flex: 1; min-width: 0; }
.pet-name-row { display: flex; align-items: center; flex-wrap: wrap; gap: 0 6px; }
.pet-name, .dialog-title, .option-name { overflow-wrap: anywhere; }
.pet-name { max-width: 100%; font-size: 23px; font-weight: 850; line-height: 1.2; }
button.switch-pet { flex: none; min-height: 34px; padding: 4px; font-size: 12px; }
.pet-kind { display: block; margin-top: 4px; overflow-wrap: anywhere; font-size: 13.5px; }
.pet-facts { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-top: 3px; color: var(--muted); font-size: 12px; }
.registration-status { display: inline-block; margin-top: 8px; padding: 2px 8px; border-radius: 6px; background: #f8fbf4; color: var(--accent-ink); font-size: 11.5px; font-weight: 700; }
.registration-note { display: block; margin: -2px 0 10px; color: var(--muted); font-size: 12px; line-height: 1.45; }
.identity-number-row { display: flex; align-items: center; gap: 8px; margin: -2px 0 8px; padding-top: 6px; border-top: 1px solid var(--accent-edge); }
.number-label, .dialog-number { color: var(--muted); font-size: 12px; }
.identity-number { font-size: 16.5px; font-weight: 800; letter-spacing: 0.06em; font-variant-numeric: tabular-nums; }
button.copy-number { margin-left: auto; min-height: 34px; font-size: 12px; }

.passport-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0 0 12px;
}
.passport-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  margin: 0;
  padding: 8px 4px;
  border: 1px solid rgba(134, 165, 114, 0.28);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.68);
}
.passport-stat::after { border: 0; }
.stat-num { font-size: 17px; font-weight: 850; color: #24452f; line-height: 1.1; font-variant-numeric: tabular-nums; }
.stat-label { font-size: 11px; color: #5c6c5d; font-weight: 600; }

button.passport-action { width: 100%; min-height: 44px; border-radius: 12px; font-size: 15px; }
.empty-body { padding: 15px 0 19px; }
.empty-title { display: block; margin-bottom: 5px; font-size: 21px; font-weight: 750; }
.pet-shortcuts { display: flex; margin-top: 12px; padding: 9px 0; border: 1px solid var(--border); border-radius: 18px; background: var(--paper); }
button.pet-shortcut { flex: 1; display: flex; align-items: center; flex-direction: column; gap: 5px; padding: 4px 2px; border: 0; border-radius: 0; background: transparent; font-size: 12.5px; font-weight: 650; }
.pet-shortcut + .pet-shortcut { border-left: 1px solid var(--border); }
.shortcut-icon { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 10px; background: var(--accent-wash); }

/* 身份证关联档案区 */
.dossier-section {
  margin-top: 14px;
  padding: 13px;
  border: 1px solid #e3e6dc;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: 0 6px 18px -14px rgba(34, 52, 34, 0.16);
}
.dossier-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
  padding: 4px;
  border-radius: 14px;
  background: #f2f4ec;
}
.dossier-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  margin: 0;
  padding: 7px 4px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: #5e6a5e;
  font-size: 12px;
  font-weight: 650;
  line-height: 16px;
}
.dossier-tab::after { border: 0; }
.dossier-tab.active {
  background: #ffffff;
  color: #1f442f;
  font-weight: 800;
  box-shadow: 0 3px 8px -4px rgba(32, 54, 34, 0.22);
}
.tab-count {
  font-size: 10.5px;
  opacity: 0.78;
}

.dossier-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 12px 0 10px;
}
.dossier-bar-hint {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: #778074;
}
.dossier-add-btn {
  flex: none;
  margin: 0;
  padding: 5px 11px;
  border: 0;
  border-radius: 999px;
  background: #275e42;
  color: #fffef9;
  font-size: 11.5px;
  font-weight: 750;
  line-height: 16px;
}
.dossier-add-btn::after { border: 0; }

.dossier-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.med-card {
  padding: 12px;
  border: 1px solid #e6eae0;
  border-radius: 15px;
  background: #fcfdf9;
}
.med-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 5px;
}
.med-kind {
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 15px;
}
.med-kind.case { background: #fdece8; color: #b93c23; }
.med-kind.diagnosis { background: #e5f5ec; color: #196843; }
.med-kind.exam { background: #e8f2fc; color: #1f5c99; }
.med-kind.consultation { background: #fdf3df; color: #9c6211; }
.med-kind.medicine { background: #f2ecfa; color: #67389c; }
.med-kind.care { background: #eef6e7; color: #3d6d29; }
.med-date {
  font-size: 11.5px;
  color: #7d867a;
  font-variant-numeric: tabular-nums;
}
.med-title {
  display: block;
  font-size: 15px;
  font-weight: 800;
  color: #1e3326;
  line-height: 1.35;
}
.med-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 5px;
  font-size: 12px;
  color: #5b695e;
}
.med-box {
  margin-top: 7px;
  padding: 7px 9px;
  border-radius: 9px;
}
.med-box.diagnosis {
  background: #f1f8f3;
  border-left: 3px solid #2b7a53;
}
.med-box.treatment {
  background: #faf6ee;
  border-left: 3px solid #c9862d;
}
.med-box-label {
  display: block;
  font-size: 10.5px;
  font-weight: 800;
  color: #4f6356;
  margin-bottom: 2px;
}
.med-box-text {
  display: block;
  font-size: 12.5px;
  color: #24362b;
  line-height: 1.5;
}
.med-note {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  color: #6b7368;
  line-height: 1.5;
}
.med-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 6px;
}
.med-del {
  margin: 0;
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: #a65743;
  font-size: 11.5px;
  line-height: 18px;
}
.med-del::after { border: 0; }

/* 出行购票票根卡片 */
.ticket-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  margin: 0;
  padding: 12px 13px;
  border: 1px solid #dbe6de;
  border-left: 4px solid #276949;
  border-radius: 14px;
  background: linear-gradient(135deg, #fbfdf9 0%, #f3f8f4 100%);
  text-align: left;
  box-sizing: border-box;
}
.ticket-card::after { border: 0; }
.ticket-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin-bottom: 5px;
}
.ticket-type {
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 15px;
}
.ticket-type.places { background: #e3f2eb; color: #19603e; }
.ticket-type.hotels { background: #fdf0df; color: #9c5714; }
.ticket-type.activity { background: #eaf0fa; color: #2b548f; }
.ticket-status {
  padding: 2px 8px;
  border-radius: 999px;
  background: #e9f3ec;
  color: #1f5e3f;
  font-size: 10.5px;
  font-weight: 750;
}
.ticket-status.cancelled { background: #f5eae6; color: #9a4734; }
.ticket-title {
  font-size: 14.5px;
  font-weight: 800;
  color: #1c3125;
  line-height: 1.35;
}
.ticket-provider {
  margin-top: 2px;
  font-size: 11.5px;
  color: #6b766c;
}
.ticket-meta-grid {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed #d3dfd6;
  width: 100%;
}
.ticket-meta {
  font-size: 12px;
  color: #46584c;
  font-variant-numeric: tabular-nums;
}
.ticket-id-line {
  font-weight: 750;
  color: #215b3e;
}
.ticket-details {
  margin-top: 4px;
  font-size: 11.5px;
  color: #778177;
  line-height: 1.45;
}

.dossier-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding: 22px 12px 14px;
}
.dossier-empty-title { font-size: 14px; font-weight: 750; color: #2d4234; }
.dossier-empty-text { font-size: 12px; color: #798176; line-height: 1.55; }
.dossier-action-btn {
  margin-top: 4px;
  padding: 6px 16px;
  border: 0;
  border-radius: 999px;
  background: #275e42;
  color: #fffef9;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 18px;
}
.dossier-action-btn::after { border: 0; }

.archive-links { display: flex; align-items: center; gap: 8px; margin: 8px 2px 0; }
.archive-links button { min-height: 40px; font-size: 12px; font-weight: 600; }
.archive-link { margin-left: auto; }

.identity-overlay { position: fixed; z-index: 100; inset: 0; display: flex; align-items: center; justify-content: center; padding: var(--tab-start, 24px) 16px max(16px, env(safe-area-inset-bottom)); }
.overlay-backdrop { position: absolute; inset: 0; background: rgba(28, 41, 26, 0.48); }
.identity-dialog { position: relative; width: 100%; max-width: 360px; max-height: 84vh; overflow-y: auto; padding: 16px 18px 18px; border-radius: 22px; background: var(--paper); box-shadow: 0 12px 35px rgba(24, 43, 26, 0.16); }
.dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 7px; margin-bottom: 6px; }
.dialog-title { min-width: 0; font-size: 17px; font-weight: 750; }
button.dialog-close { flex: none; min-height: 36px; font-size: 13px; }
.dialog-number { display: block; font-variant-numeric: tabular-nums; }
button.pet-option { display: flex; align-items: center; gap: 11px; width: 100%; min-height: 61px; margin-top: 4px; padding: 6px 3px; border: 0; border-top: 1px solid var(--border); border-radius: 0; text-align: left; }
.option-name { display: block; font-weight: 700; }
.option-id { display: block; margin-top: 2px; font-size: 11px; color: #266043; font-weight: 650; }
.current-option { flex: none; color: var(--accent-ink); font-size: 12px; }

/* 病历/诊断新增表单 */
.med-form {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 6px;
}
.med-form-label {
  font-size: 12px;
  font-weight: 700;
  color: #364a3d;
  margin-top: 4px;
}
.med-kind-chips {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.med-kind-chip {
  margin: 0;
  padding: 6px 4px;
  border: 1px solid #dde2d6;
  border-radius: 10px;
  background: #f8faf5;
  color: #515e54;
  font-size: 12px;
  font-weight: 650;
  line-height: 16px;
}
.med-kind-chip::after { border: 0; }
.med-kind-chip.active {
  border-color: #276346;
  background: #e9f5ee;
  color: #185838;
  font-weight: 800;
}
.med-form-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.med-form-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.med-form-input,
.med-form-area {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #dce1d6;
  border-radius: 10px;
  background: #f8faf5;
  color: #1f3327;
  font-size: 13px;
}
.med-form-input {
  min-height: 38px;
  padding: 8px 10px;
  line-height: 20px;
}
.med-form-area {
  height: 70px;
  padding: 8px 10px;
  line-height: 1.45;
}
.med-submit {
  width: 100%;
  min-height: 42px;
  margin-top: 8px;
  border-radius: 12px;
  font-size: 14px;
}
</style>
