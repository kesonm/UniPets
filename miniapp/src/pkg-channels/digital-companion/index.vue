<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { onHide, onLoad, onShareAppMessage, onShareTimeline, onShow, onUnload } from '@dcloudio/uni-app'
import { currentDeskPet, deskPetCatalog, saveDeskPet, syncDeskPet } from '../../lib/desk-pet'
import { go, message, toast, user } from '../../lib/client'
import { prepareScene, stageCompanionVideo, type SceneCanvas } from '../../lib/companion-scene'

declare const wx: {
  createMediaRecorder?: (
    canvas: SceneCanvas,
    opts: { fps: number; duration: number },
  ) => UniNamespace.MediaRecorder
}

type CompanionMode = 'studio' | 'digivice'

interface DigiSave {
  exp: number
  crystals: number
  hunger: number
  mood: number
  clean: number
  energy: number
  wins: number
  updatedAt: number
}

interface StageSpec {
  id: 'baby' | 'rookie' | 'champion' | 'ultimate'
  tier: string
  title: string
  minExp: number
  nextExp: number | null
  aura: string
}

const STAGES: StageSpec[] = [
  { id: 'baby', tier: '幼年期', title: '初生数码星灵', minExp: 0, nextExp: 100, aura: 'aura-baby' },
  { id: 'rookie', tier: '成长期', title: '元气守护兽', minExp: 100, nextExp: 280, aura: 'aura-rookie' },
  { id: 'champion', tier: '成熟期', title: '星铠幻灵兽', minExp: 280, nextExp: 600, aura: 'aura-champion' },
  { id: 'ultimate', tier: '究极体', title: '永恒星河圣兽', minExp: 600, nextExp: null, aura: 'aura-ultimate' },
]

const ZONES = [
  { id: 'meadow', name: '微风像素草原', costEnergy: 14, baseExp: 28, crystalGain: 3 },
  { id: 'ruins', name: '星河数据遗迹', costEnergy: 20, baseExp: 42, crystalGain: 6 },
  { id: 'sanctuary', name: '云端进化圣殿', costEnergy: 26, baseExp: 58, crystalGain: 10 },
] as const

const mode = ref<CompanionMode>('studio')
const ready = ref(false)
const recording = ref(false)
const video = ref('')
const error = ref('')
const action = ref(0)

// 数码宝贝养成状态
const state = ref<DigiSave>({
  exp: 0,
  crystals: 5,
  hunger: 78,
  mood: 82,
  clean: 85,
  energy: 90,
  wins: 0,
  updatedAt: Date.now(),
})
const statusToast = ref('准备就绪 · 点击下方指令或录制互动影像')
const battleLog = ref<string[]>([])
const trainingActive = ref(false)
const trainingCombo = ref(0)
const trainingCue = ref(0)
const evolvedBanner = ref('')

onLoad(options => {
  if (options?.mode === 'digivice') mode.value = 'digivice'
})

function storageKey() {
  return 'petcloud.digivice.v2.' + (user.value?.id || 'guest') + '.' + currentDeskPet.value.id
}

function clampStat(v: number) {
  return Math.max(0, Math.min(100, Math.round(v)))
}

function stageForExp(exp: number): StageSpec {
  for (let i = STAGES.length - 1; i >= 0; i--) {
    if (exp >= STAGES[i].minExp) return STAGES[i]
  }
  return STAGES[0]
}

const currentStage = computed(() => stageForExp(state.value.exp))
const level = computed(() => Math.min(99, Math.floor(state.value.exp / 45) + 1))
const battlePower = computed(() =>
  Math.round(
    120 +
      state.value.exp * 1.6 +
      (state.value.hunger + state.value.mood + state.value.clean + state.value.energy) * 0.65 +
      state.value.wins * 18,
  ),
)
const stageProgress = computed(() => {
  const st = currentStage.value
  if (st.nextExp === null) return 100
  const span = Math.max(1, st.nextExp - st.minExp)
  return Math.min(100, Math.max(0, Math.round(((state.value.exp - st.minExp) / span) * 100)))
})

