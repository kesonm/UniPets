<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { money } from '../lib/cart'
import { go } from '../lib/client'
import { loadOffers, offerImage, openOffer, type Offer } from '../lib/promotions'

const props = defineProps<{ active: boolean }>()

const deals = ref<Offer[]>([])
const hots = ref<Offer[]>([])
const state = ref<'loading' | 'ready' | 'error'>('loading')
const failedImages = ref<Record<string, boolean>>({})

const tick = ref(0)
const animFlip = ref(false)
let timer: ReturnType<typeof setInterval> | null = null
let touchStartX = 0

function stopTimer() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function step(delta = 1) {
  const maxLen = Math.max(deals.value.length, hots.value.length)
  if (maxLen <= 1) return
  tick.value = (tick.value + delta + maxLen * 100) % (maxLen * 100)
  animFlip.value = false
  setTimeout(() => {
    animFlip.value = true
  }, 16)
}

function startTimer() {
  stopTimer()
  const maxLen = Math.max(deals.value.length, hots.value.length)
  if (!props.active || maxLen <= 1) return
  timer = setInterval(() => {
    step(1)
  }, 3500)
}

async function fetchAll() {
  if (!deals.value.length && !hots.value.length) state.value = 'loading'
  try {
    const [dealRes, hotRes] = await Promise.all([
      loadOffers('deal', undefined, 1, 20).catch(() => ({ items: [] as Offer[], hasMore: false })),
      loadOffers('hot', undefined, 1, 20).catch(() => ({ items: [] as Offer[], hasMore: false })),
    ])
    deals.value = dealRes.items
    hots.value = hotRes.items
    failedImages.value = {}
    state.value = 'ready'
    animFlip.value = true
    startTimer()
  } catch {
    state.value = 'error'
  }
}

watch(
  () => props.active,
  visible => {
    if (visible) {
      void fetchAll()
    } else {
      stopTimer()
    }
  },
  { immediate: true },
)

onBeforeUnmount(stopTimer)

// Spot 1 (左上微歪 -8deg): 今日特惠（若为空则从爆款补位）
const spotOne = computed<Offer | null>(() => {
  const pool = deals.value.length ? deals.value : hots.value
  if (!pool.length) return null
  return pool[tick.value % pool.length]
})

// Spot 2 (右下微歪 +7deg): 今日爆款（若为空或同源则错位取下一件，避免两张完全重复）
const spotTwo = computed<Offer | null>(() => {
  if (hots.value.length) {
    const candidate = hots.value[tick.value % hots.value.length]
    if (spotOne.value && candidate.id === spotOne.value.id && hots.value.length > 1) {
      return hots.value[(tick.value + 1) % hots.value.length]
    }
    return candidate
  }
  if (deals.value.length > 1) {
    return deals.value[(tick.value + 1) % deals.value.length]
  }
  return null
})

const totalGroups = computed(() => Math.min(5, Math.max(deals.value.length, hots.value.length)))
const activeDot = computed(() => (totalGroups.value ? tick.value % totalGroups.value : 0))

function shortPrice(priceCents: number | null) {
  if (priceCents === null) return '咨询'
  return money(priceCents).replace(/\.00$/, '')
}

function onTouchStart(e: { touches?: ArrayLike<{ clientX: number }> }) {
  touchStartX = e.touches?.[0]?.clientX ?? 0
  stopTimer()
}

function onTouchEnd(e: { changedTouches?: ArrayLike<{ clientX: number }> }) {
  const endX = e.changedTouches?.[0]?.clientX ?? touchStartX
  const dx = endX - touchStartX
  if (Math.abs(dx) > 24) {
    step(dx < 0 ? 1 : -1)
  }
  startTimer()
}
</script>

