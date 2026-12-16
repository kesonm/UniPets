<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { defaultOffers, getHostOffers } from '../lib/partner-offers'
import type { HostTier } from '../../../shared/partners.mjs'
import { go } from '../lib/client'

const props = defineProps<{ active: boolean }>()
const offers = ref(defaultOffers)
watch(() => props.active, active => {
  if (active) void getHostOffers().then(value => { offers.value = value }).catch(() => {})
}, { immediate: true })

type TierMeta = {
  id: HostTier
  badge: string
  glyph: string
}

const tierMeta: Record<HostTier, TierMeta> = {
  star: { id: 'star', badge: 'STAR', glyph: '★' },
  platinum: { id: 'platinum', badge: 'PLATINUM', glyph: '✦' },
  diamond: { id: 'diamond', badge: 'DIAMOND', glyph: '❖' },
}

const plans = computed(() => offers.value.map(plan => ({
  ...plan,
  priceYuan: plan.priceCents / 100,
  discountLabel: (plan.percent / 10).toFixed(1).replace(/\.0$/, '') + '折',
  ...tierMeta[plan.id],
})))

const activeIndex = ref(0)
const dragX = ref(0)
const dragY = ref(0)
const dragging = ref(false)
const discarding = ref(false)
const suppressTransition = ref(false)
const discardX = ref(0)
const discardY = ref(0)

let startX = 0
let startY = 0
let moved = false
let discardTimer: ReturnType<typeof setTimeout> | null = null
let resetTimer: ReturnType<typeof setTimeout> | null = null

const frontPlan = computed(() => plans.value[activeIndex.value % plans.value.length])
const secondPlan = computed(() => plans.value[(activeIndex.value + 1) % plans.value.length])
const thirdPlan = computed(() => plans.value[(activeIndex.value + 2) % plans.value.length])

const frontStyle = computed(() => {
  if (discarding.value) {
    const rot = Math.max(-24, Math.min(24, discardX.value * 0.08))
    return {
      transform: `translate3d(${discardX.value}px, ${discardY.value}px, 0) rotate(${rot}deg) scale(0.92)`,
      opacity: '0',
      transition: 'transform 0.22s ease-out, opacity 0.22s ease-out',
    }
  }
  const rot = Math.max(-16, Math.min(16, dragX.value * 0.07))
  return {
    transform: `translate3d(${dragX.value}px, ${dragY.value}px, 0) rotate(${rot}deg)`,
    opacity: '1',
    transition: dragging.value || suppressTransition.value ? 'none' : 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)',
  }
})

function onTouchStart(e: { touches?: ArrayLike<{ clientX: number; clientY: number }> }) {
  if (discarding.value) return
  const touch = e.touches?.[0]
  if (!touch) return
  startX = touch.clientX
  startY = touch.clientY
  moved = false
  dragging.value = true
  dragX.value = 0
  dragY.value = 0
}

function onTouchMove(e: { touches?: ArrayLike<{ clientX: number; clientY: number }> }) {
  if (!dragging.value || discarding.value) return
  const touch = e.touches?.[0]
  if (!touch) return
  const dx = touch.clientX - startX
  const dy = touch.clientY - startY
  if (!moved && Math.hypot(dx, dy) > 6) moved = true
  dragX.value = dx
  dragY.value = dy
}

function finishDiscard(dx: number, dy: number) {
  const dist = Math.hypot(dx, dy) || 1
  const ux = dx / dist
  const uy = dy / dist
  discardX.value = Math.round(ux * 340)
  discardY.value = Math.round(uy * 240)
  discarding.value = true
  if (discardTimer) clearTimeout(discardTimer)
  if (resetTimer) clearTimeout(resetTimer)
  discardTimer = setTimeout(() => {
    suppressTransition.value = true
    activeIndex.value = (activeIndex.value + 1) % plans.value.length
    dragX.value = 0
    dragY.value = 0
    discardX.value = 0
    discardY.value = 0
    discarding.value = false
    discardTimer = null
    resetTimer = setTimeout(() => {
      suppressTransition.value = false
      resetTimer = null
    }, 45)
  }, 220)
}