function loadDigiState() {
  try {
    const raw = uni.getStorageSync(storageKey()) as Partial<DigiSave> | ''
    if (raw && typeof raw === 'object' && typeof raw.exp === 'number') {
      const elapsedHours = Math.max(0, (Date.now() - (Number(raw.updatedAt) || Date.now())) / 3_600_000)
      const decay = Math.min(35, Math.floor(elapsedHours * 3))
      state.value = {
        exp: Math.max(0, Math.round(raw.exp)),
        crystals: Math.max(0, Math.round(Number(raw.crystals) || 0)),
        hunger: clampStat((Number(raw.hunger) || 75) - decay),
        mood: clampStat((Number(raw.mood) || 80) - Math.floor(decay * 0.7)),
        clean: clampStat((Number(raw.clean) || 82) - Math.floor(decay * 0.6)),
        energy: clampStat((Number(raw.energy) || 85) + Math.floor(elapsedHours * 6)),
        wins: Math.max(0, Math.round(Number(raw.wins) || 0)),
        updatedAt: Date.now(),
      }
      return
    }
  } catch {}
  state.value = {
    exp: 0,
    crystals: 5,
    hunger: 78,
    mood: 82,
    clean: 85,
    energy: 90,
    wins: 0,
    updatedAt: Date.now(),
  }
}

function persistDigiState() {
  state.value.updatedAt = Date.now()
  try {
    uni.setStorageSync(storageKey(), state.value)
  } catch {}
}

function gainExp(delta: number) {
  const before = stageForExp(state.value.exp)
  state.value.exp = Math.max(0, state.value.exp + delta)
  const after = stageForExp(state.value.exp)
  if (after.id !== before.id) {
    evolvedBanner.value = `✦ 进化突破！${currentDeskPet.value.name}进化为【${after.tier} · ${after.title}】！`
    toast(`进化成功：${after.tier}！`)
  }
}

function pushLog(entry: string) {
  battleLog.value = [entry, ...battleLog.value].slice(0, 4)
}

function triggerPetMotion(preferredIndex?: number) {
  const count = Math.max(1, currentDeskPet.value.actions.length)
  const idx = preferredIndex !== undefined ? preferredIndex % count : (action.value + 1) % count
  action.value = idx
  destination = destination > 0 ? -0.26 : 0.26
}

function feedPet() {
  triggerPetMotion(0)
  state.value.hunger = clampStat(state.value.hunger + 26)
  state.value.mood = clampStat(state.value.mood + 8)
  gainExp(16)
  statusToast.value = `${currentDeskPet.value.name}吃下了数码能量果，饱食 +26 · EXP +16`
  pushLog(`🍖 投喂数码能量果：饱食恢复至 ${state.value.hunger}%，获得 16 EXP`)
  persistDigiState()
}

function cleanPet() {
  triggerPetMotion(1)
  state.value.clean = clampStat(state.value.clean + 30)
  state.value.mood = clampStat(state.value.mood + 10)
  gainExp(14)
  statusToast.value = `星泉洗护完成！清洁 +30 · 心情 +10 · EXP +14`
  pushLog(`🫧 星泉脉冲洗护：清洁度 ${state.value.clean}%，获得 14 EXP`)
  persistDigiState()
}

function restPet() {
  triggerPetMotion(0)
  state.value.energy = clampStat(state.value.energy + 36)
  state.value.mood = clampStat(state.value.mood + 8)
  gainExp(10)
  statusToast.value = `${currentDeskPet.value.name}在云端星舱小憩，体力 +36 · EXP +10`
  pushLog(`🌙 星舱充能休整：元气恢复至 ${state.value.energy}%`)
  persistDigiState()
}

function startTraining() {
  if (state.value.energy < 12) {
    toast('体力不足，先点「充能休整」恢复元气吧')
    return
  }
  trainingActive.value = true
  trainingCombo.value = 0
  trainingCue.value = Math.floor(Math.random() * Math.max(1, currentDeskPet.value.actions.length))
  statusToast.value = `特训开始！请依次点按屏幕下方提示的动作指令`
}

function exploreZone(zoneIndex: number) {
  const zone = ZONES[zoneIndex] || ZONES[0]
  if (state.value.energy < zone.costEnergy) {
    toast(`体力不足 ${zone.costEnergy}，请先充能休整`)
    return
  }
  if (state.value.hunger < 18) {
    toast('伴侣肚子饿啦，先投喂能量果再出发吧')
    return
  }
  triggerPetMotion(zoneIndex)
  state.value.energy = clampStat(state.value.energy - zone.costEnergy)
  state.value.hunger = clampStat(state.value.hunger - 10)
  state.value.clean = clampStat(state.value.clean - 6)
  const moraleBonus = state.value.mood >= 75 ? 12 : 4
  const earnedExp = zone.baseExp + moraleBonus
  state.value.crystals += zone.crystalGain
  state.value.wins += 1
  gainExp(earnedExp)
  statusToast.value = `巡逻大捷！在「${zone.name}」获胜，EXP +${earnedExp} · 晶核 +${zone.crystalGain}`
  pushLog(`⚔️ 探索【${zone.name}】胜利：EXP +${earnedExp}，掉落数码晶核 ×${zone.crystalGain}`)
  persistDigiState()
}

