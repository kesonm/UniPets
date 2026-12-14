<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { onHide, onShow, onUnload } from '@dcloudio/uni-app'
import { currentDeskPet, syncDeskPet } from '../../lib/desk-pet'
import { go, message, toast, user } from '../../lib/client'
import { prepareScene, stageCompanionVideo, type SceneCanvas } from '../../lib/companion-scene'

declare const wx: {
  createMediaRecorder?: (
    canvas: SceneCanvas,
    opts: { fps: number; duration: number },
  ) => UniNamespace.MediaRecorder
}
const ready = ref(false),
  recording = ref(false),
  video = ref(''),
  error = ref(''),
  action = ref(0),
  room = ref(false),
  score = ref(0)
const cue = ref(0),
  hint = ref(''),
  sessions = ref(0)
function progressKey() {
  return 'petcloud.companion.practice.' + (user.value?.id || 'guest') + '.' + currentDeskPet.value.id
}
function startPractice() {
  score.value = 0
  room.value = true
  hint.value = ''
  sessions.value = Number(uni.getStorageSync(progressKey())) || 0
  cue.value = Math.floor(Math.random() * currentDeskPet.value.actions.length)
}
function publish() {
  if (!user.value) {
    toast('请先登录，再发布互动视频')
    return
  }
  stageCompanionVideo(video.value, currentDeskPet.value.name + '的互动日记', user.value.id)
  go('story-video', { from: 'companion' })
}
let canvas: SceneCanvas | undefined,
  scene: Awaited<ReturnType<typeof prepareScene>> | undefined,
  visible = true,
  version = 0
let timer: ReturnType<typeof setInterval> | undefined,
  recorder: UniNamespace.MediaRecorder | undefined,
  x = 0,
  destination = 0,
  displayStart = 0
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
  return new Promise<SceneCanvas | undefined>((resolve) => {
    uni.createSelectorQuery().select('#pet-scene').fields({ node: true }, result => {
      resolve((result as unknown as {node?: SceneCanvas} | null)?.node)
    }).exec()
  })
}
async function load() {
  reset()
  const seq = version
  video.value = ''
  room.value = false
  score.value = 0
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
  if (room.value) {
    if (index !== cue.value) {
      hint.value = '再试试提示的动作'
      return
    }
    hint.value = '回应成功'
    score.value++
    if (score.value === 5) {
      sessions.value++
      uni.setStorageSync(progressKey(), sessions.value)
      room.value = false
      toast('完成一轮陪伴训练')
    } else
      cue.value =
        (index + 1 + Math.floor(Math.random() * Math.max(1, currentDeskPet.value.actions.length - 1))) %
        currentDeskPet.value.actions.length
  }
}
async function record() {
  if (recording.value || !canvas || !scene) return
  if (typeof wx.createMediaRecorder !== 'function') {
    error.value = '当前微信版本不支持互动视频生成，请在支持录制的手机微信中打开'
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
    const stopped = new Promise<string>((resolve) => {
      receive = resolve
    })
    local.on('stop', (result) => receive(result.tempFilePath || ''))
    await local.start()
    for (let frame = 0; frame < 72; frame++) {
      if (version !== seq) return
      await local.requestFrame(() => render(frame / 12))
      await new Promise((resolve) => setTimeout(resolve, 80))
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
    success: () => uni.showToast({ title: '视频已保存' }),
    fail: (e) => (error.value = e.errMsg),
  })
}
watch(
  () => currentDeskPet.value,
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
</script>
<template>
  <view class="screen">
    <view class="actions">
      <text class="heading">{{ currentDeskPet.name }}</text>
      <button @tap="go('profile')">选择或生成宠物</button>
    </view>
    <canvas
      id="pet-scene"
      type="webgl"
      class="scene"
      @tap="play((action + 1) % currentDeskPet.actions.length)"
    />
    <view class="chips">
      <button
        v-for="(item, index) in currentDeskPet.actions"
        :key="item.key"
        :class="['chip', { active: index === action }]"
        @tap="play(index)"
      >
        {{ item.shortLabel || item.label }}
      </button>
    </view>
    <view v-if="room" class="card">
      <text class="heading">陪伴训练 · {{ score }} / 5</text>
      <text class="line">
        请回应「{{ currentDeskPet.actions[cue]?.shortLabel || currentDeskPet.actions[cue]?.label }}」
      </text>
      <text class="sub">{{ hint }}</text>
    </view>
    <text v-if="sessions" class="sub">这只宠物已完成 {{ sessions }} 轮陪伴训练</text>
    <text v-if="error" class="error">{{ error }}</text>
    <button v-if="!ready && error" @tap="load">重新加载</button>
    <button :disabled="!ready || recording" @tap="record">
      {{ recording ? '录制中 · 点击动作与宠物互动' : '生成 6 秒互动视频' }}
    </button>
    <video v-if="video" :src="video" controls style="width: 100%" />
    <view v-if="video" class="actions">
      <button @tap="save">保存视频</button>
      <button @tap="publish">发布到宠物创作</button>
      <button @tap="startPractice">进入陪伴训练</button>
    </view>
  </view>
</template>
<style scoped>
.scene {
  width: 100%;
  height: 82vw;
  border-radius: 18px;
  background: #e8f2e1;
}
</style>
