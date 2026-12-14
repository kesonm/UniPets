<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide, onResize, onShow } from '@dcloudio/uni-app'
import { checkedInToday, companionAction, companionBubble, syncCheckinStatus } from '../lib/companion'
import { user } from '../lib/client'
import { currentDeskPet, deskPetEnabled, deskPetPosition, saveDeskPetPosition } from '../lib/desk-pet'
import CheckinModal from './CheckinModal.vue'
import DeskPetStage from './DeskPetStage.vue'

defineProps<{ docked?: boolean }>()
const emit = defineEmits<{ expand: [] }>()

const PET_SIZE = 100
const MARGIN_X = 8
const TAB_ROUTES = new Set([
  'pages/home/index',
  'pages/support/index',
  'pages/orders/index',
  'pages/pets/index',
  'pages/account/index',
])

const active = ref(true)
const dragging = ref(false)
const checkinOpen = ref(false)
const windowWidth = ref(uni.getWindowInfo?.().windowWidth || 375)
const stageRef = ref<InstanceType<typeof DeskPetStage> | null>(null)

function readBounds() {
  const info = uni.getWindowInfo?.()
  const width = info?.windowWidth || 375
  const height = info?.windowHeight || 667
  const statusBar = info?.statusBarHeight ?? 20
  const safeBottom = Math.max(0, height - (info?.safeArea?.bottom ?? height))
  const pages = getCurrentPages()
  const route = pages[pages.length - 1]?.route || ''
  const isTabPage = TAB_ROUTES.has(route)
  const minX = MARGIN_X
  const maxX = Math.max(minX, width - PET_SIZE - MARGIN_X)
  const minY = statusBar + 46
  const bottomReserve = (isTabPage ? 74 : 18) + safeBottom
  const maxY = Math.max(minY, height - PET_SIZE - bottomReserve)
  return { minX, maxX, minY, maxY }
}

function clamp(pos: { x: number; y: number }) {
  const b = readBounds()
  return {
    x: Math.min(b.maxX, Math.max(b.minX, pos.x)),
    y: Math.min(b.maxY, Math.max(b.minY, pos.y)),
  }
}

function defaultPos() {
  const b = readBounds()
  return { x: b.maxX - 4, y: Math.max(b.minY, b.maxY - 12) }
}

const pos = ref(clamp(deskPetPosition.value ?? defaultPos()))

const visible = computed(() => deskPetEnabled.value)
const bubbleBelow = computed(() => pos.value.y < 150)
const bubbleWidth = computed(() => {
  const length = Array.from(companionBubble.value).length
  return Math.min(240, Math.max(96, Math.round(length * 12.5 + 24)))
})
// Keep the bubble inside the viewport when the pet is dragged near an edge.
const bubbleLeft = computed(() => {
  const half = bubbleWidth.value / 2
  const center = pos.value.x + PET_SIZE / 2
  const minCenter = MARGIN_X + half
  const maxCenter = Math.max(minCenter, windowWidth.value - MARGIN_X - half)
  const clamped = Math.min(Math.max(center, minCenter), maxCenter)
  return clamped - pos.value.x - half
})
const wrapStyle = computed(() => ({
  width: PET_SIZE + 'px',
  height: PET_SIZE + 'px',
  transform: `translate3d(${pos.value.x}px, ${pos.value.y}px, 0)`,
}))

let startTouchX = 0
let startTouchY = 0
let startPosX = 0
let startPosY = 0
let moved = false

function syncPosition() {
  pos.value = clamp(deskPetPosition.value ?? defaultPos())
}

function onTouchStart(event: TouchEvent) {
  const touch = event.touches?.[0]
  if (!touch) return
  dragging.value = true
  moved = false
  startTouchX = touch.clientX
  startTouchY = touch.clientY
  startPosX = pos.value.x
  startPosY = pos.value.y
}

function onTouchMove(event: TouchEvent) {
  if (!dragging.value) return
  const touch = event.touches?.[0]
  if (!touch) return
  const dx = touch.clientX - startTouchX
  const dy = touch.clientY - startTouchY
  if (!moved && Math.hypot(dx, dy) < 6) return
  moved = true
  pos.value = clamp({ x: startPosX + dx, y: startPosY + dy })
}

