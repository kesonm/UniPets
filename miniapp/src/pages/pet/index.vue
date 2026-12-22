<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { Asset, Memory, Pet } from '../../../../src/lib/types'
import { engagementNames, healthNames, type HealthKind, type HealthRecord, type PetRecords } from '../../../../src/h5/business'
import { api, confirm, downloadAsset, genderNames, go, petsTab, speciesNames, toast, today, user } from '../../lib/client'
import { syncDeskPet } from '../../lib/desk-pet'
import { getPet, identityModels, openIdentityScan, petFields } from '../../lib/pets'
import { petScanMode, scanLabels, type IdentityModels } from '../../lib/pet-identity'
import { choosePhoto } from '../../lib/photo'
import { pageLoad, submitAction } from '../../lib/page'
import { bookingLabel } from '../../lib/travel'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import PetImage from '../../components/PetImage.vue'
import PetIdentityCodes from '../../components/PetIdentityCodes.vue'
import ChoiceField from '../../components/ChoiceField.vue'
import MotionPlayer from '../../components/MotionPlayer.vue'

const id = ref('')
const pet = ref<Pet>()
const assets = ref<Asset[]>([])
const memories = ref<Memory[]>([])
const records = ref<PetRecords>()
const models = ref<IdentityModels>()
const mode = computed(() => petScanMode(pet.value, models.value))
const tab = ref('病历诊断')
const tabs = ['病历诊断', '出行票夹', '相册', '成长记忆', '预约活动', '资料', '纪念馆', '已有动作']
const photoUrls = ref<Record<string, string>>({})
const medFilter = ref<'' | HealthKind>('')
const medComposerOpen = ref(false)
const medFilterOptions: { id: '' | HealthKind; label: string }[] = [
  { id: '', label: '全部' },
  { id: 'case', label: '病历' },
  { id: 'diagnosis', label: '诊断记录' },
  { id: 'exam', label: '体检' },
  { id: 'consultation', label: '问诊' },
  { id: 'medicine', label: '用药' },
  { id: 'care', label: '养护' },
]

const filteredHealth = computed<HealthRecord[]>(() => {
  const list = records.value?.health ?? []
  if (!medFilter.value) return list
  return list.filter(item => item.kind === medFilter.value)
})
const travelBookings = computed(() => records.value?.travelBookings ?? [])
const travelEngagements = computed(() => (records.value?.engagements ?? []).filter(item => item.module === 'travel'))
const otherEngagements = computed(() => (records.value?.engagements ?? []).filter(item => item.module !== 'travel'))

const photos = computed(() => assets.value.filter(a => a.kind === 'photo'))
const clips = computed(() => assets.value.filter(a => a.kind === 'sprite'))
const clipId = ref('')
const clip = computed(() => clips.value.find(a => a.id === clipId.value) || clips.value[0])

const title = ref('')
const content = ref('')
const day = ref(today())
const kind = ref<HealthKind>('case')
const hospital = ref('')
const doctor = ref('')
const diagnosis = ref('')
const treatment = ref('')
const tribute = ref('')
const memoryPhoto = ref('')
const memorialTitle = ref('')
const remembrance = ref('')

const healthKinds: { id: HealthKind; label: string }[] = [
  { id: 'case', label: '病历' },
  { id: 'diagnosis', label: '诊断记录' },
  { id: 'exam', label: '体检' },
  { id: 'consultation', label: '问诊' },
  { id: 'medicine', label: '用药' },
  { id: 'care', label: '养护' },
]
const photoChoices = computed(() => [
  { id: '', label: '不关联照片' },
  ...photos.value.map((a, idx) => ({ id: a.id, label: `${a.name} #${idx + 1}` })),
])

onLoad(q => {
  id.value = q?.id || ''
  const raw = q?.tab ? decodeURIComponent(q.tab) : ''
  const mapped = raw === '健康' ? '病历诊断' : raw
  const requestedTab = tabs.find(name => name === mapped)
  if (requestedTab) tab.value = requestedTab
})

watch(
  [() => pet.value?.name, tab],
  ([petName, activeTab]) => {
    if (!petName) return
    const suffix =
      activeTab === '病历诊断'
        ? '的病历本'
        : activeTab === '出行票夹'
          ? '的出行票夹'
          : activeTab === '预约活动'
            ? '的预约与活动'
            : '的宠物档案'
    uni.setNavigationBarTitle({ title: petName + suffix })
  },
  { immediate: true },
)