function onTouchEnd() {
  if (!dragging.value || discarding.value) return
  dragging.value = false
  const dx = dragX.value
  const dy = dragY.value
  const dist = Math.hypot(dx, dy)
  if (dist >= 34) {
    finishDiscard(dx, dy)
    return
  }
  dragX.value = 0
  dragY.value = 0
  if (!moved || dist < 8) {
    go('partner', { type: 'host', tier: frontPlan.value.id })
  }
}

function onTouchCancel() {
  dragging.value = false
  if (!discarding.value) {
    dragX.value = 0
    dragY.value = 0
  }
}

onBeforeUnmount(() => {
  if (discardTimer) {
    clearTimeout(discardTimer)
    discardTimer = null
  }
  if (resetTimer) {
    clearTimeout(resetTimer)
    resetTimer = null
  }
})
</script>

<template>
  <view class="partner-deck-wrap">
    <!-- 多层级叠加卡片舞台（直接作为整体区域，无外层背景框；任意方向滑动丢弃切换，无限循环） -->
    <view
      class="deck-stage"
      @touchstart.stop="onTouchStart"
      @touchmove.stop.prevent="onTouchMove"
      @touchend.stop="onTouchEnd"
      @touchcancel.stop="onTouchCancel"
    >
      <!-- 第三层（最底层） -->
      <view
        :class="['deck-card', 'layer-third', thirdPlan.id, { promoting: discarding, instant: suppressTransition }]"
        aria-hidden="true"
      >
        <view class="card-top">
          <text class="card-kicker">主理人入驻 · {{ thirdPlan.badge }}</text>
          <text class="card-glyph">{{ thirdPlan.glyph }}</text>
        </view>
        <view class="card-mid">
          <text class="card-name">{{ thirdPlan.label }}</text>
          <view class="card-price-row">
            <text class="card-yen">¥</text>
            <text class="card-price">{{ thirdPlan.priceYuan }}</text>
          </view>
        </view>
        <view class="card-foot">
          <text class="card-benefit">买商品享 {{ thirdPlan.discountLabel }}</text>
          <text class="card-cta">查看权益 ›</text>
        </view>
      </view>

      <!-- 第二层（中层） -->
      <view
        :class="['deck-card', 'layer-second', secondPlan.id, { promoting: discarding, instant: suppressTransition }]"
        aria-hidden="true"
      >
        <view class="card-top">
          <text class="card-kicker">主理人入驻 · {{ secondPlan.badge }}</text>
          <text class="card-glyph">{{ secondPlan.glyph }}</text>
        </view>
        <view class="card-mid">
          <text class="card-name">{{ secondPlan.label }}</text>
          <view class="card-price-row">
            <text class="card-yen">¥</text>
            <text class="card-price">{{ secondPlan.priceYuan }}</text>
          </view>
        </view>
        <view class="card-foot">
          <text class="card-benefit">买商品享 {{ secondPlan.discountLabel }}</text>
          <text class="card-cta">查看权益 ›</text>
        </view>
      </view>

      <!-- 第一层（顶层可任意方向滑动丢弃） -->
      <view
        :class="['deck-card', 'layer-front', frontPlan.id]"
        :style="frontStyle"
        role="button"
        :aria-label="frontPlan.label + ' ¥' + frontPlan.priceYuan + ' 买商品享' + frontPlan.discountLabel + '，任意方向滑动切换'"
      >
        <view class="card-top">
          <text class="card-kicker">主理人入驻 · {{ frontPlan.badge }}</text>
          <text class="card-glyph">{{ frontPlan.glyph }}</text>
        </view>
        <view class="card-mid">
          <text class="card-name">{{ frontPlan.label }}</text>
          <view class="card-price-row">
            <text class="card-yen">¥</text>
            <text class="card-price">{{ frontPlan.priceYuan }}</text>
          </view>
        </view>
        <view class="card-foot">
          <text class="card-benefit">买商品享 {{ frontPlan.discountLabel }}</text>
          <text class="card-cta">查看权益 ›</text>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.partner-deck-wrap {
  position: relative;
  width: 100%;
  padding-bottom: 20px;
  box-sizing: border-box;
}

