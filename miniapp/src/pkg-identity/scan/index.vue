<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide, onLoad, onUnload } from '@dcloudio/uni-app'
import type { Pet } from '../../../../src/lib/types'
import { api, message, petsTab, user } from '../../lib/client'
import { identityModels, listPets } from '../../lib/pets'
import { identifiableSpecies, petScanMode, scanLabels, type ScanMode, type ScanSpecies } from '../../lib/pet-identity'
import LoadState from '../../components/LoadState.vue'
import { runScan, type Progress, type ScanResult } from './session'
import { captureFrame } from './camera'

const owner = user.value?.id
const closed = ref(!owner)
const loading = ref(false)
const loadError = ref('')
const mode = ref<ScanMode>()
const target = ref<Pet>()
const choices = ref<ScanSpecies[]>([])
const species = ref<ScanSpecies>('dog')
const enrolling = computed(() => mode.value === 'enroll' || mode.value === 'upgrade')
const count = computed(() => enrolling.value ? (species.value === 'dog' ? 5 : 3) : 2)
const feature = computed(() => species.value === 'cat' ? '猫咪面部与鼻纹' : '狗狗鼻纹')
const aim = computed(() => species.value === 'cat' ? '让猫咪正对镜头，双眼和鼻子都入框' : '靠近狗狗，让鼻尖和两侧鼻孔完整入框')
const resultLabels = {
  enrolled: '登记成功', upgraded: '补录成功', verified: '核验通过', identified: '已识别宠物',
  no_match: '未能匹配', ambiguous: '无法确定身份', duplicate: '疑似重复登记', recapture: '需要重新拍摄',
}

let requestedMode = ''
let requestedId = ''
let candidates: Pet[] = []
onLoad(query => {
  requestedMode = query?.mode || ''
  requestedId = query?.petId || ''
  void load()
})

function sameOwner() {
  return !!owner && user.value?.id === owner
}

async function load() {
  if (loading.value || closed.value) return
  loading.value = true
  loadError.value = ''
  try {
    const [pets, models] = await Promise.all([listPets(), identityModels()])
    if (closed.value || !sameOwner()) return
    if (requestedMode === 'identify') {
      choices.value = identifiableSpecies(pets, models)
      if (!choices.value.length) throw new Error('本账号暂无可识别的宠物，请先登记或补录')
      candidates = pets.filter(pet => petScanMode(pet, models) === 'verify')
      species.value = choices.value[0]
      mode.value = 'identify'
    } else {
      const pet = pets.find(item => item.id === requestedId)
      const available = petScanMode(pet, models)
      if (!pet || pet.species === 'other' || !available || available !== requestedMode) {
        throw new Error('档案或扫描服务已变化，请返回宠物身份证页重新选择')
      }
      target.value = pet
      species.value = pet.species
      mode.value = available
    }
    uni.setNavigationBarTitle({ title: scanLabels[mode.value] })
  } catch (err) {
    loadError.value = message(err)
  } finally {
    loading.value = false
  }
}

const cameraOpen = ref(false)
const pending = ref(false)
const permissionError = ref(false)
const notice = ref('')
const progress = ref<Progress>()
const result = ref<ScanResult>()
const finishing = computed(() => progress.value?.phase === 'finishing')
let revision = 0
let cameraTimer: ReturnType<typeof setTimeout>

function start() {
  if (!mode.value || cameraOpen.value || pending.value || closed.value || !sameOwner()) return
  notice.value = ''
  permissionError.value = false
  cameraOpen.value = true
  cameraTimer = setTimeout(cameraError, 20000)
}

function cancel(reason: string) {
  if (!cameraOpen.value) return
  revision++
  clearTimeout(cameraTimer)
  cameraOpen.value = false
  progress.value = undefined
  notice.value = reason
}

function cameraError() {
  if (!cameraOpen.value) return
  permissionError.value = true
  cancel('无法打开相机，请检查微信和小程序的相机权限后重试')
}

async function ready() {
  if (!mode.value || !cameraOpen.value || pending.value) return
  clearTimeout(cameraTimer)
  const run = ++revision
  const current = () => run === revision && !closed.value
  pending.value = true
  try {
    const camera = uni.createCameraContext()
    const selected = species.value
    const response = await runScan(
      mode.value === 'identify'
        ? { mode: 'identify', species: selected }
        : { mode: mode.value, species: selected, petId: target.value!.id },
      {
        request: api,
        current,
        sameOwner,
        capture: () => captureFrame(camera),
        pause: ms => new Promise(resolve => setTimeout(resolve, ms)),
        progress(value) {
          progress.value = value
          if (value.phase === 'finishing') cameraOpen.value = false
        },
      },
    )
    if (!response || !current() || !sameOwner()) return
    if (response.status === 'identified') {
      const id = response.pet?.id
      if (!candidates.some(pet => pet.id === id && pet.species === selected)) {
        throw new Error('识别结果与本账号的档案不符，请返回刷新')
      }
      const pages = getCurrentPages<{ getOpenerEventChannel?(): UniNamespace.EventChannel }>()
      pages[pages.length - 1]?.getOpenerEventChannel?.()?.emit('petIdentified', id)
    }
    result.value = response
  } catch (err) {
    if (current()) notice.value = message(err)
  } finally {
    cameraOpen.value = false
    pending.value = false
    progress.value = undefined
  }
}