async function hydratePhotoUrls(list: Asset[]) {
  const missing = list.filter(a => a.kind === 'photo' && !photoUrls.value[a.id])
  if (!missing.length) return
  for (let i = 0; i < missing.length; i += 4) {
    const chunk = missing.slice(i, i + 4)
    await Promise.all(
      chunk.map(async item => {
        try {
          const path = await downloadAsset(item.id)
          photoUrls.value = { ...photoUrls.value, [item.id]: path }
        } catch {
          /* ignore */
        }
      }),
    )
  }
}

async function load() {
  const owner = user.value?.id
  if (!owner) return
  const [p, a, m, r] = await Promise.all([
    getPet(id.value),
    api<{ assets: Asset[] }>('/assets?petId=' + id.value),
    api<{ memories: Memory[] }>('/memories'),
    api<PetRecords>('/h5/pet-records/' + id.value),
  ])
  if (user.value?.id !== owner) return
  pet.value = p
  assets.value = a.assets
  memories.value = m.memories.filter(x => x.petId === id.value)
  records.value = r
  models.value = undefined
  memorialTitle.value = r.memorial?.title || ''
  remembrance.value = r.memorial?.remembrance || ''
  uni.setNavigationBarTitle({ title: p.name + '的手帐' })
  void hydratePhotoUrls(a.assets)
  // Keep existing numbers and codes accessible even if scanning is unavailable.
  if (p.species !== 'other') {
    const available = await identityModels()
    if (user.value?.id === owner && pet.value?.id === p.id) models.value = available
  }
}

const { error, loading, refresh } = pageLoad(load, () => {
  pet.value = undefined
  models.value = undefined
  assets.value = []
  memories.value = []
  records.value = undefined
  photoUrls.value = {}
})
const { run, busy, error: actionError } = submitAction()

async function saved(label: string) {
  await load()
  toast(label)
}

function previewAlbumPhoto(assetId: string) {
  const current = photoUrls.value[assetId]
  const urls = photos.value.map(p => photoUrls.value[p.id]).filter(Boolean)
  if (urls.length) uni.previewImage({ urls, current: current || urls[0] })
}

function removePet() {
  return run(async () => {
    if (!(await confirm('删除宠物档案', '将同时删除这只宠物的照片、记忆和专属桌宠，删除后无法恢复。已用的桌宠生成名额不会返还。'))) return
    await api('/pets/' + id.value, 'DELETE')
    void syncDeskPet()
    petsTab()
  })
}

function upload() {
  return run(async () => {
    const image = await choosePhoto()
    if (!image) return
    await api('/assets', 'POST', { petId: id.value, name: (pet.value?.name || '宠物') + '的照片', image })
    await saved('照片已保存')
  })
}

function cover(assetId: string) {
  return run(async () => {
    if (!pet.value) return
    await api('/pets/' + id.value, 'PUT', { ...petFields(pet.value), avatarAssetId: assetId })
    await saved('已设为封面')
  })
}

function remove(path: string, label = '照片') {
  return run(async () => {
    if (!(await confirm('确认删除', `删除这条${label}后无法恢复。`))) return
    await api(path, 'DELETE')
    await saved('已删除')
  })
}

function addRecord() {
  return run(async () => {
    if (tab.value === '成长记忆') {
      await api('/memories', 'POST', {
        petId: id.value,
        title: title.value,
        content: content.value,
        happenedOn: day.value,
        assetId: memoryPhoto.value || null,
      })
    } else {
      await api('/h5/pet-records/' + id.value + '/health', 'POST', {
        kind: kind.value,
        title: title.value,
        hospital: hospital.value.trim() || null,
        doctor: doctor.value.trim() || null,
        diagnosis: diagnosis.value.trim() || null,
        treatment: treatment.value.trim() || null,
        note: content.value,
        happenedOn: day.value,
      })
    }
    title.value = ''
    content.value = ''
    hospital.value = ''
    doctor.value = ''
    diagnosis.value = ''
    treatment.value = ''
    memoryPhoto.value = ''
    medComposerOpen.value = false
    await saved('记录已保存')
  })
}

function removeHealthRecord(rec: HealthRecord) {
  return run(async () => {
    if (!(await confirm('确认删除', `删除「${rec.title}」后无法恢复。`))) return
    await api(`/h5/pet-records/${id.value}/health/${rec.id}`, 'DELETE')
    await saved('记录已删除')
  })
}

function saveMemorial() {
  return run(async () => {
    await api('/h5/pet-records/' + id.value + '/memorial', 'PUT', {
      title: memorialTitle.value,
      remembrance: remembrance.value,
      coverAssetId: records.value?.memorial?.coverAssetId || null,
    })
    await saved('纪念馆已保存')
  })
}

