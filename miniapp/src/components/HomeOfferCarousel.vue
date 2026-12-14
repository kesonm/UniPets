<script setup lang="ts">
import { ref, watch } from 'vue'
import { money } from '../lib/cart'
import { go } from '../lib/client'
import { loadOffers, offerImage, openOffer, placements, type Offer, type Placement } from '../lib/promotions'

const props = defineProps<{ placement: Placement; active: boolean }>()
const items = ref<Offer[]>([])
const state = ref<'loading' | 'ready' | 'error'>('loading')
const failedImages = ref<Record<string, boolean>>({})
const pageSize = 20
let loadNextPage: (() => Promise<void>) | undefined

watch([() => props.active, () => props.placement], ([visible, placement], _, onCleanup) => {
  if (!visible) return
  let current = true
  let page = 1
  let more = true
  let loading = false
  onCleanup(() => { current = false; loadNextPage = undefined })
  loadNextPage = async () => {
    if (loading || !more) return
    loading = true
    state.value = 'loading'
    try {
      const result = await loadOffers(placement, undefined, page, pageSize)
      if (!current) return
      if (page === 1) {
        items.value = result.items
        failedImages.value = {}
      } else {
        const known = new Set(items.value.map(item => item.id))
        items.value.push(...result.items.filter(item => !known.has(item.id)))
      }
      more = result.hasMore
      page++
      state.value = 'ready'
    } catch {
      if (current) state.value = 'error'
    } finally {
      loading = false
    }
  }
  void loadNextPage()
}, { immediate: true })

function slideChanged(event: { detail: { current: number } }) {
  if (event.detail.current >= items.value.length - 2) void loadNextPage?.()
}

function retryLoad() {
  void loadNextPage?.()
}
</script>

<template>
  <view :class="['offer-card', placement]">
    <button class="offer-header" :aria-label="'查看全部' + placements[placement]" @tap="go('offers', { placement })">
      <text>{{ placements[placement] }}</text>
      <view class="header-arrow" aria-hidden="true" />
    </button>
    <swiper v-if="items.length" class="offer-swiper" :autoplay="active && items.length > 1"
      :circular="items.length > 1" :interval="4000" :duration="350" @change="slideChanged">
      <swiper-item v-for="(item, index) in items" :key="item.id">
        <button class="offer-slide" @tap="openOffer(item)">
          <view class="offer-media">
            <image v-if="item.hasCover && !failedImages[item.id]" class="offer-photo" :src="offerImage(item)"
              mode="aspectFill" lazy-load aria-hidden="true" @error="failedImages[item.id] = true" />
            <text v-else class="photo-missing">暂无图片</text>
            <text class="item-kind">{{ item.kind === 'product' ? '商品' : '服务' }}</text>
            <text v-if="items.length > 1" class="slide-number">{{ index + 1 }}/{{ items.length }}</text>
          </view>
          <view class="offer-info">
            <text class="item-title">{{ item.title }}</text>
            <text class="item-price">{{ item.priceCents === null ? '价格咨询' : money(item.priceCents) }}</text>
          </view>
        </button>
      </swiper-item>
    </swiper>
    <view v-if="!items.length || state === 'error'" :class="['offer-state', { inline: items.length }]" role="status">
      <button v-if="state === 'error'" class="offer-retry" @tap="retryLoad">加载失败，点此重试</button>
      <text v-else>{{ state === 'loading' ? '正在加载…' : '暂无活动商品或服务' }}</text>
    </view>
  </view>
</template>

<style scoped>
.offer-card { display: flex; flex-direction: column; min-width: 0; height: 100%; overflow: hidden; border: 1px solid #e8dfc6; border-radius: 14px; background: #fffaf0; }
.offer-card.hot { border-color: #d9e4d8; background: #f4f8f1; }
.offer-header { display: flex; align-items: center; justify-content: space-between; flex: none; width: 100%; min-height: 38px; margin: 0; padding: 6px 12px; border: 0; border-radius: 0; background: #ffe8ab; color: #463418; font-size: 17px; font-weight: 750; }
.hot .offer-header { background: #dcecd8; color: #284b3b; }
.header-arrow { width: 6px; height: 6px; margin-right: 2px; border: solid currentColor; border-width: 1.5px 1.5px 0 0; transform: rotate(45deg); }
.offer-swiper { width: 100%; height: clamp(150px, 41vw, 190px); }
.offer-slide { display: flex; flex-direction: column; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; border-radius: 0; background: #fffefa; color: #26352b; text-align: left; }
.offer-media { position: relative; display: flex; align-items: center; justify-content: center; flex: 1; min-height: 0; width: 100%; overflow: hidden; background: #f1eee5; }
.offer-photo { display: block; width: 100%; height: 100%; }
.photo-missing, .offer-state { color: #6d7065; font-size: 12px; font-weight: 400; }
.item-kind, .slide-number { position: absolute; top: 6px; padding: 2px 6px; border-radius: 6px; font-size: 10px; line-height: 15px; }
.item-kind { left: 6px; background: #fffefa; color: #344737; font-weight: 650; }
.slide-number { right: 6px; background: rgba(23, 32, 23, .7); color: #fff; }
.offer-info { box-sizing: border-box; display: flex; flex-direction: column; gap: 2px; width: 100%; flex: none; padding: 6px 10px 8px; }
.item-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 18px; font-weight: 650; }
.item-price { color: #99502d; font-size: 12px; line-height: 16px; font-weight: 650; }
.offer-state { display: flex; align-items: center; justify-content: center; flex: 1; min-height: 62px; text-align: center; }
.offer-state.inline { min-height: 30px; }
.offer-retry { padding: 6px; border: 0; background: transparent; font-size: 12px; color: #34563e; }
</style>