function crystalBoost() {
  if (state.value.crystals < 10) {
    toast('需集齐 10 枚数码晶核才可激发超进化脉冲（可通过巡逻冒险获取）')
    return
  }
  triggerPetMotion(1)
  state.value.crystals -= 10
  state.value.mood = 100
  state.value.energy = 100
  gainExp(85)
  statusToast.value = `✦ 数码晶核共鸣！全状态回满 · 进化经验暴增 +85 EXP`
  pushLog(`💎 消耗 10 枚晶核释放进化脉冲：EXP +85，心情与体力全满！`)
  persistDigiState()
}

async function quickSwitchPet(petId: string) {
  if (petId === currentDeskPet.value.id) return
  try {
    await saveDeskPet({ petId, enabled: true })
  } catch (e) {
    toast(message(e))
  }
}

function enterDigiviceGame() {
  mode.value = 'digivice'
  evolvedBanner.value = ''
  statusToast.value = `欢迎来到 ${currentDeskPet.value.name} 的数码伴侣空间！`
}

function publish() {
  if (!user.value) {
    toast('请先登录，再发布互动视频')
    return
  }
  stageCompanionVideo(video.value, currentDeskPet.value.name + '的互动日记', user.value.id)
  go('story-video', { from: 'companion' })
}

let canvas: SceneCanvas | undefined
let scene: Awaited<ReturnType<typeof prepareScene>> | undefined
let visible = true
let version = 0
let timer: ReturnType<typeof setInterval> | undefined
let recorder: UniNamespace.MediaRecorder | undefined
let x = 0
let destination = 0
let displayStart = 0

function render(t: number) {
  x += (destination - x) * 0.15
  scene?.draw(action.value, t, x)
}

function stopPreview() {
  if (timer) clearInterval(timer)
  timer = undefined
}

function preview() {
  stopPreview()
  if (visible && ready.value && !recording.value)
    timer = setInterval(() => render((Date.now() - displayStart) / 1000), 70)
}

function reset() {
  version++
  stopPreview()
  scene?.dispose()
  scene = undefined
  ready.value = false
  if (recorder) void recorder.destroy().catch(() => {})
  recorder = undefined
  recording.value = false
}

function findCanvas() {
  return new Promise<SceneCanvas | undefined>(resolve => {
    uni
      .createSelectorQuery()
      .select('#pet-scene')
      .fields({ node: true }, result => {
        resolve((result as unknown as { node?: SceneCanvas } | null)?.node)
      })
      .exec()
  })
}

async function load() {
  reset()
  loadDigiState()
  const seq = version
  video.value = ''
  trainingActive.value = false
  error.value = ''
  action.value = 0
  x = destination = 0
  await nextTick()
  try {
    canvas = await findCanvas()
    for (let attempt = 0; !canvas && seq === version && attempt < 8; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 80))
      canvas = await findCanvas()
    }
    if (seq !== version) return
    if (!canvas) throw new Error('找不到互动场景')
    const resource = await prepareScene(canvas, currentDeskPet.value.actions)
    if (seq !== version) {
      resource.dispose()
      return
    }
    scene = resource
    ready.value = true
    displayStart = Date.now()
    preview()
  } catch (e) {
    if (seq === version) error.value = message(e)
  }
}

function play(index: number) {
  action.value = index
  destination = destination > 0 ? -0.26 : 0.26
  if (mode.value === 'digivice' && trainingActive.value) {
    if (index !== trainingCue.value) {
      statusToast.value = `指令偏差！请点按「${currentDeskPet.value.actions[trainingCue.value]?.shortLabel || currentDeskPet.value.actions[trainingCue.value]?.label}」`
      return
    }
    trainingCombo.value++
    if (trainingCombo.value >= 3) {
      trainingActive.value = false
      state.value.energy = clampStat(state.value.energy - 12)
      state.value.mood = clampStat(state.value.mood + 12)
      gainExp(38)
      statusToast.value = `⚡ 3 连击特训完美达成！羁绊暴击 EXP +38`
      pushLog(`⚡ 完成 3 连击同步特训：获得 38 EXP，心情升至 ${state.value.mood}%`)
      persistDigiState()
    } else {
      const len = Math.max(1, currentDeskPet.value.actions.length)
      trainingCue.value = (index + 1 + Math.floor(Math.random() * Math.max(1, len - 1))) % len
      statusToast.value = `同步成功 (${trainingCombo.value}/3)！下一指令：${currentDeskPet.value.actions[trainingCue.value]?.shortLabel || currentDeskPet.value.actions[trainingCue.value]?.label}`
    }
  }
}