function close() {
  closed.value = true
  cancel('')
  target.value = undefined
  result.value = undefined
  candidates = []
}
watch(() => user.value?.id, close, { flush: 'sync' })
onHide(() => cancel('扫描已中断，准备好后请重新开始'))
onUnload(close)

function back() {
  if (getCurrentPages().length > 1) uni.navigateBack({ fail: petsTab })
  else petsTab()
}
</script>

<template>
  <view class="screen identity-page scan">
    <view v-if="closed" class="panel">
      <text class="heading">登录状态已变化</text>
      <text class="description">请从当前账号的宠物身份证页重新进入。</text>
      <button class="primary" @tap="petsTab()">返回宠物身份证</button>
    </view>
    <view v-else-if="!mode">
      <LoadState :loading="loading" :error="loadError" @retry="load" />
      <button v-if="loadError" class="back" @tap="back">返回</button>
    </view>
    <view v-else-if="result" class="panel outcome">
      <view :class="['seal', { success: result.pet }]">{{ result.pet ? '✓' : '!' }}</view>
      <text class="title">{{ resultLabels[result.status] }}</text>
      <view v-if="result.pet" class="receipt">
        <text class="heading">{{ result.pet.name }}</text>
        <text user-select>NO. {{ result.pet.identityNumber }}</text>
      </view>
      <text class="description">{{ result.message }}</text>
      <button v-if="result.pet" class="primary" @tap="back">查看宠物身份证</button>
      <template v-else>
        <button v-if="result.status !== 'duplicate'" class="primary" @tap="result = undefined">重新扫描</button>
        <button class="back" @tap="back">返回宠物档案</button>
      </template>
    </view>
    <view v-else-if="finishing" class="panel outcome">
      <text class="title">拍摄完成</text>
      <text class="description">{{ enrolling ? '正在检查是否重复登记…' : '正在比对宠物身份…' }}</text>
    </view>
    <template v-else-if="cameraOpen">
      <view class="spread">
        <text class="heading">{{ feature }}</text>
        <text class="count">已采集 {{ progress?.accepted || 0 }} / {{ progress?.requiredFrames || count }} 张</text>
      </view>
      <view class="meter" role="progressbar" :aria-valuenow="progress?.accepted || 0" :aria-valuemax="progress?.requiredFrames || count">
        <view v-for="i in (progress?.requiredFrames || count)" :key="i" :class="{ filled: i <= (progress?.accepted || 0) }" />
      </view>
      <view class="viewfinder">
        <camera class="camera" device-position="back" flash="off" resolution="high"
          @initdone="ready" @error="cameraError" @stop="cancel('相机已中断，请重新开始')" />
        <cover-view :class="['guide', species]" />
        <cover-view class="live-label">
          {{ !progress ? '正在准备相机' : progress.phase === 'checking' ? '正在检查照片' : '自动拍摄中' }}
        </cover-view>
      </view>
      <view :class="['prompt', { correction: progress?.feedback }]" aria-live="polite">
        <text>{{ progress?.feedback || aim }}</text>
        <text class="detail">{{ progress?.feedback ? '调整后将自动重拍这一张' : '保持稳定，无需按快门' }}</text>
      </view>
      <button class="back" id="cancel-scan" @tap="cancel('本次扫描已取消')">取消扫描</button>
    </template>
    <template v-else>
      <view class="panel">
        <text class="eyebrow">{{ scanLabels[mode] }} · {{ feature }}</text>
        <text class="title">{{ target?.name || '查找对应的宠物身份证' }}</text>
        <text v-if="target?.identityNumber" class="number">NO. {{ target.identityNumber }}</text>
        <text v-if="mode === 'identify'" class="description">只比对本账号内已完成多张照片登记的宠物。</text>
        <text v-else-if="mode === 'verify'" class="description">将现场拍摄的照片与这张身份证的登记特征进行比对。</text>
        <text v-else-if="mode === 'upgrade'" class="description">补录后即可核验和识别，原证号和亮证码保持不变。</text>
        <text v-else class="description">登记前会检查是否重复。请确认正在为上方宠物拍摄。</text>
        <view v-if="choices.length > 1" class="choices">
          <button v-for="kind in choices" :key="kind" :class="{ chosen: species === kind }"
            :aria-pressed="species === kind" @tap="species = kind">{{ kind === 'cat' ? '猫咪' : '狗狗' }}</button>
        </view>
      </view>
      <view class="steps">
        <view class="step">
          <text class="step-no">1</text>
          <view class="grow">
            <text class="step-title">找一处光线均匀的地方</text>
            <text class="detail">请只拍一只宠物，避开人脸、逆光和反光。</text>
          </view>
        </view>
        <view class="step">
          <text class="step-no">2</text>
          <view class="grow">
            <text class="step-title">{{ species === 'cat' ? '拍清正脸' : '对准鼻头' }}</text>
            <text class="detail">{{ aim }}。</text>
          </view>
        </view>
        <view class="step">
          <text class="step-no">3</text>
          <view class="grow">
            <text class="step-title">自动采集 {{ count }} 张清晰照片</text>
            <text class="detail">每张拍摄时保持稳定，按屏幕提示微调角度。</text>
          </view>
        </view>
      </view>
      <text v-if="notice" class="notice" role="alert">{{ notice }}</text>
      <button v-if="permissionError" class="back" open-type="openSetting">打开权限设置</button>
      <text class="consent">开始后，相机会连续拍照并逐张上传至拼宠宠，用于{{ enrolling ? '提取和保存宠物身份特征、检查重复登记' : '本次宠物身份比对' }}。可随时取消拍摄。</text>
      <button class="primary" id="start-scan" :disabled="pending" @tap="start">
        {{ pending ? '正在结束上次扫描…' : '同意并开始扫描' }}
      </button>
    </template>
  </view>