function addTribute() {
  return run(async () => {
    await api('/h5/pet-records/' + id.value + '/memorial/tributes', 'POST', {
      kind: 'message',
      body: tribute.value,
    })
    tribute.value = ''
    await saved('留言已保存')
  })
}
</script>

<template>
  <view class="pet-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <template v-if="pet">
        <!-- 顶部宠物档案头卡 -->
        <view class="pet-hero-card">
          <view class="pet-hero-main">
            <view class="pet-avatar-wrap">
              <PetImage :asset-id="pet.avatarAssetId" :size="62" />
            </view>
            <view class="pet-hero-info">
              <view class="pet-name-row">
                <text class="pet-name">{{ pet.name }}</text>
                <text v-if="pet.gender !== 'unknown'" class="pet-gender-pill">{{ genderNames[pet.gender] }}</text>
              </view>
              <text class="pet-breed">{{ speciesNames[pet.species] }} · {{ pet.breed || '品种未填写' }}</text>
              <view class="pet-stat-pills">
                <text class="pet-stat-text">病历 {{ records?.health.length || 0 }}</text>
                <text class="pet-stat-dot">·</text>
                <text class="pet-stat-text">出行 {{ travelBookings.length + travelEngagements.length }}</text>
                <text class="pet-stat-dot">·</text>
                <text class="pet-stat-text">照片 {{ photos.length }}</text>
              </view>
            </view>
            <view class="pet-edit-pill" hover-class="pet-press" @tap="go('pet-edit', { id })">
              <text>编辑</text>
            </view>
          </view>
        </view>

        <!-- 单行极简横向滑动 Tab 栏 -->
        <scroll-view class="pet-tabs-scroll" scroll-x :show-scrollbar="false" enable-flex>
          <view class="pet-tabs-row">
            <view
              v-for="t in tabs"
              :key="t"
              :class="['pet-tab-item', { active: tab === t }]"
              @tap="tab = t"
            >
              <text class="pet-tab-label">{{ t }}</text>
              <view v-if="tab === t" class="pet-tab-bar" />
            </view>
          </view>
        </scroll-view>

        <text v-if="actionError" class="error">{{ actionError }}</text>

        <!-- 1. 资料 -->
        <view v-if="tab === '资料'" class="pet-panel">
          <text class="panel-heading">{{ pet.identityNumber ? '宠物身份证' : '基本信息' }}</text>
          <view class="info-rows">
            <view class="info-row">
              <text class="info-key">生日</text>
              <text class="info-val">{{ pet.birthday || '未填写' }}</text>
            </view>
            <view class="info-row">
              <text class="info-key">性别</text>
              <text class="info-val">{{ genderNames[pet.gender] }}</text>
            </view>
            <view v-if="pet.identityNumber" class="info-row">
              <text class="info-key">身份证号</text>
              <text class="info-val" user-select>{{ pet.identityNumber }}</text>
            </view>
          </view>
          <PetIdentityCodes v-if="pet.identityNumber" :pet-id="pet.id" :number="pet.identityNumber" />
          <text v-if="pet.notes" class="pet-notes">{{ pet.notes }}</text>
          <view class="panel-actions">
            <button class="pet-btn primary" @tap="go('pet-edit', { id })">编辑档案</button>
            <button
              v-if="mode"
              class="pet-btn"
              :disabled="busy"
              @tap="openIdentityScan(mode, pet.id)"
            >
              {{ scanLabels[mode] }}
            </button>
            <button class="pet-btn danger" :disabled="busy" @tap="removePet">删除档案</button>
          </view>
        </view>

        <!-- 2. 相册（双列正方形照片墙） -->
        <view v-if="tab === '相册'" class="album-section">
          <view class="album-header">
            <view class="album-title-wrap">
              <text class="panel-heading">相册</text>
              <text class="album-count">{{ photos.length }} 张</text>
            </view>
            <view class="album-upload-btn" hover-class="pet-press" @tap="!busy && upload()">
              <text class="album-upload-plus">+</text>
              <text>上传照片</text>
            </view>
          </view>

          <view v-if="photos.length" class="album-grid">
            <view v-for="a in photos" :key="a.id" class="album-tile">
              <image
                class="album-tile-img"
                mode="aspectFill"
                :src="photoUrls[a.id] || '/static/brand-mark.png'"
                @tap="previewAlbumPhoto(a.id)"
              />
              <view class="album-tile-scrim" />
              <text v-if="pet.avatarAssetId === a.id" class="album-cover-tag">当前封面</text>
              <view
                v-else
                class="album-set-cover"
                hover-class="pet-press"
                @tap.stop="!busy && cover(a.id)"
              >
                <text>设为封面</text>
              </view>
              <view
                class="album-del-btn"
                hover-class="pet-press"
                aria-label="删除照片"
                @tap.stop="!busy && remove('/assets/' + a.id, '照片')"
              >
                <text>×</text>
              </view>
            </view>
          </view>

          <view v-else class="album-empty">
            <text>还没有照片，点右上角上传第一张</text>
          </view>
        </view>

        <!-- 3A. 病历诊断（二级页 · 宠物病历本） -->
        <template v-if="tab === '病历诊断'">
          <view class="section-toolbar">
            <scroll-view class="filter-scroll" scroll-x :show-scrollbar="false">
              <view class="filter-row">
                <button
                  v-for="f in medFilterOptions"
                  :key="f.id || 'all'"
                  :class="['filter-chip', { active: medFilter === f.id }]"
                  @tap="medFilter = f.id"
                >{{ f.label }}</button>
              </view>
            </scroll-view>
            <button class="toolbar-add" @tap="medComposerOpen = !medComposerOpen">
              {{ medComposerOpen ? '收起' : '+ 登记病历' }}
            </button>
          </view>

          <view v-if="medComposerOpen" class="pet-panel">
            <text class="panel-heading">登记病历 / 诊断记录</text>
            <text class="label">日期</text>
            <picker mode="date" :value="day" @change="day = String($event.detail.value)">
              <view class="field">{{ day }}</view>
            </picker>
            <text class="label">类别</text>
            <ChoiceField v-model="kind" :options="healthKinds" />
            <text class="label">标题（必填）</text>
            <input v-model="title" :always-embed="true" maxlength="100" placeholder="如 急性肠胃炎病历 / 年度体检诊断" />
            <text class="label">就诊医院（选填）</text>
            <input v-model="hospital" :always-embed="true" maxlength="120" placeholder="如 瑞鹏宠物医院" />
            <text class="label">主治医生（选填）</text>
            <input v-model="doctor" :always-embed="true" maxlength="60" placeholder="接诊医生姓名" />
            <text class="label">诊断结论（选填）</text>
            <textarea v-model="diagnosis" maxlength="500" placeholder="填写医生诊断结论或体征说明…" />
            <text class="label">治疗 / 用药方案（选填）</text>
            <textarea v-model="treatment" maxlength="1000" placeholder="填写治疗方案、用药剂量或复查医嘱…" />
            <text class="label">补充备注</text>
            <textarea v-model="content" maxlength="1500" placeholder="其他注意事项（选填）…" />
            <view class="panel-actions">
              <button class="pet-btn primary" :disabled="busy || !title.trim()" @tap="addRecord">保存到病历本</button>
            </view>
          </view>

          <view v-if="filteredHealth.length" class="med-list">
            <view v-for="h in filteredHealth" :key="h.id" class="med-card">
              <view class="med-head">
                <text :class="['med-kind', h.kind]">{{ healthNames[h.kind] || h.kind }}</text>
                <text class="med-date">{{ h.happenedOn }}</text>
              </view>
              <text class="med-title">{{ h.title }}</text>
              <view v-if="h.hospital || h.doctor" class="med-meta">
                <text v-if="h.hospital">就诊医院：{{ h.hospital }}</text>
                <text v-if="h.doctor">医生：{{ h.doctor }}</text>
              </view>
              <view v-if="h.diagnosis" class="med-box diagnosis">
                <text class="med-box-label">诊断结论</text>
                <text class="med-box-text">{{ h.diagnosis }}</text>
              </view>
              <view v-if="h.treatment" class="med-box treatment">
                <text class="med-box-label">治疗 / 用药方案</text>
                <text class="med-box-text">{{ h.treatment }}</text>
              </view>
              <text v-if="h.note" class="med-note">{{ h.note }}</text>
              <view class="med-foot">
                <text class="record-del" @tap="!busy && removeHealthRecord(h)">删除</text>
              </view>
            </view>
          </view>
          <view v-else class="pet-panel empty-block">
            <text class="empty-block-title">暂无{{ medFilter ? healthNames[medFilter] : '病历与诊断记录' }}</text>
            <text class="empty-block-sub">点右上角「+ 登记病历」记录就诊医院、医生诊断与用药方案。</text>
            <button class="pet-btn primary" @tap="medComposerOpen = true">立即登记第一条</button>
          </view>
        </template>

        <!-- 3B. 出行票夹（二级页 · 登机牌票根） -->
        <template v-if="tab === '出行票夹'">
          <view class="ticket-toolbar">
            <text class="ticket-toolbar-hint">绑定此宠物身份证的专线购票与酒店记录</text>
            <button class="toolbar-add" @tap="go('travel')">去购票 ›</button>
          </view>

          <view v-if="travelBookings.length || travelEngagements.length" class="ticket-list">
            <button
              v-for="tk in travelBookings"
              :key="tk.id"
              class="ticket-pass"
              @tap="go('directory', { module: 'travel', id: tk.itemId })"
            >
              <view class="ticket-notch left" aria-hidden="true" />
              <view class="ticket-notch right" aria-hidden="true" />
              <view class="ticket-pass-top">
                <text :class="['ticket-type', tk.category]">{{ tk.category === 'hotels' ? '携宠酒店' : '宠物专线' }}</text>
                <text :class="['ticket-status', tk.status]">{{ bookingLabel(tk.status, tk.category === 'hotels') }}</text>
              </view>
              <text class="ticket-pass-title">{{ tk.title }}</text>
              <text class="ticket-pass-sub">
                {{ [tk.provider, tk.travelDay + (tk.checkoutDay ? ' 至 ' + tk.checkoutDay : '')].filter(Boolean).join(' · ') }}
              </text>
              <view class="ticket-pass-stub">
                <text class="ticket-pass-id">
                  {{ tk.petIdentityNumber || pet.identityNumber ? '证号 ' + (tk.petIdentityNumber || pet.identityNumber) : '关联宠物：' + pet.name }}
                </text>
                <text class="ticket-pass-pet">{{ pet.name }}</text>
              </view>
              <text v-if="tk.details" class="ticket-pass-note">{{ tk.details }}</text>
            </button>

            <button
              v-for="eg in travelEngagements"
              :key="eg.id"
              class="ticket-pass"
              @tap="go('directory', { module: eg.module, id: eg.itemId })"
            >
              <view class="ticket-notch left" aria-hidden="true" />
              <view class="ticket-notch right" aria-hidden="true" />
              <view class="ticket-pass-top">
                <text class="ticket-type activity">出行活动</text>
                <text class="ticket-status accepted">{{ engagementNames[eg.status] }}</text>
              </view>
              <text class="ticket-pass-title">{{ eg.title }}</text>
              <text class="ticket-pass-sub">
                {{ [eg.provider, eg.startsAt ? eg.startsAt.slice(0, 10) : ''].filter(Boolean).join(' · ') }}
              </text>
              <view class="ticket-pass-stub">
                <text class="ticket-pass-id">
                  {{ pet.identityNumber ? '证号 ' + pet.identityNumber : '关联宠物：' + pet.name }}
                </text>
                <text class="ticket-pass-pet">{{ pet.name }}</text>
              </view>
            </button>
          </view>

          <view v-else class="pet-panel empty-block">
            <text class="empty-block-title">暂无出行购票记录</text>
            <text class="empty-block-sub">在宠物出行购买宠物专线或预订携宠酒店时，选择「{{ pet.name }}」的宠物身份证即可自动归档到这里。</text>
            <button class="pet-btn primary" @tap="go('travel')">去宠物出行购票</button>
          </view>
        </template>

        <!-- 3C. 预约与活动 -->
        <template v-if="tab === '预约活动'">
          <view v-if="otherEngagements.length" class="ticket-list">
            <button
              v-for="eg in otherEngagements"
              :key="eg.id"
              class="ticket-pass"
              @tap="go('directory', { module: eg.module, id: eg.itemId })"
            >
              <view class="ticket-pass-top">
                <text class="ticket-type activity">{{ eg.module === 'medical' ? '医疗预约' : eg.module === 'education' ? '升学课程' : '关联参与' }}</text>
                <text class="ticket-status accepted">{{ engagementNames[eg.status] }}</text>
              </view>
              <text class="ticket-pass-title">{{ eg.title }}</text>
              <text class="ticket-pass-sub">
                {{ [eg.provider, eg.startsAt ? eg.startsAt.slice(0, 10) : '', eg.venue].filter(Boolean).join(' · ') }}
              </text>
            </button>
          </view>
          <view v-else class="pet-panel empty-block">
            <text class="empty-block-title">暂无医疗预约或活动记录</text>
            <text class="empty-block-sub">为「{{ pet.name }}」预约医疗项目、报名宠物升学或线下活动后将展示在这里。</text>
          </view>
        </template>

        <!-- 3D. 成长记忆 -->
        <template v-if="tab === '成长记忆'">
          <view class="pet-panel">
            <text class="panel-heading">添加成长记忆</text>
            <text class="label">日期</text>
            <picker mode="date" :value="day" @change="day = String($event.detail.value)">
              <view class="field">{{ day }}</view>
            </picker>
            <text class="label">标题</text>
            <input v-model="title" :always-embed="true" maxlength="100" placeholder="写个简短标题" />
            <text class="label">记录内容</text>
            <textarea v-model="content" maxlength="5000" placeholder="记录当时的细节或注意事项…" />
            <template v-if="photos.length">
              <text class="label">关联照片</text>
              <ChoiceField v-model="memoryPhoto" :options="photoChoices" />
            </template>
            <view class="panel-actions">
              <button class="pet-btn primary" :disabled="busy || !title.trim()" @tap="addRecord">保存记录</button>
            </view>
          </view>

          <view class="pet-panel">
            <text class="panel-heading">记忆时间线</text>
            <text v-if="!memories.length" class="empty">还没有成长记忆</text>
            <view v-for="m in memories" :key="m.id" class="record-item">
              <view class="record-head">
                <text class="record-title">{{ m.title }}</text>
                <text class="record-date">{{ m.happenedOn }}</text>
              </view>
              <text v-if="m.content" class="record-body">{{ m.content }}</text>
              <PetImage v-if="m.assetId" :asset-id="m.assetId" large />
              <view class="record-foot">
                <text class="record-del" @tap="!busy && remove('/memories/' + m.id, '记忆')">删除</text>
              </view>
            </view>
          </view>
        </template>

        <!-- 4. 纪念馆 -->
        <view v-if="tab === '纪念馆'" class="pet-panel">
          <text class="panel-heading">纪念馆</text>
          <text class="label">名称</text>
          <input v-model="memorialTitle" :always-embed="true" maxlength="100" placeholder="纪念馆名称" />
          <text class="label">纪念文字</text>
          <textarea v-model="remembrance" maxlength="3000" placeholder="写下想对它说的话…" />
          <view class="panel-actions">
            <button class="pet-btn primary" :disabled="busy || !memorialTitle.trim()" @tap="saveMemorial">
              保存纪念馆
            </button>
          </view>
          <template v-if="records?.memorial">
            <text class="label">纪念留言</text>
            <input v-model="tribute" :always-embed="true" maxlength="500" placeholder="留下一句思念…" />
            <view class="panel-actions">
              <button class="pet-btn" :disabled="busy || !tribute.trim()" @tap="addTribute">发送留言</button>
            </view>
            <view v-for="v in records.tributes" :key="v.id" class="record-item">
              <text class="record-body">{{ v.body || (v.kind === 'candle' ? '点亮烛光' : '献上纪念') }}</text>
            </view>
          </template>
        </view>

        <!-- 5. 已有动作 -->
        <view v-if="tab === '已有动作'" class="pet-panel">
          <text class="panel-heading">已保存的动作</text>
          <template v-if="clip">
            <MotionPlayer :clip="clip" />
            <view class="motion-chips">
              <view
                v-for="a in clips"
                :key="a.id"
                :class="['motion-chip', { active: clip.id === a.id }]"
                @tap="clipId = a.id"
              >
                <text>{{ a.name }}</text>
              </view>
            </view>
          </template>
          <text v-else class="empty">这个档案还没有动作素材</text>
        </view>
      </template>
    </template>
  </view>