async function record() {
  if (recording.value || !canvas || !scene) return
  if (typeof wx.createMediaRecorder !== 'function') {
    error.value = '当前微信环境不支持录制导出，可直接点击下方进入数码伴侣养成游戏体验'
    return
  }
  const seq = version
  recording.value = true
  error.value = ''
  stopPreview()
  let local: UniNamespace.MediaRecorder | undefined
  try {
    local = wx.createMediaRecorder(canvas, { fps: 12, duration: 12 })
    recorder = local
    let receive!: (path: string) => void
    const stopped = new Promise<string>(resolve => {
      receive = resolve
    })
    local.on('stop', result => receive(result.tempFilePath || ''))
    await local.start()
    for (let frame = 0; frame < 72; frame++) {
      if (version !== seq) return
      await local.requestFrame(() => render(frame / 12))
      await new Promise(resolve => setTimeout(resolve, 80))
    }
    await local.stop()
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      video.value = await Promise.race([
        stopped,
        new Promise<string>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('未收到视频文件，请重试')), 4500)
        }),
      ])
    } finally {
      if (timeout) clearTimeout(timeout)
    }
    if (!video.value) throw new Error('视频导出失败，请重试')
    gainExp(25)
    persistDigiState()
    toast('互动视频已生成，可一键进入数码养成游戏！')
  } catch (e) {
    if (seq === version) error.value = message(e)
  } finally {
    if (seq === version) {
      await local?.destroy().catch(() => {})
      recorder = undefined
      recording.value = false
      preview()
    }
  }
}

function save() {
  uni.saveVideoToPhotosAlbum({
    filePath: video.value,
    success: () => uni.showToast({ title: '视频已保存到相册' }),
    fail: e => (error.value = e.errMsg),
  })
}

watch(
  () => currentDeskPet.value.id,
  () => {
    if (visible) void load()
  },
)

onShow(() => {
  visible = true
  void load()
  void syncDeskPet()
})
onHide(() => {
  visible = false
  reset()
})
onUnload(() => {
  visible = false
  reset()
})