function onTouchEnd() {
  if (!dragging.value) return
  dragging.value = false
  if (moved) {
    saveDeskPetPosition(pos.value)
  } else {
    checkinOpen.value = true
  }
}

watch(deskPetPosition, (next) => {
  if (!dragging.value && next) pos.value = clamp(next)
})
watch(() => user.value?.id, () => {
  void syncCheckinStatus(true)
}, { immediate: true })

onShow(() => {
  active.value = true
  syncPosition()
  void syncCheckinStatus()
})
onHide(() => {
  active.value = false
  dragging.value = false
  checkinOpen.value = false
})
onResize(() => {
  windowWidth.value = uni.getWindowInfo?.().windowWidth || windowWidth.value
  syncPosition()
})
watch(
  () => companionAction.value?.nonce,
  () => {
    const action = companionAction.value?.key
    if (action) stageRef.value?.triggerAction(action)
  },
)
</script>

<template>
  <button v-if="visible && docked" class="desk-pet-dock" aria-label="展开桌宠" @tap="emit('expand')">
    <image v-if="currentDeskPet.avatar" class="dock-avatar" :src="currentDeskPet.avatar" mode="aspectFit" />
    <DeskPetStage v-else :pet="currentDeskPet" :size="20" paused />
  </button>
  <view
    v-else-if="visible"
    class="floating-desk-pet"
    :class="{ dragging }"
    :style="wrapStyle"
    aria-label="点猫咪签到，可拖动"
    @touchstart="onTouchStart"
    @touchmove.stop.prevent="onTouchMove"
    @touchend="onTouchEnd"
    @touchcancel="dragging = false"
  >
    <view v-if="companionBubble" class="desk-pet-bubble" :class="{ below: bubbleBelow }" :style="{ width: bubbleWidth + 'px', left: bubbleLeft + 'px' }" role="status" aria-live="polite">{{ companionBubble }}</view>
    <view class="desk-pet-shadow" />
    <DeskPetStage ref="stageRef" :pet="currentDeskPet" :size="PET_SIZE" :paused="!active" />
    <text v-if="!checkedInToday" class="checkin-label">签到</text>
  </view>
  <CheckinModal :open="checkinOpen" @close="checkinOpen = false" />
</template>

<style scoped>
.desk-pet-dock {
  position: fixed;
  z-index: 60;
  right: 0;
  bottom: calc(72px + env(safe-area-inset-bottom, 0px));
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 44px;
  padding: 0;
  border: 1px solid #dce7df;
  border-right: 0;
  border-radius: 12px 0 0 12px;
  background: #f4f8f5;
}
.dock-avatar { width: 20px; height: 24px; }
.floating-desk-pet {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  user-select: none;
  will-change: transform;
}
.floating-desk-pet.dragging {
  opacity: 0.94;
}
.checkin-label {
  position: absolute;
  bottom: 0;
  padding: 2px 11px;
  border-radius: 10px;
  color: #fff;
  background: #405c38;
  font-size: 15px;
  font-weight: 700;
  pointer-events: none;
}
.desk-pet-shadow {
  position: absolute;
  bottom: 3px;
  left: 50%;
  width: 48px;
  height: 10px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(38, 51, 36, 0.22), rgba(38, 51, 36, 0) 72%);
  transform: translateX(-50%);
  pointer-events: none;
}
.desk-pet-bubble {
  position: absolute;
  bottom: calc(100% - 2px);
  left: 0;
  max-width: 240px;
  padding: 5px 10px;
  border: 1px solid var(--accent-edge);
  border-radius: 13px;
  background: var(--accent-soft);
  color: var(--ink);
  font-size: 15px;
  font-weight: 650;
  line-height: 1.45;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
  box-shadow: 0 3px 10px rgba(38, 51, 36, 0.14);
  pointer-events: none;
}
.desk-pet-bubble.below {
  top: calc(100% - 2px);
  bottom: auto;
}
</style>