</template>

<style scoped>
.pet-page {
  min-height: 100vh;
  max-width: 500px;
  margin: auto;
  padding: 12px 14px calc(28px + env(safe-area-inset-bottom, 0px));
  background: var(--canvas);
}
.pet-press { opacity: 0.7; }

/* 顶部宠物档案头卡 */
.pet-hero-card {
  margin-bottom: 10px;
  padding: 14px;
  border: 1px solid var(--accent-edge);
  border-radius: 18px;
  background: linear-gradient(135deg, var(--accent-wash) 0%, #ffffff 72%);
  box-shadow: 0 4px 16px rgba(38, 51, 36, 0.045);
}
.pet-hero-main {
  display: flex;
  align-items: center;
  gap: 12px;
}
.pet-avatar-wrap {
  flex: none;
  width: 62px;
  height: 62px;
  overflow: hidden;
  border: 2px solid #ffffff;
  border-radius: 16px;
  background: var(--accent-wash);
  box-shadow: 0 3px 10px rgba(38, 51, 36, 0.1);
}
.pet-hero-info {
  flex: 1;
  min-width: 0;
}
.pet-name-row {
  display: flex;
  align-items: center;
  gap: 7px;
}
.pet-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #201c16;
  font-size: 18px;
  font-weight: 850;
}
.pet-gender-pill {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 750;
}
.pet-breed {
  display: block;
  margin-top: 3px;
  color: #6f6759;
  font-size: 12.5px;
}
.pet-stat-pills {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
}
.pet-stat-text,
.pet-stat-dot {
  color: #938b7c;
  font-size: 11px;
  font-weight: 600;
}
.pet-edit-pill {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #4f4739;
  font-size: 12px;
  font-weight: 700;
}

