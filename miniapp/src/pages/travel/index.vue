<script setup lang="ts">
import { computed, ref } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import type { Listing } from '../../../../src/h5/business'
import { matchingTransportRoutes } from '../../../../src/h5/transport-routes'
import { go, productCover, servicePostImage } from '../../lib/client'
import { institutionImage } from '../../lib/institutions'
import { pageLoad } from '../../lib/page'
import { useMenuLayout } from '../../lib/tab-page'
import { travelListings, type TravelCategory } from '../../lib/travel'

const layout = useMenuLayout()
const pageVisible = ref(true)
const searchOpen = ref(false)
const input = ref('')
const query = ref('')
const fromInput = ref('')
const toInput = ref('')
const fromFilter = ref('')
const toFilter = ref('')
const routeIndex = ref(0)
const grouped = ref<Record<TravelCategory, Listing[]>>({
  places: [],
  packages: [],
})
let request = 0

onShow(() => { pageVisible.value = true })
onHide(() => { pageVisible.value = false })

const routes = computed(() => matchingTransportRoutes(grouped.value.places, fromFilter.value, toFilter.value))

const outings = computed(() => grouped.value.packages)
const hasRouteFilter = computed(() => Boolean(fromFilter.value.trim() || toFilter.value.trim()))

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const term = query.value
  const [places, packages] = await Promise.all([
    travelListings('places', term),
    travelListings('packages', term),
  ])
  if (current === request) {
    grouped.value = { places, packages }
    routeIndex.value = 0
  }
})

function back() {
  uni.navigateBack({ fail: () => go('home') })
}

function openSearch() {
  searchOpen.value = true
}

function closeSearch() {
  searchOpen.value = false
  if (input.value || query.value) {
    input.value = ''
    query.value = ''
    void refresh()
  }
}

function submitSearch() {
  query.value = input.value.trim()
  void refresh()
}

function applyRouteSearch() {
  fromFilter.value = fromInput.value.trim()
  toFilter.value = toInput.value.trim()
  routeIndex.value = 0
}

function swapCities() {
  const prevFrom = fromInput.value
  fromInput.value = toInput.value
  toInput.value = prevFrom
  if (hasRouteFilter.value || fromInput.value || toInput.value) applyRouteSearch()
}

function clearRouteFilter() {
  fromInput.value = ''
  toInput.value = ''
  fromFilter.value = ''
  toFilter.value = ''
  routeIndex.value = 0
}

function onRouteChange(event: { detail: { current: number } }) {
  routeIndex.value = event.detail.current
}

function openMore(category: TravelCategory) {
  const args: Record<string, string> = { category }
  if (query.value) args.q = query.value
  if (category === 'places') {
    if (fromFilter.value) args.from = fromFilter.value
    if (toFilter.value) args.to = toFilter.value
  }
  go('travel-list', args)
}

function openItem(item: Listing) {
  go('directory', { module: 'travel', id: item.id })
}

function coverUrl(item: Listing) {
  if (item.institutionImageCount) return institutionImage(item.id, 1)
  if (item.hasServiceCover) return servicePostImage(item.id)
  if (item.hasCover) return productCover(item.id)
  return ''
}