</template>

<style scoped>
.scan { padding: 20px 18px calc(24px + env(safe-area-inset-bottom, 0px)); }
.panel {
  border: 1px solid #e4d9c2;
  border-radius: 22px;
  padding: 22px 19px;
  background: linear-gradient(125deg, #fffef9, #f7f1e2);
  box-shadow: 0 12px 20px -19px #63523170;
}
.eyebrow, .number { display: block; color: #85612b; font-size: 13px; font-weight: 700; }
.eyebrow { margin-bottom: 10px; }
.number { margin-top: 6px; }
.description, .detail, .consent { display: block; color: #59665e; font-size: 13px; line-height: 1.65; }
.description { margin-top: 12px; font-size: 14px; }
.choices, .meter { display: flex; gap: 8px; margin-top: 15px; }
.choices button { flex: 1; border-radius: 20px; }
.choices .chosen, button.primary { background: #1d4a36; color: #fff2d3; border-color: #1d4a36; }
.steps { margin: 24px 4px; }
.step { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 18px; }
.step-no, .seal {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 25px;
  height: 25px;
  border-radius: 50%;
  background: #e5ecdc;
  font-weight: 800;
}
.step-title { display: block; margin-bottom: 3px; font-size: 16px; font-weight: 750; }
button.primary, button.back { width: 100%; min-height: 46px; margin-top: 14px; border-radius: 24px; font-size: 15px; }
.consent { margin: 16px 4px 0; font-size: 12px; }
.count { font-variant-numeric: tabular-nums; font-weight: 700; }
.meter { gap: 5px; margin: 9px 0 16px; }
.meter view { flex: 1; height: 5px; border-radius: 5px; background: #dce1d5; }
.meter view.filled { background: #2d6a4f; }
.viewfinder { position: relative; height: min(108vw, 54vh); overflow: hidden; border-radius: 22px; background: #18251f; }
.camera { display: block; width: 100%; height: 100%; }
.guide { position: absolute; box-sizing: border-box; border: 2px solid #fff3c9; border-radius: 50%; }
.guide.cat { top: 16%; left: 10%; width: 80%; height: 68%; }
.guide.dog { top: 31%; left: 19%; width: 62%; height: 38%; }
.live-label {
  position: absolute;
  bottom: 12px;
  left: 50%;
  width: 134px;
  margin-left: -67px;
  line-height: 30px;
  border-radius: 18px;
  background: rgba(19, 40, 32, .75);
  color: white;
  text-align: center;
  font-size: 13px;
}
.prompt, .notice { display: block; padding: 12px; border-radius: 14px; font-size: 15px; font-weight: 700; }
.prompt { margin-top: 10px; text-align: center; }
.prompt .detail { margin-top: 5px; font-weight: 500; }
.correction, .notice, .seal { color: #804721; background: #f8e9cf; }
.outcome { margin-top: 8vh; text-align: center; }
.seal { width: 56px; height: 56px; margin: 0 auto 16px; font-size: 26px; }
.seal.success { background: #dcebd6; color: #1d4a36; }
.receipt { margin: 18px 0; padding: 15px; border-radius: 14px; background: #ffffffc9; color: #85612b; overflow-wrap: anywhere; }
</style>