/* 单行极简横向滑动 Tab */
.pet-tabs-scroll {
  width: 100%;
  height: 40px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.pet-tabs-row {
  display: inline-flex;
  align-items: center;
  gap: 20px;
  height: 40px;
  padding: 0 2px;
}
.pet-tab-item {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 40px;
  color: #7c7467;
  font-size: 14px;
  font-weight: 500;
}
.pet-tab-item.active {
  color: #201c16;
  font-weight: 850;
}
.pet-tab-label { line-height: 1; }
.pet-tab-bar {
  position: absolute;
  left: 50%;
  bottom: 2px;
  width: 18px;
  height: 3px;
  border-radius: 999px;
  background: var(--accent);
  transform: translateX(-50%);
}

/* 相册双列正方形照片墙 */
.album-section {
  padding-top: 2px;
}
.album-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  padding: 0 2px;
}
.album-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.album-count {
  color: #8c8577;
  font-size: 12px;
  font-weight: 600;
}
.album-upload-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 800;
}
.album-upload-plus {
  font-size: 15px;
  font-weight: 800;
  line-height: 1;
}
.album-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.album-tile {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 15px;
  background: var(--accent-edge);
  box-shadow: 0 4px 14px rgba(38, 51, 36, 0.06);
}
.album-tile-img {
  display: block;
  width: 100%;
  height: 100%;
}
.album-tile-scrim {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 46px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(38, 51, 36, 0.45) 100%);
  pointer-events: none;
}
.album-cover-tag {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(180, 207, 149, 0.94);
  color: var(--ink);
  font-size: 10px;
  font-weight: 850;
}
.album-set-cover {
  position: absolute;
  left: 8px;
  bottom: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  background: rgba(38, 51, 36, 0.56);
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 700;
}
.album-del-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: rgba(38, 51, 36, 0.48);
  color: #ffffff;
  font-size: 15px;
  line-height: 1;
}
.album-empty {
  padding: 72px 16px;
  color: #9a9386;
  font-size: 13.5px;
  text-align: center;
}

