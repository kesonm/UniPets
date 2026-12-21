<script setup lang="ts">
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { Asset, Memory, Pet } from '../../../../src/lib/types'
import { healthNames, type HealthKind, type PetRecords } from '../../../../src/h5/business'
import { api, confirm, downloadAsset, genderNames, go, petsTab, speciesNames, toast, today, user } from '../../lib/client'
import { getPet, petFields, scanPetIdentity } from '../../lib/pets'
import { choosePhoto } from '../../lib/photo'
import { pageLoad, submitAction } from '../../lib/page'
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
const models = ref<string[]>([])
const tab = ref('资料')
const tabs = ['资料', '相册', '成长记忆', '健康', '纪念馆', '已有动作']
const photoUrls = ref<Record<string, string>>({})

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
  const requestedTab = tabs.find(name => name === q?.tab || encodeURIComponent(name) === q?.tab)
  if (requestedTab) tab.value = requestedTab
})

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
  const [p, a, m, r, s] = await Promise.all([
    getPet(id.value),
    api<{ assets: Asset[] }>('/assets?petId=' + id.value),
    api<{ memories: Memory[] }>('/memories'),
    api<PetRecords>('/h5/pet-records/' + id.value),
    api<{ species: string[] }>('/pets/identity'),
  ])
  if (user.value?.id !== owner) return
  pet.value = p
  assets.value = a.assets
  memories.value = m.memories.filter(x => x.petId === id.value)
  records.value = r
  models.value = s.species
  memorialTitle.value = r.memorial?.title || ''
  remembrance.value = r.memorial?.remembrance || ''
  uni.setNavigationBarTitle({ title: p.name + '的手帐' })
  void hydratePhotoUrls(a.assets)
}

const { error, loading, refresh } = pageLoad(load, () => {
  pet.value = undefined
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
    if (!(await confirm('删除宠物档案', '将同时删除这只宠物的照片和记忆，删除后无法恢复。'))) return
    await api('/pets/' + id.value, 'DELETE')
    petsTab()
  })
}

function enroll() {
  return run(async () => {
    const updated = await scanPetIdentity(id.value)
    if (!updated) return
    pet.value = updated
    toast('宠物身份证已生成')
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
    await saved('记录已保存')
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
                <text class="pet-stat-text">照片 {{ photos.length }}</text>
                <text class="pet-stat-dot">·</text>
                <text class="pet-stat-text">记忆 {{ memories.length }}</text>
                <text class="pet-stat-dot">·</text>
                <text class="pet-stat-text">健康 {{ records?.health.length || 0 }}</text>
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
              v-if="!pet.identityNumber && models.includes(pet.species)"
              class="pet-btn"
              :disabled="busy"
              @tap="enroll"
            >
              {{ busy ? '正在识别…' : '扫描鼻纹' }}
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

        <!-- 3. 成长记忆 & 健康 -->
        <template v-if="tab === '成长记忆' || tab === '健康'">
          <view class="pet-panel">
            <text class="panel-heading">添加{{ tab === '健康' ? '健康记录' : '成长记忆' }}</text>
            <text class="label">日期</text>
            <picker mode="date" :value="day" @change="day = String($event.detail.value)">
              <view class="field">{{ day }}</view>
            </picker>
            <template v-if="tab === '健康'">
              <text class="label">类别</text>
              <ChoiceField v-model="kind" :options="healthKinds" />
            </template>
            <text class="label">标题</text>
            <input v-model="title" :always-embed="true" maxlength="100" :placeholder="tab === '健康' ? '如 急性肠胃炎病历 / 年度体检诊断' : '写个简短标题'" />
            <template v-if="tab === '健康'">
              <text class="label">就诊医院（选填）</text>
              <input v-model="hospital" :always-embed="true" maxlength="120" placeholder="如 瑞鹏宠物医院" />
              <text class="label">主治医生（选填）</text>
              <input v-model="doctor" :always-embed="true" maxlength="60" placeholder="接诊医生姓名" />
              <text class="label">诊断结论（选填）</text>
              <textarea v-model="diagnosis" maxlength="500" placeholder="填写医生诊断结论或体征说明…" />
              <text class="label">治疗 / 用药方案（选填）</text>
              <textarea v-model="treatment" maxlength="1000" placeholder="填写治疗方案、用药剂量或复查医嘱…" />
            </template>
            <text class="label">{{ tab === '健康' ? '补充备注' : '记录内容' }}</text>
            <textarea v-model="content" :maxlength="tab === '健康' ? 1500 : 5000" placeholder="记录当时的细节或注意事项…" />
            <template v-if="tab === '成长记忆' && photos.length">
              <text class="label">关联照片</text>
              <ChoiceField v-model="memoryPhoto" :options="photoChoices" />
            </template>
            <view class="panel-actions">
              <button class="pet-btn primary" :disabled="busy || !title.trim()" @tap="addRecord">保存记录</button>
            </view>
          </view>

          <view v-if="tab === '成长记忆'" class="pet-panel">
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

          <view v-else class="pet-panel">
            <text class="panel-heading">病历与健康记录</text>
            <text v-if="!records?.health.length" class="empty">还没有病历或健康记录</text>
            <view v-for="h in records?.health" :key="h.id" class="record-item">
              <view class="record-head">
                <text class="record-title">[{{ healthNames[h.kind] || h.kind }}] {{ h.title }}</text>
                <text class="record-date">{{ h.happenedOn }}</text>
              </view>
              <text v-if="h.hospital || h.doctor" class="record-body">{{ [h.hospital ? '医院：' + h.hospital : '', h.doctor ? '医生：' + h.doctor : ''].filter(Boolean).join(' · ') }}</text>
              <text v-if="h.diagnosis" class="record-body">诊断：{{ h.diagnosis }}</text>
              <text v-if="h.treatment" class="record-body">方案：{{ h.treatment }}</text>
              <text v-if="h.note" class="record-body">{{ h.note }}</text>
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
</style>
