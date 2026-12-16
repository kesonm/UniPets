<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { money } from '../lib/cart'
import { go } from '../lib/client'
import { loadOffers, offerImage, openOffer, type Offer } from '../lib/promotions'

import type { HomeLayout } from '../../../shared/home-layout.mjs'
const props = defineProps<{ active: boolean; lanes:HomeLayout['lanes'] }>()

const deals = ref<Offer[]>([])
const hots = ref<Offer[]>([])
const state = ref<'loading' | 'ready' | 'error'>('loading')
const failedImages = ref<Record<string, boolean>>({})

const dealCurrent = ref(0)
const hotCurrent = ref(0)

// 微信 swiper 在 circular + previous/next-margin 下至少需要 3 个滑块才不会出现单侧留白
function toSlides(list: Offer[]) {
  if (list.length === 2) {
    return [
      { key: list[0].id + '-0', item: list[0] },
      { key: list[1].id + '-1', item: list[1] },
      { key: list[0].id + '-2', item: list[0] },
      { key: list[1].id + '-3', item: list[1] },
    ]
  }
  return list.map((item, idx) => ({ key: item.id + '-' + idx, item }))
}

const dealSlides = computed(() => toSlides(deals.value))
const hotSlides = computed(() => toSlides(hots.value))

async function fetchAll() {
  if (!deals.value.length && !hots.value.length) state.value = 'loading'
  try {
    const [dealRes, hotRes] = await Promise.all([
      loadOffers('deal', undefined, 1, 50).catch(() => ({ items: [] as Offer[], hasMore: false })),
      loadOffers('hot', undefined, 1, 50).catch(() => ({ items: [] as Offer[], hasMore: false })),
    ])
    deals.value = dealRes.items
    hots.value = hotRes.items
    dealCurrent.value = dealSlides.value.length ? dealCurrent.value % dealSlides.value.length : 0
    hotCurrent.value = hotSlides.value.length ? hotCurrent.value % hotSlides.value.length : 0
    failedImages.value = {}
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}

watch(
  () => props.active,
  visible => {
    if (visible) void fetchAll()
  },
  { immediate: true },
)

function shortPrice(priceCents: number | null) {
  if (priceCents === null) return '咨询'
  return money(priceCents).replace(/\.00$/, '')
}

function onDealChange(e: { detail: { current: number } }) {
  dealCurrent.value = e.detail.current
}

function onHotChange(e: { detail: { current: number } }) {
  hotCurrent.value = e.detail.current
}

function onDealCardTap(idx: number, item: Offer) {
  if (idx !== dealCurrent.value) {
    dealCurrent.value = idx
    return
  }
  openOffer(item)
}

function onHotCardTap(idx: number, item: Offer) {
  if (idx !== hotCurrent.value) {
    hotCurrent.value = idx
    return
  }
  openOffer(item)
}
</script>

<template>
  <view class="showcase-card">
    <view class="bg-orb orb-warm" aria-hidden="true" />
    <view class="bg-orb orb-mint" aria-hidden="true" />

    <!-- 左列：特惠（原生 vertical swiper 斜向竖排轮播，跟手 60fps） -->
    <view v-if="lanes.deal.enabled" class="offer-lane lane-deal">
      <button class="lane-corner deal" aria-label="查看全部特惠" @tap.stop="go('offers', { placement: 'deal' })">
        <text>特惠</text>
      </button>

      <view v-if="dealSlides.length" class="reel-viewport">
        <view class="slant-wrap">
          <swiper
            class="reel-swiper"
            vertical
            :circular="dealSlides.length > 1"
            :autoplay="active && lanes.deal.autoplay && dealSlides.length > 1"
            :interval="lanes.deal.interval"
            :duration="420"
            easing-function="easeInOutCubic"
            :current="dealCurrent"
            previous-margin="48px"
            next-margin="48px"
            @change="onDealChange"
          >
            <swiper-item v-for="(slide, idx) in dealSlides" :key="slide.key" class="reel-slide">
              <button
                :class="['square-card', 'deal', idx === dealCurrent ? 'is-curr' : 'is-side']"
                @tap.stop="onDealCardTap(idx, slide.item)"
              >
                <view class="square-thumb-wrap">
                  <image
                    v-if="!failedImages[slide.item.id]"
                    class="square-thumb"
                    :src="offerImage(slide.item)"
                    mode="aspectFill"
                    lazy-load
                    aria-hidden="true"
                    @error="failedImages[slide.item.id] = true"
                  />
                  <view v-else class="square-fallback">🐾</view>
                </view>
                <view class="square-copy">
                  <text class="square-title">{{ slide.item.title }}</text>
                  <text class="square-price deal">{{ shortPrice(slide.item.priceCents) }}</text>
                </view>
              </button>
            </swiper-item>
          </swiper>
        </view>
        <view class="edge-fade top deal" aria-hidden="true" />
        <view class="edge-fade bottom deal" aria-hidden="true" />
      </view>
      <view v-else class="lane-empty" role="status">
        <button v-if="state === 'error'" class="stage-retry" @tap="fetchAll">重试</button>
        <text v-else>{{ state === 'loading' ? '加载中…' : '暂无特惠' }}</text>
      </view>
    </view>

    <view v-if="lanes.deal.enabled && lanes.hot.enabled" class="lane-divider" aria-hidden="true" />

    <!-- 右列：爆款（原生 vertical swiper 斜向竖排轮播，跟手 60fps） -->
    <view v-if="lanes.hot.enabled" class="offer-lane lane-hot">
      <button class="lane-corner hot" aria-label="查看全部爆款" @tap.stop="go('offers', { placement: 'hot' })">
        <text>爆款</text>
      </button>

      <view v-if="hotSlides.length" class="reel-viewport">
        <view class="slant-wrap">
          <swiper
            class="reel-swiper"
            vertical
            :circular="hotSlides.length > 1"
            :autoplay="active && lanes.hot.autoplay && hotSlides.length > 1"
            :interval="lanes.hot.interval"
            :duration="420"
            easing-function="easeInOutCubic"
            :current="hotCurrent"
            previous-margin="48px"
            next-margin="48px"
            @change="onHotChange"
          >
            <swiper-item v-for="(slide, idx) in hotSlides" :key="slide.key" class="reel-slide">
              <button
                :class="['square-card', 'hot', idx === hotCurrent ? 'is-curr' : 'is-side']"
                @tap.stop="onHotCardTap(idx, slide.item)"
              >
                <view class="square-thumb-wrap">
                  <image
                    v-if="!failedImages[slide.item.id]"
                    class="square-thumb"
                    :src="offerImage(slide.item)"
                    mode="aspectFill"
                    lazy-load
                    aria-hidden="true"
                    @error="failedImages[slide.item.id] = true"
                  />
                  <view v-else class="square-fallback">✨</view>
                </view>
                <view class="square-copy">
                  <text class="square-title">{{ slide.item.title }}</text>
                  <text class="square-price hot">{{ shortPrice(slide.item.priceCents) }}</text>
                </view>
              </button>
            </swiper-item>
          </swiper>
        </view>
        <view class="edge-fade top hot" aria-hidden="true" />
        <view class="edge-fade bottom hot" aria-hidden="true" />
      </view>
      <view v-else class="lane-empty" role="status">
        <button v-if="state === 'error'" class="stage-retry" @tap="fetchAll">重试</button>
        <text v-else>{{ state === 'loading' ? '加载中…' : '暂无爆款' }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.showcase-card {
  position: relative;
  display: flex;
  align-items: stretch;
  height: 176px;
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

.offer-lane {
  position: relative;
  z-index: 2;
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
}

.lane-divider {
  position: relative;
  z-index: 4;
  width: 1px;
  margin: 16px 0;
  background: linear-gradient(180deg, rgba(224, 214, 192, 0) 0%, rgba(214, 204, 180, 0.72) 50%, rgba(224, 214, 192, 0) 100%);
}

.lane-corner {
  position: absolute;
  top: 9px;
  left: 9px;
  z-index: 8;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 21px;
  margin: 0;
  padding: 0 9px;
  border: 0;
  border-radius: 999px;
  color: #ffffff;
  font-size: 10px;
  font-weight: 850;
  letter-spacing: 0.4px;
  line-height: 21px;
  box-shadow: 0 4px 10px -4px rgba(0, 0, 0, 0.28);
}
.lane-corner::after { border: 0; }
.lane-corner.deal {
  background: linear-gradient(135deg, #e77c2e 0%, #c84e22 100%);
}
.lane-corner.hot {
  background: linear-gradient(135deg, #2b8558 0%, #1d5d3e 100%);
}

.reel-viewport {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.slant-wrap {
  width: 128px;
  height: 204px;
  transform: rotate(-6deg);
}

.reel-swiper {
  width: 100%;
  height: 100%;
}

.reel-slide {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

/* 方形卡片 */
.square-card {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 108px;
  height: 100px;
  margin: 0;
  padding: 5px 5px 6px;
  border: 1px solid rgba(232, 224, 206, 0.96);
  border-radius: 13px;
  background: #ffffff;
  text-align: left;
  box-sizing: border-box;
  transition: transform 0.28s ease, opacity 0.28s ease, filter 0.28s ease;
}
.square-card::after { border: 0; }
.square-card.deal {
  border-color: rgba(236, 206, 166, 0.92);
}
.square-card.hot {
  border-color: rgba(192, 220, 202, 0.94);
}

.square-card.is-curr {
  opacity: 1;
  filter: blur(0);
  transform: scale(1);
  box-shadow: 0 10px 22px -10px rgba(48, 42, 24, 0.32);
}

.square-card.is-side {
  opacity: 0.56;
  filter: blur(1.5px);
  transform: scale(0.9);
  box-shadow: 0 4px 10px -6px rgba(48, 42, 24, 0.16);
}

.square-thumb-wrap {
  width: 100%;
  height: 55px;
  overflow: hidden;
  border-radius: 9px;
  background: #f3efe6;
}
.square-thumb {
  display: block;
  width: 100%;
  height: 100%;
}
.square-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: 20px;
}

.square-copy {
  display: flex;
  flex-direction: column;
  margin-top: 4px;
  gap: 1px;
}
.square-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #242f27;
  font-size: 10.5px;
  font-weight: 750;
  line-height: 14px;
}
.square-price {
  font-size: 12px;
  font-weight: 850;
  line-height: 14px;
  font-variant-numeric: tabular-nums;
}
.square-price.deal {
  color: #c94b22;
}
.square-price.hot {
  color: #1f6443;
}

.edge-fade {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 6;
  height: 36px;
  pointer-events: none;
}
.edge-fade.top { top: 0; }
.edge-fade.bottom { bottom: 0; }
.edge-fade.top.deal {
  background: linear-gradient(180deg, rgba(255, 248, 232, 0.92) 0%, rgba(255, 248, 232, 0.42) 55%, rgba(255, 248, 232, 0) 100%);
}
.edge-fade.bottom.deal {
  background: linear-gradient(0deg, rgba(255, 251, 242, 0.92) 0%, rgba(255, 251, 242, 0.42) 55%, rgba(255, 251, 242, 0) 100%);
}
.edge-fade.top.hot {
  background: linear-gradient(180deg, rgba(242, 249, 243, 0.92) 0%, rgba(242, 249, 243, 0.42) 55%, rgba(242, 249, 243, 0) 100%);
}
.edge-fade.bottom.hot {
  background: linear-gradient(0deg, rgba(238, 247, 240, 0.92) 0%, rgba(238, 247, 240, 0.42) 55%, rgba(238, 247, 240, 0) 100%);
}

.lane-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: #82867b;
  font-size: 11.5px;
}
.stage-retry {
  padding: 4px 10px;
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  color: #2d543e;
  font-size: 11px;
}
.stage-retry::after { border: 0; }
</style>