const share = publicShare('digital-companion', () => ({
  title: `${currentDeskPet.value.name} · ${currentStage.value.tier}数码伴侣乐园`,
}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="digi-page">
    <!-- 顶部模式切换栏 + 一键发圈 -->
    <view class="digi-topbar">
      <view class="mode-tabs" role="tablist">
        <button
          :class="['mode-tab', { active: mode === 'studio' }]"
          @tap="mode = 'studio'"
        >
          🎬 即时交互视频
        </button>
        <button
          :class="['mode-tab', { active: mode === 'digivice' }]"
          @tap="enterDigiviceGame"
        >
          🎮 数码养成乐园
        </button>
      </view>
      <TimelineShare inline tone="dark" />
    </view>

    <!-- 切换伴侣角色条 -->
    <view class="pet-switcher">
      <scroll-view scroll-x class="pet-scroll" :show-scrollbar="false">
        <view class="pet-pills">
          <button
            v-for="item in deskPetCatalog"
            :key="item.id"
            :class="['pet-pill', { active: currentDeskPet.id === item.id }]"
            @tap="quickSwitchPet(item.id)"
          >
            {{ item.name }}
          </button>
          <button class="pet-pill custom" @tap="go('profile', { panel: 'desk-pet' })">＋ 定制 AI 桌宠</button>
        </view>
      </scroll-view>
    </view>

    <!-- 掌上数码暴龙机 (Digivice) 主屏幕舞台（双模式共用同一实时 WebGL 角色） -->
    <view :class="['digivice-shell', currentStage.aura]">
      <view class="lcd-bezel">
        <view class="lcd-hud">
          <view class="hud-left">
            <text class="hud-stage">{{ currentStage.tier }}</text>
            <text class="hud-name">{{ currentDeskPet.name }}</text>
          </view>
          <view class="hud-right">
            <text class="hud-lv">Lv.{{ level }}</text>
            <text class="hud-power">战力 {{ battlePower }}</text>
            <text class="hud-crystal">💎 {{ state.crystals }}</text>
          </view>
        </view>

        <view class="lcd-screen-wrap">
          <canvas
            id="pet-scene"
            type="webgl"
            class="lcd-canvas"
            @tap="play((action + 1) % currentDeskPet.actions.length)"
          />
          <view v-if="recording" class="rec-badge">● REC 互动录制中</view>
          <view v-else-if="mode === 'digivice'" class="stage-tag">{{ currentStage.title }}</view>
        </view>

        <!-- 实时动作触发键 -->
        <view class="action-keys">
          <button
            v-for="(item, index) in currentDeskPet.actions"
            :key="item.key"
            :class="['act-key', { active: index === action, cue: mode === 'digivice' && trainingActive && index === trainingCue }]"
            @tap="play(index)"
          >
            {{ item.shortLabel || item.label }}
          </button>
        </view>
      </view>
    </view>

    <view v-if="evolvedBanner" class="evolve-alert" @tap="evolvedBanner = ''">
      <text>{{ evolvedBanner }}</text>
    </view>

    <!-- 模式 1：即时交互视频生成工作台 -->
    <view v-if="mode === 'studio'" class="studio-panel">
      <view class="studio-card">
        <text class="panel-title">即时交互影像生成</text>
        <text class="panel-sub">录制期间可随时点按上方动作键与宠物实时互动，生成专属动态短片，并携带伴侣进入数码养成世界。</text>

        <text v-if="error" class="err-msg">{{ error }}</text>
        <button v-if="!ready && error" class="sec-btn" @tap="load">重新初始化场景</button>

        <view class="studio-ctas">
          <button class="record-btn" :disabled="!ready || recording" @tap="record">
            {{ recording ? '正在录制 · 快点按上方动作键互动…' : '✦ 一键生成 6 秒即时交互视频' }}
          </button>
          <button class="game-jump-btn" @tap="enterDigiviceGame">
            🎮 直接进入数码宝贝养成游戏 ›
          </button>
        </view>
      </view>

      <!-- 视频生成完成：预览 + 一键跳入数码宝贝游戏 -->
      <view v-if="video" class="video-result-card">
        <view class="result-head">
          <text class="result-badge">✓ 交互视频生成完成（EXP +25）</text>
        </view>
        <video class="result-video" :src="video" controls autoplay loop />
        <button class="enter-digi-hero" @tap="enterDigiviceGame">
          🚀 携带 {{ currentDeskPet.name }} 进入数码宝贝养成游戏 ›
        </button>
        <view class="result-actions">
          <button class="sec-btn" @tap="save">保存到手机相册</button>
          <button class="sec-btn gold" @tap="publish">发布到宠物创作</button>
        </view>
      </view>
    </view>

    <!-- 模式 2：数码宝贝式掌上养成与冒险游戏 -->
    <view v-else class="digi-panel">
      <view class="toast-strip">
        <text class="toast-dot">▸</text>
        <text class="toast-text">{{ statusToast }}</text>
      </view>

      <!-- 进化经验条 + 四维养成属性 -->
      <view class="stats-card">
        <view class="evo-header">
          <view>
            <text class="evo-title">{{ currentStage.tier }} · {{ currentStage.title }}</text>
            <text class="evo-exp">
              EXP {{ state.exp }}{{ currentStage.nextExp ? ` / ${currentStage.nextExp}（下一阶进化）` : '（已达究极体巅峰）' }}
            </text>
          </view>
          <button class="pulse-btn" @tap="crystalBoost">💎 晶核超进化 (10)</button>
        </view>
        <view class="evo-track">
          <view class="evo-fill" :style="{ width: stageProgress + '%' }" />
        </view>

        <view class="meters-grid">
          <view class="meter-item">
            <view class="meter-label"><text>🍖 饱食度</text><text>{{ state.hunger }}%</text></view>
            <view class="meter-bar"><view class="meter-fill amber" :style="{ width: state.hunger + '%' }" /></view>
          </view>
          <view class="meter-item">
            <view class="meter-label"><text>💛 心情值</text><text>{{ state.mood }}%</text></view>
            <view class="meter-bar"><view class="meter-fill rose" :style="{ width: state.mood + '%' }" /></view>
          </view>
          <view class="meter-item">
            <view class="meter-label"><text>🫧 清洁度</text><text>{{ state.clean }}%</text></view>
            <view class="meter-bar"><view class="meter-fill cyan" :style="{ width: state.clean + '%' }" /></view>
          </view>
          <view class="meter-item">
            <view class="meter-label"><text>⚡ 元气体力</text><text>{{ state.energy }}%</text></view>
            <view class="meter-bar"><view class="meter-fill emerald" :style="{ width: state.energy + '%' }" /></view>
          </view>
        </view>
      </view>

      <!-- 特训提示横幅 -->
      <view v-if="trainingActive" class="training-banner">
        <view>
          <text class="tr-title">⚡ 同步特训进行中（{{ trainingCombo }} / 3 连击）</text>
          <text class="tr-cue">
            请立即点按屏幕下方的「{{ currentDeskPet.actions[trainingCue]?.shortLabel || currentDeskPet.actions[trainingCue]?.label }}」按钮！
          </text>
        </view>
        <button class="tr-cancel" @tap="trainingActive = false">结束</button>
      </view>

      <!-- 四大日常掌机养成指令 -->
      <view class="care-grid">
        <button class="care-btn" @tap="feedPet">
          <text class="care-icon">🍖</text>
          <text class="care-name">投喂能量果</text>
          <text class="care-gain">饱食+26 · EXP+16</text>
        </button>
        <button class="care-btn" @tap="cleanPet">
          <text class="care-icon">🫧</text>
          <text class="care-name">星泉洗护</text>
          <text class="care-gain">清洁+30 · EXP+14</text>
        </button>
        <button class="care-btn" @tap="startTraining">
          <text class="care-icon">⚡</text>
          <text class="care-name">同步特训</text>
          <text class="care-gain">3连击 · EXP+38</text>
        </button>
        <button class="care-btn" @tap="restPet">
          <text class="care-icon">🌙</text>
          <text class="care-name">充能休整</text>
          <text class="care-gain">体力+36 · EXP+10</text>
        </button>
      </view>

      <!-- 数码世界巡逻冒险副本 -->
      <view class="adventure-card">
        <view class="adv-head">
          <text class="panel-title">数码世界巡逻冒险</text>
          <text class="adv-wins">累计胜场 {{ state.wins }}</text>
        </view>
        <view class="zone-list">
          <button
            v-for="(zone, idx) in ZONES"
            :key="zone.id"
            class="zone-row"
            @tap="exploreZone(idx)"
          >
            <view class="zone-info">
              <text class="zone-name">{{ zone.name }}</text>
              <text class="zone-meta">消耗体力 {{ zone.costEnergy }} · 奖励 {{ zone.baseExp }}+ EXP · 💎×{{ zone.crystalGain }}</text>
            </view>
            <text class="zone-go">出战 ›</text>
          </button>
        </view>

        <view v-if="battleLog.length" class="log-box">
          <text v-for="(line, i) in battleLog" :key="i" class="log-line">{{ line }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.digi-page {
  min-height: 100vh;
  padding: 12px 14px calc(36px + env(safe-area-inset-bottom));
  background: radial-gradient(circle at 50% 0%, #1c284c 0%, #0e1529 45%, #090e1c 100%);
  color: #f3efe6;
}

.digi-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mode-tabs {
  display: flex;
  flex: 1;
  gap: 4px;
  padding: 3px;
  border: 1px solid rgba(190, 210, 248, 0.18);
  border-radius: 999px;
  background: rgba(12, 19, 36, 0.72);
}
.mode-tab {
  flex: 1;
  min-height: 32px;
  margin: 0;
  padding: 4px 8px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: rgba(206, 218, 242, 0.75);
  font-size: 12px;
  font-weight: 650;
}
.mode-tab.active {
  background: linear-gradient(135deg, #f3d48c 0%, #dca649 100%);
  color: #1c1608;
  font-weight: 800;
}

.pet-switcher {
  margin: 10px 0;
}
.pet-scroll {
  width: 100%;
}
.pet-pills {
  display: flex;
  gap: 7px;
  padding: 2px 0;
}
.pet-pill {
  flex: none;
  min-height: 28px;
  margin: 0;
  padding: 3px 12px;
  border: 1px solid rgba(194, 212, 246, 0.2);
  border-radius: 999px;
  background: rgba(23, 34, 62, 0.72);
  color: #dbe6fb;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}
.pet-pill.active {
  border-color: #f1cf83;
  background: rgba(241, 207, 131, 0.2);
  color: #fae1a4;
  font-weight: 750;
}
.pet-pill.custom {
  border-style: dashed;
  border-color: rgba(154, 224, 192, 0.45);
  color: #aceed0;
}

/* 掌上数码机外壳 */
.digivice-shell {
  padding: 12px;
  border: 2px solid rgba(162, 192, 248, 0.28);
  border-radius: 26px;
  background: linear-gradient(160deg, #1f2e54 0%, #141e38 100%);
  box-shadow:
    0 18px 36px -14px rgba(3, 6, 15, 0.85),
    inset 0 1px 0 rgba(255, 255, 255, 0.16);
}
.digivice-shell.aura-rookie {
  border-color: rgba(114, 224, 176, 0.5);
}
.digivice-shell.aura-champion {
  border-color: rgba(132, 186, 255, 0.65);
  box-shadow: 0 0 24px rgba(102, 166, 255, 0.22);
}
.digivice-shell.aura-ultimate {
  border-color: rgba(246, 209, 121, 0.82);
  box-shadow: 0 0 28px rgba(246, 209, 121, 0.3);
}

.lcd-bezel {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px;
  border-radius: 18px;
  background: #0d1426;
}
.lcd-hud {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.hud-left,
.hud-right {
  display: flex;
  align-items: center;
  gap: 6px;
}
.hud-stage {
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(243, 211, 136, 0.2);
  color: #f7dca1;
  font-size: 10.5px;
  font-weight: 800;
}
.hud-name {
  color: #ffffff;
  font-size: 14px;
  font-weight: 800;
}
.hud-lv,
.hud-power,
.hud-crystal {
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  color: #cfe0ff;
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.hud-crystal {
  color: #9ff0d4;
}

.lcd-screen-wrap {
  position: relative;
  overflow: hidden;
  border: 2px solid #2b3f66;
  border-radius: 16px;
  background: #e8f2e1;
}
.lcd-canvas {
  display: block;
  width: 100%;
  height: 68vw;
  max-height: 290px;
}
.rec-badge {
  position: absolute;
  top: 10px;
  right: 10px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(204, 42, 42, 0.9);
  color: #fff;
  font-size: 11px;
  font-weight: 750;
}
.stage-tag {
  position: absolute;
  bottom: 8px;
  left: 10px;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(17, 28, 50, 0.72);
  color: #f6e2b3;
  font-size: 10.5px;
  font-weight: 700;
}

.action-keys {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.act-key {
  flex: 1;
  min-width: 68px;
  min-height: 32px;
  margin: 0;
  padding: 4px 10px;
  border: 1px solid rgba(190, 210, 248, 0.22);
  border-radius: 10px;
  background: #1a2747;
  color: #dce6fa;
  font-size: 12px;
  font-weight: 700;
}
.act-key.active {
  border-color: #88d8b0;
  background: rgba(102, 206, 158, 0.22);
  color: #c6fae0;
}
.act-key.cue {
  border-color: #f6cf73;
  background: #f3c862;
  color: #1f1706;
  font-weight: 850;
}

.evolve-alert {
  margin-top: 10px;
  padding: 10px 13px;
  border: 1px solid #f4cf7a;
  border-radius: 14px;
  background: linear-gradient(90deg, rgba(244, 207, 122, 0.24), rgba(132, 224, 184, 0.2));
  color: #fde7b2;
  font-size: 12.5px;
  font-weight: 750;
  text-align: center;
}

/* 工作台与养成卡片 */
.studio-panel,
.digi-panel {
  display: flex;
  flex-direction: column;
  gap: 11px;
  margin-top: 12px;
}
.studio-card,
.video-result-card,
.stats-card,
.adventure-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid rgba(190, 208, 244, 0.16);
  border-radius: 18px;
  background: rgba(19, 29, 54, 0.86);
}
.panel-title {
  color: #fbf6ea;
  font-size: 15px;
  font-weight: 800;
}
.panel-sub {
  color: rgba(194, 206, 230, 0.78);
  font-size: 12px;
  line-height: 1.5;
}
.err-msg {
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(214, 76, 76, 0.18);
  color: #ffb8b2;
  font-size: 12px;
}
.studio-ctas {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.record-btn {
  width: 100%;
  min-height: 44px;
  margin: 0;
  border: 0;
  border-radius: 13px;
  background: linear-gradient(135deg, #f3d289 0%, #d89f3f 100%);
  color: #1f1707;
  font-size: 14px;
  font-weight: 800;
}
.game-jump-btn {
  width: 100%;
  min-height: 40px;
  margin: 0;
  border: 1px solid rgba(140, 224, 188, 0.44);
  border-radius: 13px;
  background: rgba(52, 138, 106, 0.24);
  color: #baf5da;
  font-size: 13px;
  font-weight: 750;
}

.result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.result-badge {
  color: #9ef0c8;
  font-size: 12.5px;
  font-weight: 750;
}
.result-video {
  width: 100%;
  height: 210px;
  border-radius: 12px;
  background: #090e1b;
}
.enter-digi-hero {
  width: 100%;
  min-height: 44px;
  margin: 0;
  border: 0;
  border-radius: 13px;
  background: linear-gradient(135deg, #48c78e 0%, #259466 100%);
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 800;
}
.result-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.sec-btn {
  min-height: 38px;
  margin: 0;
  border: 1px solid rgba(196, 212, 244, 0.25);
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.06);
  color: #e6eefc;
  font-size: 12.5px;
  font-weight: 650;
}
.sec-btn.gold {
  border-color: rgba(243, 210, 137, 0.48);
  color: #f7dda0;
}

/* 数码养成面板 */
.toast-strip {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 9px 12px;
  border: 1px solid rgba(146, 224, 190, 0.28);
  border-radius: 12px;
  background: rgba(22, 46, 48, 0.65);
  font-size: 12px;
  color: #d2f8e6;
}
.toast-dot {
  color: #6ee7b7;
}
.toast-text {
  flex: 1;
  line-height: 1.4;
}

.evo-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.evo-title {
  display: block;
  color: #fae0a0;
  font-size: 14px;
  font-weight: 800;
}
.evo-exp {
  display: block;
  margin-top: 2px;
  color: rgba(194, 208, 235, 0.76);
  font-size: 11px;
}
.pulse-btn {
  flex: none;
  min-height: 30px;
  margin: 0;
  padding: 4px 10px;
  border: 1px solid rgba(159, 240, 212, 0.42);
  border-radius: 999px;
  background: rgba(54, 148, 122, 0.25);
  color: #aef7dc;
  font-size: 11px;
  font-weight: 750;
}
.evo-track {
  overflow: hidden;
  height: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
}
.evo-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #56d89c 0%, #f4cf76 100%);
}

.meters-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px 12px;
  margin-top: 2px;
}
.meter-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.meter-label {
  display: flex;
  justify-content: space-between;
  color: #d7e2f8;
  font-size: 11px;
  font-weight: 650;
}
.meter-bar {
  overflow: hidden;
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.09);
}
.meter-fill {
  height: 100%;
  border-radius: 999px;
}
.meter-fill.amber { background: #f5b64c; }
.meter-fill.rose { background: #f27c96; }
.meter-fill.cyan { background: #56c8f5; }
.meter-fill.emerald { background: #54d999; }

.training-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 13px;
  border: 1px solid rgba(246, 207, 115, 0.55);
  border-radius: 14px;
  background: rgba(102, 74, 18, 0.42);
}
.tr-title {
  display: block;
  color: #fde3a3;
  font-size: 12.5px;
  font-weight: 800;
}
.tr-cue {
  display: block;
  margin-top: 3px;
  color: #fff7e0;
  font-size: 11.5px;
}
.tr-cancel {
  flex: none;
  min-height: 28px;
  margin: 0;
  padding: 2px 10px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 999px;
  background: transparent;
  color: #f8e8c2;
  font-size: 11px;
}

.care-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}
.care-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  margin: 0;
  padding: 12px;
  border: 1px solid rgba(190, 210, 248, 0.18);
  border-radius: 16px;
  background: linear-gradient(145deg, rgba(28, 41, 74, 0.92), rgba(18, 27, 50, 0.92));
  text-align: left;
}
.care-icon {
  font-size: 18px;
}
.care-name {
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 750;
}
.care-gain {
  color: rgba(184, 202, 235, 0.75);
  font-size: 10.5px;
}

.adv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.adv-wins {
  color: #f5d386;
  font-size: 11.5px;
  font-weight: 700;
}
.zone-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.zone-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid rgba(184, 206, 246, 0.16);
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.045);
  text-align: left;
}
.zone-info {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}
.zone-name {
  color: #f4efe4;
  font-size: 13px;
  font-weight: 750;
}
.zone-meta {
  color: rgba(182, 198, 228, 0.74);
  font-size: 11px;
}
.zone-go {
  flex: none;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(243, 210, 137, 0.18);
  color: #fae0a2;
  font-size: 11.5px;
  font-weight: 750;
}

.log-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 9px 11px;
  border-radius: 11px;
  background: rgba(8, 13, 26, 0.65);
}
.log-line {
  color: rgba(196, 214, 242, 0.84);
  font-size: 11px;
  line-height: 1.45;
}
</style>