<template>
  <view class="showcase-card">
    <view class="bg-orb orb-warm" aria-hidden="true" />
    <view class="bg-orb orb-mint" aria-hidden="true" />

    <!-- 左侧：今日特惠 & 今日爆款 合一标题与快捷专场入口 -->
    <view class="showcase-copy">
      <text class="showcase-eyebrow">✦ DAILY PICKS</text>
      <view class="showcase-heading">
        <text class="title-deal">今日特惠</text>
        <text class="title-slash">/</text>
        <text class="title-hot">今日爆款</text>
      </view>
      <text class="showcase-sub">每日严选好价与人气必入</text>

      <view class="showcase-links">
        <button class="zone-pill deal" aria-label="查看全部今日特惠" @tap="go('offers', { placement: 'deal' })">
          <text>特惠 ›</text>
        </button>
        <button class="zone-pill hot" aria-label="查看全部今日爆款" @tap="go('offers', { placement: 'hot' })">
          <text>爆款 ›</text>
        </button>
      </view>

      <view v-if="totalGroups > 1" class="mini-dots" aria-hidden="true">
        <view v-for="n in totalGroups" :key="n" :class="['mini-dot', { active: n - 1 === activeDot }]" />
      </view>
    </view>

    <!-- 右侧：小区域双锚点「歪倒拍立得」商品轮播舞台 -->
    <view
      class="tilt-stage"
      @touchstart="onTouchStart"
      @touchend="onTouchEnd"
    >
      <template v-if="spotOne || spotTwo">
        <!-- 锚点 1：左上歪斜（特惠） -->
        <button
          v-if="spotOne"
          :class="['polaroid-card', 'spot-one', { pop: animFlip }]"
          @tap="openOffer(spotOne)"
        >
          <view class="pin-tape tape-warm" aria-hidden="true" />
          <view class="polaroid-thumb">
            <image
              v-if="!failedImages[spotOne.id]"
              class="polaroid-img"
              :src="offerImage(spotOne)"
              mode="aspectFill"
              lazy-load
              aria-hidden="true"
              @error="failedImages[spotOne.id] = true"
            />
            <view v-else class="polaroid-fallback">🐾</view>
            <text class="polaroid-tag deal">特惠</text>
          </view>
          <text class="polaroid-name">{{ spotOne.title }}</text>
          <text class="polaroid-price deal">{{ shortPrice(spotOne.priceCents) }}</text>
        </button>

        <!-- 锚点 2：右下歪斜（爆款） -->
        <button
          v-if="spotTwo"
          :class="['polaroid-card', 'spot-two', { pop: animFlip }]"
          @tap="openOffer(spotTwo)"
        >
          <view class="pin-tape tape-mint" aria-hidden="true" />
          <view class="polaroid-thumb">
            <image
              v-if="!failedImages[spotTwo.id]"
              class="polaroid-img"
              :src="offerImage(spotTwo)"
              mode="aspectFill"
              lazy-load
              aria-hidden="true"
              @error="failedImages[spotTwo.id] = true"
            />
            <view v-else class="polaroid-fallback">✨</view>
            <text class="polaroid-tag hot">爆款</text>
          </view>
          <text class="polaroid-name">{{ spotTwo.title }}</text>
          <text class="polaroid-price hot">{{ shortPrice(spotTwo.priceCents) }}</text>
        </button>
      </template>

      <view v-else class="stage-empty" role="status">
        <button v-if="state === 'error'" class="stage-retry" @tap="fetchAll">点此重试</button>
        <text v-else>{{ state === 'loading' ? '加载中…' : '敬请期待' }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.showcase-card {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 158px;
  padding: 14px 12px 14px 16px;
  overflow: hidden;
  border: 1px solid #ebe2cd;
  border-radius: 22px;
  background: linear-gradient(122deg, #fff6e3 0%, #fffdf8 48%, #ebf5ed 100%);
  box-shadow: 0 12px 26px -18px rgba(72, 62, 36, 0.22);
  box-sizing: border-box;
}

.bg-orb {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
}
.orb-warm {
  top: -36px;
  left: -24px;
  width: 120px;
  height: 120px;
  background: radial-gradient(circle, rgba(246, 193, 108, 0.24) 0%, rgba(246, 193, 108, 0) 72%);
}
.orb-mint {
  right: -24px;
  bottom: -36px;
  width: 136px;
  height: 136px;
  background: radial-gradient(circle, rgba(132, 194, 152, 0.24) 0%, rgba(132, 194, 152, 0) 72%);
}

/* 左侧文字与专场胶囊 */
.showcase-copy {
  position: relative;
  z-index: 2;
  display: flex;
  flex: none;
  width: 41%;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}
.showcase-eyebrow {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(217, 132, 43, 0.13);
  color: #a85c17;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.5px;
}
.showcase-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 3px;
  line-height: 1.25;
}
.title-deal {
  color: #3a2713;
  font-size: 16.5px;
  font-weight: 850;
  letter-spacing: -0.4px;
}
.title-slash {
  color: #bba98a;
  font-size: 13px;
  font-weight: 700;
}
.title-hot {
  color: #1f4634;
  font-size: 16.5px;
  font-weight: 850;
  letter-spacing: -0.4px;
}
.showcase-sub {
  color: #777b6f;
  font-size: 11px;
  line-height: 1.35;
}

.showcase-links {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}
.zone-pill {
  margin: 0;
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 750;
  line-height: 16px;
}
.zone-pill::after {
  border: 0;
}
.zone-pill.deal {
  background: #fbe6c2;
  color: #964f14;
}
.zone-pill.hot {
  background: #dceee2;
  color: #1f553b;
}

.mini-dots {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
}
.mini-dot {
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: #d5cfc0;
  transition: width 0.24s ease, background-color 0.24s ease;
}
.mini-dot.active {
  width: 12px;
  background: #355843;
}

/* 右侧双点位歪倒轮播小舞台 */
.tilt-stage {
  position: relative;
  z-index: 2;
  flex: 1;
  min-width: 0;
  height: 134px;
}

.polaroid-card {
  position: absolute;
  display: flex;
  flex-direction: column;
  width: 90px;
  margin: 0;
  padding: 5px 5px 7px;
  border: 1px solid rgba(232, 224, 208, 0.95);
  border-radius: 12px;
  background: #ffffff;
  text-align: left;
  box-sizing: border-box;
}
.polaroid-card::after {
  border: 0;
}

/* 点位 1：左上歪倒 -8deg */
.spot-one {
  top: 2px;
  left: 4px;
  z-index: 3;
  transform: rotate(-8deg);
  box-shadow: 0 10px 20px -10px rgba(96, 62, 20, 0.32);
}
.spot-one.pop {
  animation: tiltPopOne 0.46s cubic-bezier(0.22, 1, 0.36, 1);
}

/* 点位 2：右下错落歪倒 +7deg */
.spot-two {
  right: 2px;
  bottom: 0;
  z-index: 4;
  transform: rotate(7deg);
  box-shadow: 0 12px 22px -10px rgba(30, 68, 48, 0.32);
}
.spot-two.pop {
  animation: tiltPopTwo 0.52s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes tiltPopOne {
  0% {
    opacity: 0.35;
    transform: translateY(6px) rotate(-14deg) scale(0.9);
  }
  100% {
    opacity: 1;
    transform: translateY(0) rotate(-8deg) scale(1);
  }
}

@keyframes tiltPopTwo {
  0% {
    opacity: 0.35;
    transform: translateY(8px) rotate(13deg) scale(0.9);
  }
  100% {
    opacity: 1;
    transform: translateY(0) rotate(7deg) scale(1);
  }
}

/* 顶部半透明和纸胶带装饰 */
.pin-tape {
  position: absolute;
  top: -4px;
  left: 50%;
  width: 24px;
  height: 7px;
  border-radius: 2px;
  transform: translateX(-50%) rotate(2deg);
}
.tape-warm {
  background: rgba(242, 180, 96, 0.62);
}
.tape-mint {
  background: rgba(116, 186, 145, 0.62);
}

.polaroid-thumb {
  position: relative;
  width: 100%;
  height: 58px;
  overflow: hidden;
  border-radius: 8px;
  background: #f3efe6;
}
.polaroid-img {
  display: block;
  width: 100%;
  height: 100%;
}
.polaroid-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: 20px;
}
.polaroid-tag {
  position: absolute;
  top: 4px;
  left: 4px;
  padding: 1px 5px;
  border-radius: 999px;
  color: #fff;
  font-size: 8.5px;
  font-weight: 800;
  line-height: 12px;
}
.polaroid-tag.deal {
  background: rgba(224, 108, 36, 0.92);
}
.polaroid-tag.hot {
  background: rgba(34, 114, 78, 0.92);
}

.polaroid-name {
  display: block;
  margin-top: 5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #242f27;
  font-size: 10.5px;
  font-weight: 750;
  line-height: 14px;
}
.polaroid-price {
  display: block;
  margin-top: 1px;
  font-size: 12px;
  font-weight: 850;
  line-height: 14px;
}
.polaroid-price.deal {
  color: #c94b22;
}
.polaroid-price.hot {
  color: #1f6443;
}

.stage-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: #82867b;
  font-size: 12px;
}
.stage-retry {
  padding: 5px 10px;
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.8);
  color: #2d543e;
  font-size: 11px;
}

@media (max-width: 355px) {
  .showcase-copy {
    width: 39%;
  }
  .polaroid-card {
    width: 82px;
  }
}
</style>