.deck-stage {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 122px;
  touch-action: none;
  user-select: none;
}

.deck-card {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 14px 18px 13px;
  border-radius: 20px;
  box-sizing: border-box;
  will-change: transform, opacity;
}

.layer-front {
  z-index: 4;
  box-shadow: 0 14px 28px -16px rgba(42, 56, 44, 0.32);
}
.layer-second {
  z-index: 3;
  transform: translate3d(0, 10px, 0) scale(0.95);
  opacity: 0.92;
  box-shadow: 0 10px 20px -14px rgba(42, 56, 44, 0.24);
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease;
  pointer-events: none;
}
.layer-second.promoting {
  transform: translate3d(0, 0, 0) scale(1);
  opacity: 1;
}
.layer-third {
  z-index: 2;
  transform: translate3d(0, 19px, 0) scale(0.9);
  opacity: 0.78;
  box-shadow: 0 8px 16px -14px rgba(42, 56, 44, 0.18);
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease;
  pointer-events: none;
}
.layer-third.promoting {
  transform: translate3d(0, 10px, 0) scale(0.95);
  opacity: 0.92;
}
.deck-card.instant {
  transition: none !important;
}

/* 三档卡面与价格色区分 */
.deck-card.star {
  border: 1px solid #e7ca88;
  background: linear-gradient(142deg, #fff6df 0%, #f1d698 100%);
  color: #5a3c14;
}
.deck-card.star .card-kicker {
  background: rgba(154, 93, 18, 0.14);
  color: #8c510d;
}
.deck-card.star .card-price-row {
  color: #a84e0d;
}
.deck-card.star .card-foot {
  border-top-color: rgba(140, 81, 13, 0.16);
}
.deck-card.star .card-cta {
  background: rgba(140, 81, 13, 0.14);
  color: #6f3f0a;
}

.deck-card.platinum {
  border: 1px solid #bfd7c8;
  background: linear-gradient(142deg, #f3faf6 0%, #cfe4d8 100%);
  color: #214434;
}
.deck-card.platinum .card-kicker {
  background: rgba(31, 98, 67, 0.12);
  color: #1c5c3e;
}
.deck-card.platinum .card-price-row {
  color: #166844;
}
.deck-card.platinum .card-foot {
  border-top-color: rgba(28, 92, 62, 0.16);
}
.deck-card.platinum .card-cta {
  background: rgba(28, 92, 62, 0.13);
  color: #1a5439;
}

.deck-card.diamond {
  border: 1px solid #d2c1e6;
  background: linear-gradient(142deg, #f7f1fd 0%, #d6c4eb 100%);
  color: #422b60;
}
.deck-card.diamond .card-kicker {
  background: rgba(93, 48, 142, 0.13);
  color: #5c318c;
}
.deck-card.diamond .card-price-row {
  color: #632b9e;
}
.deck-card.diamond .card-foot {
  border-top-color: rgba(92, 49, 140, 0.16);
}
.deck-card.diamond .card-cta {
  background: rgba(92, 49, 140, 0.14);
  color: #4f267a;
}

.card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.card-kicker {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.4px;
  line-height: 14px;
}
.card-glyph {
  font-size: 13px;
  line-height: 1;
  opacity: 0.78;
}

.card-mid {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.card-name {
  font-size: 17px;
  font-weight: 850;
  letter-spacing: -0.2px;
  line-height: 1.2;
}
.card-price-row {
  display: flex;
  align-items: baseline;
  gap: 1px;
  font-family: Georgia, 'Times New Roman', serif;
  font-weight: 850;
}
.card-yen {
  font-size: 13px;
}
.card-price {
  font-size: 26px;
  line-height: 1;
  letter-spacing: -0.6px;
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 7px;
  border-top: 1px solid rgba(0, 0, 0, 0.1);
}
.card-benefit {
  font-size: 11.5px;
  font-weight: 750;
}
.card-cta {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 16px;
}
</style>