function departTag(iso?: string | null) {
  if (!iso) return '周末出发'
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日出发`
}

function priceText(cents: number | null) {
  if (cents === null) return '免费'
  const yuan = cents / 100
  return `¥${Number.isInteger(yuan) ? yuan : yuan.toFixed(2)}`
}
</script>

<template>
  <view class="travel-page" :style="layout">
    <!-- 阳光森系沉浸式顶图 -->
    <view class="travel-hero">
      <image class="travel-hero-bg" src="/static/travel-hero.jpg" mode="aspectFill" />
      <view class="travel-hero-veil" />

      <view class="travel-nav">
        <button class="travel-nav-back" aria-label="返回" @tap="back">
          <view class="travel-chevron" />
        </button>

        <view v-if="searchOpen" class="travel-search-bar">
          <input
            v-model="input"
            class="travel-search-input"
            confirm-type="search"
            focus
            placeholder="搜索托运城市、专线或出游活动"
            placeholder-style="color: rgba(34, 62, 52, 0.5);"
            @confirm="submitSearch"
          />
          <button class="travel-search-cancel" @tap="closeSearch">取消</button>
        </view>
        <view v-else class="travel-nav-actions">
          <button class="travel-search-trigger" aria-label="搜索" @tap="openSearch">
            <view class="travel-loupe" />
            <text class="travel-search-label">{{ query || '搜索' }}</text>
          </button>
        </view>
      </view>

      <view class="travel-hero-copy">
        <text class="travel-eyebrow">✦  晴空微风 · 携宠出发</text>
        <text class="travel-title">带宠去吹风</text>
        <text class="travel-tagline">城际宠物托运专线 · 周末露营组队</text>
      </view>
    </view>

    <!-- 加载 / 错误态 -->
    <view v-if="loading" class="travel-state">
      <text class="travel-state-text">正在加载出行专线…</text>
    </view>
    <view v-else-if="error" class="travel-state">
      <text class="travel-state-error">{{ error }}</text>
      <button class="travel-retry" @tap="refresh">重新加载</button>
    </view>

    <!-- 两大户外展厅分区：宠物专线 + 出游组队 -->
    <view v-else class="travel-sections">
      <!-- 1. 宠物专线：起点终点查询 + 3D 悬浮立体轮播 -->
      <view class="travel-section">
        <view class="sec-head">
          <view class="sec-head-left">
            <view class="sec-title-row">
              <view class="sec-dot pine" />
              <text class="sec-title">宠物专线</text>
            </view>
            <text class="sec-sub">按出发城市和到达城市查询宠物托运线路</text>
          </view>
          <button class="sec-more" @tap="openMore('places')">
            <text>全部专线</text>
            <text class="sec-more-arrow">›</text>
          </button>
        </view>

        <!-- 起点 → 终点 专线查询条 -->
        <view class="route-finder">
          <view class="route-inputs">
            <view class="route-field">
              <text class="route-field-label">出发城市</text>
              <input
                id="route-origin" aria-label="出发城市" v-model="fromInput"
                :always-embed="true"
                class="route-input"
                maxlength="32"
                confirm-type="search"
                placeholder="如：南昌"
                placeholder-style="color: #9baaa2;"
                @confirm="applyRouteSearch"
              />
            </view>

            <button class="route-swap" aria-label="交换起点和终点" @tap="swapCities">
              <text class="route-swap-icon">⇄</text>
            </button>

            <view class="route-field">
              <text class="route-field-label">到达城市</text>
              <input
                id="route-destination" aria-label="到达城市" v-model="toInput"
                :always-embed="true"
                class="route-input"
                maxlength="32"
                confirm-type="search"
                placeholder="如：上海"
                placeholder-style="color: #9baaa2;"
                @confirm="applyRouteSearch"
              />
            </view>

            <button class="route-query-btn" @tap="applyRouteSearch">查专线</button>
          </view>

          <view v-if="hasRouteFilter" class="route-filter-hint">
            <text class="route-filter-text">
              筛选：{{ fromFilter || '任意出发地' }} → {{ toFilter || '任意目的地' }}（{{ routes.length }} 条专线）
            </text>
            <button class="route-reset-btn" @tap="clearRouteFilter">重置</button>
          </view>
        </view>

        <view v-if="routes.length" class="place-stage">
          <swiper
            class="place-swiper"
            :current="Math.min(routeIndex, Math.max(0, routes.length - 1))"
            :autoplay="pageVisible && routes.length > 1"
            :interval="5000"
            :duration="520"
            :circular="routes.length > 1"
            previous-margin="26px"
            next-margin="26px"
            @change="onRouteChange"
          >
            <swiper-item v-for="(entry, idx) in routes" :key="entry.item.id" class="place-slide">
              <button
                class="place-card"
                :class="{ 'is-active': routeIndex === idx, 'is-side': routeIndex !== idx }"
                @tap="openItem(entry.item)"
              >
                <image v-if="coverUrl(entry.item)" class="place-bg" :src="coverUrl(entry.item)" mode="aspectFill" lazy-load />
                <view v-else class="place-bg place-empty">✦</view>
                <view class="place-veil" />
                <view class="place-overlay">
                  <view class="place-top">
                    <text class="place-pill">{{ entry.route.mode }}</text>
                    <text v-if="entry.item.priceCents !== null" class="route-price-pill">{{ priceText(entry.item.priceCents) }} 起</text>
                  </view>
                  <view class="place-bottom">
                    <view class="route-cities">
                      <text class="route-city">{{ entry.route.from }}</text>
                      <view class="route-line">
                        <view class="route-line-dot" />
                        <view class="route-line-bar" />
                        <text class="route-line-arrow">▸</text>
                      </view>
                      <text class="route-city">{{ entry.route.to }}</text>
                    </view>
                    <text class="place-title">{{ entry.item.title }}</text>
                    <text class="place-loc">{{ entry.item.provider }}</text>
                  </view>
                </view>
              </button>
            </swiper-item>
          </swiper>
        </view>
        <view v-else class="sec-empty">
          <text class="travel-state-text">
            {{ hasRouteFilter ? `暂未找到「${fromFilter || '不限'} → ${toFilter || '不限'}」专线` : (query ? '没有符合关键词的专线' : '暂无宠物托运专线') }}
          </text>
          <button v-if="hasRouteFilter" class="sec-empty-btn" @tap="clearRouteFilter">重置城市</button>
          <button v-else-if="query" class="sec-empty-btn" @tap="closeSearch">清除关键词</button>
        </view>
      </view>

      <!-- 2. 出游组队：户外露营登机牌横滑卡 -->
      <view v-if="outings.length || !query" class="travel-section">
        <view class="sec-head">
          <view class="sec-head-left">
            <view class="sec-title-row">
              <view class="sec-dot amber" />
              <text class="sec-title">出游组队</text>
            </view>
            <text class="sec-sub">周末轻露营 · 山野徒步 · 宠友主题派对</text>
          </view>
          <button class="sec-more" @tap="openMore('packages')">
            <text>更多</text>
            <text class="sec-more-arrow">›</text>
          </button>
        </view>

        <scroll-view v-if="outings.length" scroll-x class="ticket-scroll" :show-scrollbar="false">
          <view class="ticket-track">
            <button v-for="item in outings" :key="item.id" class="ticket-card" @tap="openItem(item)">
              <view class="ticket-media">
                <image v-if="coverUrl(item)" class="ticket-img" :src="coverUrl(item)" mode="aspectFill" lazy-load />
                <view v-else class="ticket-img ticket-empty">✦</view>
                <text class="ticket-date">{{ departTag(item.startsAt) }}</text>
                <text v-if="item.stock !== null" class="ticket-seats">余 {{ item.stock }} 位</text>
              </view>
              <view class="ticket-tear">
                <view class="ticket-notch left" />
                <view class="ticket-dash" />
                <view class="ticket-notch right" />
              </view>
              <view class="ticket-stub">
                <text class="ticket-title">{{ item.title }}</text>
                <text class="ticket-venue">{{ item.venue || item.provider }}</text>
                <view class="ticket-foot">
                  <text class="ticket-price">{{ priceText(item.priceCents) }}<text v-if="item.priceCents !== null" class="ticket-unit"> /组</text></text>
                  <text class="ticket-cta">报名同行</text>
                </view>
              </view>
            </button>
          </view>
        </scroll-view>
        <view v-else class="sec-empty"><text class="travel-state-text">暂无出游活动</text></view>
      </view>
    </view>

  </view>
</template>

<style scoped>
.travel-page {
  min-height: 100vh;
  padding-bottom: calc(40px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, #f3f7f2 0%, #f6f7f2 45%, #f5f4ef 100%);
  color: #1f2e27;
}

.travel-hero {
  position: relative;
  overflow: hidden;
  min-height: calc(var(--tab-start, 44px) + 230px);
  display: flex;
  flex-direction: column;
}
.travel-hero-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.travel-hero-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(18, 66, 118, 0.34) 0%,
    rgba(18, 66, 118, 0.08) 42%,
    rgba(243, 247, 242, 0.06) 76%,
    #f3f7f2 100%
  );
}

.travel-nav {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 0 14px;
}
.travel-nav-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.45);
  border-radius: 50%;
  background: rgba(18, 56, 94, 0.28);
}
.travel-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #fff;
  border-left: 1.8px solid #fff;
  transform: rotate(45deg);
}
.travel-nav-actions {
  display: flex;
  flex: 1;
  justify-content: flex-end;
}
.travel-search-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 150px;
  height: 32px;
  margin: 0;
  padding: 0 12px;
  border: 1px solid rgba(255, 255, 255, 0.5);
  border-radius: 999px;
  background: rgba(18, 56, 94, 0.26);
  color: #fff;
  font-size: 12px;
}
.travel-loupe {
  position: relative;
  flex: none;
  width: 10px;
  height: 10px;
  border: 1.5px solid #fff;
  border-radius: 50%;
}
.travel-loupe::after {
  content: '';
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 4px;
  height: 1.5px;
  background: #fff;
  transform: rotate(45deg);
}
.travel-search-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.travel-search-bar {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 10px 0 13px;
  border: 1px solid rgba(255, 255, 255, 0.78);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
}
.travel-search-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #1c352c;
  font-size: 12px;
}
.travel-search-cancel {
  flex: none;
  min-height: 24px;
  margin: 0;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #216b50;
  font-size: 12px;
  font-weight: 650;
}

.travel-hero-copy {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 18px 20px 0;
}
.travel-eyebrow {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.24);
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 1.2px;
  text-shadow: 0 1px 4px rgba(13, 46, 84, 0.35);
}
.travel-title {
  margin-top: 7px;
  color: #fff;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: 2px;
  text-shadow: 0 4px 16px rgba(15, 52, 92, 0.42);
}
.travel-tagline {
  margin-top: 4px;
  color: rgba(255, 255, 255, 0.92);
  font-size: 12px;
  font-weight: 500;
  text-shadow: 0 2px 8px rgba(15, 52, 92, 0.4);
}

.travel-sections {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding-top: 6px;
}
.travel-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sec-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  padding: 0 18px;
}
.sec-head-left {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.sec-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
}
.sec-dot {
  width: 4px;
  height: 15px;
  border-radius: 999px;
}
.sec-dot.pine { background: linear-gradient(180deg, #2d8a64 0%, #1d6448 100%); }
.sec-dot.amber { background: linear-gradient(180deg, #e59e30 0%, #c87a14 100%); }
.sec-title {
  color: #1b2f26;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.4px;
}
.sec-sub {
  padding-left: 11px;
  color: #6b7d74;
  font-size: 11px;
}
.sec-more {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 3px;
  min-height: 28px;
  margin: 0;
  padding: 3px 11px;
  border: 1px solid #d4e3da;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  color: #21684b;
  font-size: 12px;
  font-weight: 650;
}
.sec-more-arrow {
  font-size: 14px;
  line-height: 1;
}

/* 起点 → 终点 专线查询条 */
.route-finder {
  margin: 2px 16px 0;
  padding: 10px 11px;
  border: 1px solid #dce9e1;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 8px 22px -12px rgba(24, 62, 46, 0.16);
}
.route-inputs {
  display: flex;
  align-items: center;
  gap: 7px;
}
.route-field {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
  padding: 5px 9px;
  border-radius: 11px;
  background: #f4f8f5;
}
.route-field-label {
  color: #6d8177;
  font-size: 10px;
  font-weight: 600;
}
.route-input {
  height: 24px;
  min-height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #193026;
  font-size: 14px;
  font-weight: 700;
}
.route-swap {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  margin: 0;
  padding: 0;
  border: 1px solid #d4e4da;
  border-radius: 50%;
  background: #eef6f1;
  color: #207050;
}
.route-swap-icon {
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
}
.route-query-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 44px;
  margin: 0;
  padding: 0 13px;
  border: 0;
  border-radius: 12px;
  background: linear-gradient(135deg, #27805d 0%, #1d6549 100%);
  color: #fff;
  font-size: 12px;
  font-weight: 750;
}
.route-filter-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid #edf3ef;
}
.route-filter-text {
  overflow: hidden;
  color: #3a5c4d;
  font-size: 11px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.route-reset-btn {
  flex: none;
  min-height: 22px;
  margin: 0;
  padding: 1px 8px;
  border: 0;
  border-radius: 999px;
  background: #e6f1eb;
  color: #1f684b;
  font-size: 11px;
  font-weight: 700;
}

/* 1. 宠物专线：3D 悬浮立体画廊 */
.place-stage {
  position: relative;
}
.place-swiper {
  width: 100%;
  height: 244px;
}
.place-slide {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 12px 6px 22px;
  overflow: visible;
}
.place-card {
  position: relative;
  overflow: hidden;
  width: 100%;
  height: 206px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 20px;
  background: #dce8e0;
  text-align: left;
  transform-origin: center center;
  transition:
    transform 0.42s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.42s ease,
    box-shadow 0.42s ease;
}
.place-card.is-active {
  z-index: 2;
  opacity: 1;
  transform: translateY(-5px) scale(1);
  box-shadow:
    0 18px 32px -10px rgba(24, 62, 46, 0.34),
    0 6px 14px -4px rgba(24, 62, 46, 0.16);
}
.place-card.is-side {
  z-index: 1;
  opacity: 0.54;
  transform: translateY(6px) scale(0.88);
  box-shadow: 0 6px 14px rgba(24, 62, 46, 0.1);
}
.place-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.place-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #5b7c6e;
  font-size: 28px;
}
.place-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(16, 40, 31, 0.14) 0%,
    rgba(16, 40, 31, 0.08) 36%,
    rgba(15, 36, 28, 0.76) 72%,
    rgba(11, 27, 21, 0.94) 100%
  );
  pointer-events: none;
}
.place-overlay {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 12px 15px 14px;
}
.place-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.place-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(20, 82, 58, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.34);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
}
.route-price-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
  color: #1c6549;
  font-size: 12px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.place-bottom {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.route-cities {
  display: flex;
  align-items: center;
  gap: 10px;
}
.route-city {
  color: #fff;
  font-size: 21px;
  font-weight: 800;
  letter-spacing: 1px;
  text-shadow: 0 2px 10px rgba(8, 22, 16, 0.55);
}
.route-line {
  display: flex;
  align-items: center;
  width: 56px;
}
.route-line-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #a9f0d0;
}
.route-line-bar {
  flex: 1;
  height: 1.5px;
  background: linear-gradient(90deg, #a9f0d0, #fff);
}
.route-line-arrow {
  margin-left: -2px;
  color: #fff;
  font-size: 11px;
  line-height: 1;
}
.place-title {
  overflow: hidden;
  color: rgba(246, 252, 248, 0.94);
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.place-loc {
  overflow: hidden;
  color: rgba(214, 236, 224, 0.8);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 2. 出游组队：户外露营登机牌横滑卡 */
.ticket-scroll {
  width: 100%;
}
.ticket-track {
  display: flex;
  gap: 12px;
  padding: 4px 18px 12px;
}
.ticket-card {
  position: relative;
  display: flex;
  flex: none;
  flex-direction: column;
  overflow: hidden;
  width: 244px;
  margin: 0;
  padding: 0;
  border: 1px solid #e3ebe5;
  border-radius: 18px;
  background: #fff;
  text-align: left;
  box-shadow: 0 10px 24px -10px rgba(26, 62, 48, 0.16);
}
.ticket-media {
  position: relative;
  width: 100%;
  height: 126px;
  background: #e1ece5;
}
.ticket-img {
  display: block;
  width: 100%;
  height: 100%;
}
.ticket-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #6b8a7b;
  font-size: 24px;
}
.ticket-date {
  position: absolute;
  top: 9px;
  left: 9px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(22, 92, 66, 0.88);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
}
.ticket-seats {
  position: absolute;
  right: 9px;
  bottom: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(18, 28, 24, 0.62);
  color: #f4faf6;
  font-size: 10px;
  font-weight: 600;
}
.ticket-tear {
  position: relative;
  display: flex;
  align-items: center;
  height: 14px;
  background: #fff;
}
.ticket-notch {
  position: absolute;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #f5f7f2;
}
.ticket-notch.left { left: -7px; }
.ticket-notch.right { right: -7px; }
.ticket-dash {
  flex: 1;
  margin: 0 12px;
  border-top: 1.5px dashed #dce6df;
}
.ticket-stub {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  padding: 2px 13px 13px;
}
.ticket-title {
  display: -webkit-box;
  overflow: hidden;
  color: #1c2e26;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.35;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.ticket-venue {
  overflow: hidden;
  color: #74847c;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ticket-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 4px;
}
.ticket-price {
  color: #1f6f50;
  font-size: 16px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.ticket-unit {
  color: #7c8d84;
  font-size: 10px;
  font-weight: 500;
}
.ticket-cta {
  padding: 4px 11px;
  border-radius: 999px;
  background: #207454;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.sec-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  margin: 0 18px;
  padding: 24px 16px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.8);
  text-align: center;
}
.sec-empty-btn {
  min-height: 30px;
  margin: 0;
  padding: 4px 14px;
  border: 0;
  border-radius: 999px;
  background: #207454;
  color: #fff;
  font-size: 12px;
  font-weight: 650;
}
.travel-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 48px 20px;
  text-align: center;
}
.travel-state-text {
  color: #6a7c73;
  font-size: 13px;
}
.travel-state-error {
  color: #b54236;
  font-size: 13px;
}
.travel-retry {
  min-height: 34px;
  padding: 6px 18px;
  border: 0;
  border-radius: 999px;
  background: #207454;
  color: #fff;
  font-size: 12px;
  font-weight: 650;
}
</style>