/* 通用内容面板 */
.pet-panel {
  margin-bottom: 12px;
  padding: 15px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: #ffffff;
}
.panel-heading {
  display: block;
  margin-bottom: 10px;
  color: #201c16;
  font-size: 15.5px;
  font-weight: 800;
}
.info-rows {
  border-top: 1px solid var(--border);
}
.info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  border-bottom: 1px solid var(--border);
}
.info-key { color: #8c8577; font-size: 13.5px; }
.info-val { color: #26221c; font-size: 14px; font-weight: 650; }
.pet-notes {
  display: block;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--accent-wash);
  color: #4f483c;
  font-size: 13.5px;
  line-height: 1.6;
}
.panel-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin-top: 14px;
}
.pet-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  min-height: 36px;
  padding: 0 16px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #3d372c;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
}
.pet-btn.primary {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.pet-btn.danger {
  border-color: #f3d2cc;
  background: #fff7f6;
  color: #c4402f;
}
.record-item {
  padding: 11px 0;
  border-top: 1px solid var(--border);
}
.record-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.record-title { color: #242019; font-size: 14.5px; font-weight: 750; }
.record-date { flex: none; color: #9a9386; font-size: 11.5px; }
.record-body {
  display: block;
  margin-top: 5px;
  color: #544d41;
  font-size: 13.5px;
  line-height: 1.6;
}
.record-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 6px;
}
.record-del { color: #c4402f; font-size: 12px; font-weight: 650; }
.motion-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.motion-chip {
  padding: 5px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: #5c5548;
  font-size: 12px;
  font-weight: 650;
}
.motion-chip.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}

/* 二级页：病历本与出行票夹 */
.section-toolbar,
.ticket-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.filter-scroll {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
}
.filter-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.filter-chip {
  margin: 0;
  padding: 5px 11px;
  border: 1px solid #e1e5db;
  border-radius: 999px;
  background: #ffffff;
  color: #5b685d;
  font-size: 12px;
  font-weight: 650;
  line-height: 16px;
}
.filter-chip::after { border: 0; }
.filter-chip.active {
  border-color: #1f583c;
  background: #1f583c;
  color: #ffffff;
  font-weight: 800;
}
.toolbar-add {
  flex: none;
  margin: 0;
  padding: 6px 12px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #1d4a36 0%, #276046 100%);
  color: #fae5b2;
  font-size: 12px;
  font-weight: 800;
  line-height: 16px;
}
.toolbar-add::after { border: 0; }
.ticket-toolbar-hint {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: #707b71;
}

.med-list,
.ticket-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.med-card {
  padding: 14px;
  border: 1px solid #e4e8de;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 6px 16px -14px rgba(30, 50, 34, 0.2);
}
.med-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.med-kind {
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 800;
  line-height: 16px;
}
.med-kind.case { background: #fdece8; color: #b93c23; }
.med-kind.diagnosis { background: #e5f5ec; color: #196843; }
.med-kind.exam { background: #e8f2fc; color: #1f5c99; }
.med-kind.consultation { background: #fdf3df; color: #9c6211; }
.med-kind.medicine { background: #f2ecfa; color: #67389c; }
.med-kind.care { background: #eef6e7; color: #3d6d29; }
.med-date {
  font-size: 11.5px;
  color: #7f887d;
  font-variant-numeric: tabular-nums;
}
.med-title {
  display: block;
  font-size: 15.5px;
  font-weight: 850;
  color: #1a3124;
  line-height: 1.35;
}
.med-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 6px;
  font-size: 12px;
  color: #5b695e;
}
.med-box {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 10px;
}
.med-box.diagnosis {
  background: #f1f8f3;
  border-left: 3.5px solid #27704c;
}
.med-box.treatment {
  background: #faf6ee;
  border-left: 3.5px solid #c9862d;
}
.med-box-label {
  display: block;
  font-size: 11px;
  font-weight: 800;
  color: #465d4f;
  margin-bottom: 2px;
}
.med-box-text {
  display: block;
  font-size: 12.5px;
  color: #24362b;
  line-height: 1.55;
}
.med-note {
  display: block;
  margin-top: 7px;
  font-size: 12px;
  color: #6b7368;
  line-height: 1.5;
}
.med-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 7px;
}

/* 登机牌票根卡片 */
.ticket-pass {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  margin: 0;
  padding: 14px 15px;
  overflow: hidden;
  border: 1px solid #dce5dd;
  border-radius: 18px;
  background: #ffffff;
  text-align: left;
  box-shadow: 0 8px 20px -16px rgba(26, 48, 36, 0.24);
  box-sizing: border-box;
}
.ticket-pass::after { border: 0; }
.ticket-notch {
  position: absolute;
  top: 58%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--canvas);
  border: 1px solid #dce5dd;
  pointer-events: none;
}
.ticket-notch.left { left: -8px; }
.ticket-notch.right { right: -8px; }

.ticket-pass-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin-bottom: 6px;
}
.ticket-type {
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 15px;
}
.ticket-type.places { background: #e4f3eb; color: #185e3c; }
.ticket-type.hotels { background: #fdf1e2; color: #9c5714; }
.ticket-type.activity { background: #eaf1fb; color: #245791; }
.ticket-status {
  padding: 2px 8px;
  border-radius: 999px;
  background: #eaf4ee;
  color: #1f5f3f;
  font-size: 11px;
  font-weight: 750;
}
.ticket-status.cancelled { background: #f5eae6; color: #9a4734; }
.ticket-pass-title {
  font-size: 15px;
  font-weight: 850;
  color: #193124;
  line-height: 1.35;
}
.ticket-pass-sub {
  margin-top: 3px;
  font-size: 12px;
  color: #667369;
}
.ticket-pass-stub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin-top: 11px;
  padding-top: 9px;
  border-top: 1px dashed #d3dfd6;
}
.ticket-pass-id {
  font-size: 12px;
  font-weight: 800;
  color: #215b3e;
  font-variant-numeric: tabular-nums;
}
.ticket-pass-pet {
  font-size: 12px;
  font-weight: 650;
  color: #6f7c72;
}
.ticket-pass-note {
  margin-top: 5px;
  font-size: 11.5px;
  color: #7c867c;
  line-height: 1.45;
}

.empty-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 28px 18px;
}
.empty-block-title {
  font-size: 15px;
  font-weight: 800;
  color: #21372a;
}
.empty-block-sub {
  font-size: 12.5px;
  color: #757f75;
  line-height: 1.55;
  margin-bottom: 4px;
}
</style>
