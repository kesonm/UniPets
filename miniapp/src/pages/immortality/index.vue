<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref } from 'vue'
import { onHide, onShow, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { areaLabel, type Listing } from '../../../../src/h5/business'
import { api, go, productCover, servicePostImage } from '../../lib/client'
import { institutionImage } from '../../lib/institutions'
import { pageLoad } from '../../lib/page'
import { useMenuLayout } from '../../lib/tab-page'

type ImmortalityCategory = 'care' | 'farewell' | 'ashes-storage' | 'temple-blessing'

interface SectionDef {
  id: ImmortalityCategory
  label: string
  sub: string
}

const sectionDefs: SectionDef[] = [
  { id: 'care', label: '临终关怀', sub: '无痛尊严 · 安宁陪伴最后时光' },
  { id: 'farewell', label: '告别仪式', sub: '静谧相送 · 留存最后一次体面' },
  { id: 'ashes-storage', label: '骨灰存放', sub: '纪念格位 · 生命晶石与生态树葬' },
  { id: 'temple-blessing', label: '寺庙祈福', sub: '查看祈福地点和参与方式' },
]

const layout = useMenuLayout()
const pageVisible = ref(true)
const searchOpen = ref(false)
const input = ref('')
const query = ref('')
const grouped = ref<Partial<Record<ImmortalityCategory, Listing[]>>>({})
const activeIndex = ref<Partial<Record<ImmortalityCategory, number>>>({})
let request = 0

onShow(() => { pageVisible.value = true })
onHide(() => { pageVisible.value = false })

async function fetchAllCategoryItems(category: ImmortalityCategory, q: string) {
  const all: Listing[] = []
  const seen = new Set<string>()
  let page = 1
  while (true) {
    const result = await api<{ listings: Listing[]; hasMore?: boolean }>(
      '/h5/catalog?module=immortality&category=' +
        encodeURIComponent(category) +
        '&q=' +
        encodeURIComponent(q) +
        '&page=' +
        page,
    )
    for (const item of result.listings) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        all.push(item)
      }
    }
    if (!result.hasMore || !result.listings.length) break
    page++
  }
  return all
}

const sections = computed(() =>
  sectionDefs
    .map(def => ({
      ...def,
      items: grouped.value[def.id] || [],
    }))
    .filter(sec => !query.value || sec.items.length > 0),
)

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const term = query.value
  const results = await Promise.all(sectionDefs.map(async ({ id }) =>
    [id, await fetchAllCategoryItems(id, term)] as const))
  if (current === request) {
    grouped.value = Object.fromEntries(results)
    activeIndex.value = {}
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

function onSlideChange(sectionId: ImmortalityCategory, event: { detail: { current: number } }) {
  activeIndex.value = { ...activeIndex.value, [sectionId]: event.detail.current }
}

function openMore(categoryId: ImmortalityCategory) {
  go('immortality-list', { category: categoryId })
}

function openItem(item: Listing) {
  go('directory', { module: 'immortality', id: item.id })
}

function coverUrl(item: Listing) {
  if (item.institutionImageCount) return institutionImage(item.id, 1)
  if (item.hasServiceCover) return servicePostImage(item.id)
  if (item.hasCover) return productCover(item.id)
  return ''
}

function priceText(cents: number | null) {
  if (cents === null) return ''
  const yuan = cents / 100
  return `¥${Number.isInteger(yuan) ? yuan : yuan.toFixed(2)} 起`
}

const share = publicShare('immortality', () => ({title:'宠物数字永生'}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="star-page" :style="layout">
    <!-- 沉浸式暗夜星河顶图 -->
    <view class="star-hero">
      <image class="star-hero-bg" src="/static/immortality-hero.jpg" mode="aspectFill" />
      <view class="star-hero-veil" />

      <view class="star-nav">
        <button class="star-nav-back" aria-label="返回" @tap="back">
          <view class="star-chevron" />
        </button>

        <view v-if="searchOpen" class="star-search-bar">
          <input
            v-model="input"
            class="star-search-input"
            confirm-type="search"
            focus
            placeholder="搜索临终关怀、告别仪式或纪念馆"
            placeholder-style="color: rgba(210, 218, 235, 0.52);"
            @confirm="submitSearch"
          />
          <button class="star-search-cancel" @tap="closeSearch">取消</button>
        </view>
        <view v-else class="star-nav-actions">
          <TimelineShare inline tone="dark" />
          <button class="star-search-trigger" aria-label="搜索" @tap="openSearch">
            <view class="star-loupe" />
            <text class="star-search-label">{{ query || '搜索' }}</text>
          </button>
        </view>
      </view>

      <view class="star-hero-copy">
        <text class="star-eyebrow">✦  星河长明 · 爱不止息</text>
        <text class="star-title">宠物数字永生</text>
      </view>

      <view class="star-hero-foot">
        <button class="star-memorial-pill" @tap="go('pets')">
          <text class="star-memorial-dot">✦</text>
          <text class="star-memorial-text">点亮云端宠物纪念馆</text>
          <text class="star-memorial-arrow">›</text>
        </button>
      </view>
    </view>


    <view class="immortal-hub">
      <button class="hub-card studio" @tap="go('stories')">
        <view class="hub-badge">✦ 创作剧场</view>
        <text class="hub-title">宠物创作</text>
        <text class="hub-sub">绘本故事 · 萌宠短视频日记</text>
      </button>
      <button class="hub-card digivice" @tap="go('digital-companion')">
        <view class="hub-badge gold">🎮 互动生成</view>
        <text class="hub-title">交互视频 · 数码乐园</text>
        <text class="hub-sub">即时生成视频 · 进阶数码养成</text>
      </button>
    </view>
    <!-- 加载 / 错误态 -->
    <view v-if="loading" class="star-state">
      <text class="star-state-text">正在点亮星河…</text>
    </view>
    <view v-else-if="error" class="star-state">
      <text class="star-state-error">{{ error }}</text>
      <button class="star-retry" @tap="refresh">重新加载</button>
    </view>

    <view v-else-if="sections.length" class="star-sections">
      <view v-for="section in sections" :key="section.id" class="star-section">
        <button class="section-head" :aria-label="'查看全部' + section.label" @tap="openMore(section.id)">
          <view class="section-head-left">
            <view class="section-title-row">
              <view class="section-accent" />
              <text class="section-title">{{ section.label }}</text>
            </view>
            <text class="section-sub">{{ section.sub }}</text>
          </view>
          <view class="section-more">
            <text>更多</text>
            <text class="section-more-arrow">›</text>
          </view>
        </button>

        <view v-if="section.items.length" class="stage-wrap">
          <view class="stage-floor-glow" />
          <swiper
            class="section-swiper"
            :current="activeIndex[section.id] || 0"
            :autoplay="pageVisible && section.items.length > 1"
            :interval="5000"
            :duration="520"
            :circular="section.items.length > 1"
            previous-margin="28px"
            next-margin="28px"
            @change="onSlideChange(section.id, $event)"
          >
            <swiper-item
              v-for="(item, idx) in section.items"
              :key="item.id"
              class="section-slide"
            >
              <button
                class="slide-card"
                :class="{
                  'is-active': (activeIndex[section.id] || 0) === idx,
                  'is-side': (activeIndex[section.id] || 0) !== idx,
                }"
                @tap="openItem(item)"
              >
                <image
                  v-if="coverUrl(item)"
                  class="slide-bg"
                  :src="coverUrl(item)"
                  mode="aspectFill"
                  lazy-load
                />
                <view v-else class="slide-bg slide-empty">✦</view>
                <view class="slide-rim" />
                <view class="slide-veil" />

                <view class="slide-overlay">
                  <view class="slide-top-glow" />
                  <view class="slide-bottom">
                    <text class="slide-title">{{ item.title }}</text>
                    <view class="slide-foot">
                      <text class="slide-org">{{ [item.provider, areaLabel(item.area, item.district)].filter(Boolean).join(' · ') }}</text>
                      <text v-if="item.priceCents !== null" class="slide-price">{{ priceText(item.priceCents) }}</text>
                    </view>
                  </view>
                </view>
              </button>
            </swiper-item>
          </swiper>
        </view>
        <view v-else class="section-empty">
          <text class="star-state-text">暂无{{ section.label }}项目</text>
        </view>
      </view>
    </view>

    <view v-else class="star-state">
      <text class="star-state-text">未找到匹配的纪念服务</text>
      <button v-if="query" class="star-retry" @tap="closeSearch">清除搜索</button>
    </view>
  </view>
</template>

<style scoped>
.star-page {
  min-height: 100vh;
  padding-bottom: calc(40px + env(safe-area-inset-bottom));
  background: radial-gradient(circle at 50% 0%, #16213d 0%, #0b1121 36%, #080d1a 100%);
  color: #f4eee1;
}

.star-hero {
  position: relative;
  overflow: hidden;
  min-height: calc(var(--tab-start, 44px) + 240px);
  display: flex;
  flex-direction: column;
}
.star-hero-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.star-hero-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(9, 14, 28, 0.55) 0%,
    rgba(11, 17, 33, 0.14) 38%,
    rgba(11, 17, 33, 0.3) 72%,
    #0b1121 100%
  );
}

.star-nav {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 0 14px;
}
.star-nav-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 50%;
  background: rgba(11, 17, 33, 0.42);
}
.star-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #f7f2e7;
  border-left: 1.8px solid #f7f2e7;
  transform: rotate(45deg);
}
.star-nav-actions {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.star-search-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 150px;
  height: 32px;
  margin: 0;
  padding: 0 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  background: rgba(11, 17, 33, 0.44);
  color: rgba(244, 238, 225, 0.88);
  font-size: 12px;
}
.star-loupe {
  position: relative;
  flex: none;
  width: 10px;
  height: 10px;
  border: 1.5px solid rgba(244, 238, 225, 0.85);
  border-radius: 50%;
}
.star-loupe::after {
  content: '';
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 4px;
  height: 1.5px;
  background: rgba(244, 238, 225, 0.85);
  transform: rotate(45deg);
}
.star-search-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.star-search-bar {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 10px 0 13px;
  border: 1px solid rgba(232, 201, 138, 0.35);
  border-radius: 999px;
  background: rgba(11, 17, 33, 0.72);
}
.star-search-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #f6f0e4;
  font-size: 12px;
}
.star-search-cancel {
  flex: none;
  min-height: 24px;
  margin: 0;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #e8c98a;
  font-size: 12px;
}

.star-hero-copy {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 16px 20px 0;
  text-align: center;
}
.star-eyebrow {
  color: rgba(243, 215, 158, 0.86);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 2px;
}
.star-title {
  margin-top: 6px;
  color: #fbf6ea;
  font-size: 24px;
  font-weight: 600;
  letter-spacing: 3px;
  text-shadow: 0 4px 18px rgba(7, 11, 22, 0.55);
}

.star-hero-foot {
  position: relative;
  z-index: 2;
  display: flex;
  justify-content: center;
  margin-top: auto;
  padding: 102px 16px 12px;
}
.star-memorial-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  margin: 0;
  padding: 6px 18px;
  border: 1px solid rgba(239, 210, 152, 0.42);
  border-radius: 999px;
  background: rgba(18, 27, 50, 0.62);
  color: #f6e1b5;
  font-size: 12px;
  font-weight: 550;
  letter-spacing: 0.8px;
  box-shadow: 0 6px 20px rgba(4, 8, 18, 0.45);
}
.star-memorial-dot {
  color: #f4d38a;
  font-size: 11px;
}
.star-memorial-arrow {
  color: rgba(246, 225, 181, 0.78);
  font-size: 15px;
  line-height: 1;
}

.immortal-hub {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 6px 16px 6px;
}
.hub-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin: 0;
  padding: 13px 13px 14px;
  border: 1px solid rgba(196, 214, 247, 0.2);
  border-radius: 18px;
  background: linear-gradient(145deg, rgba(23, 35, 66, 0.9) 0%, rgba(14, 22, 42, 0.94) 100%);
  text-align: left;
  box-shadow: 0 10px 24px -14px rgba(3, 6, 16, 0.8);
}
.hub-card.digivice {
  border-color: rgba(242, 208, 134, 0.38);
  background: linear-gradient(145deg, rgba(35, 42, 74, 0.95) 0%, rgba(20, 26, 50, 0.96) 100%);
}
.hub-badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(164, 198, 255, 0.14);
  color: #bfd7ff;
  font-size: 10px;
  font-weight: 700;
}
.hub-badge.gold {
  background: rgba(244, 211, 138, 0.18);
  color: #f6dca4;
}
.hub-title {
  margin-top: 3px;
  color: #fbf6ea;
  font-size: 14.5px;
  font-weight: 750;
}
.hub-sub {
  color: rgba(188, 200, 226, 0.76);
  font-size: 11px;
  line-height: 1.35;
}

.star-sections {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding-top: 10px;
}
.star-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 0 18px;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
  font-weight: inherit;
}
.section-head-left {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}
.section-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.section-accent {
  width: 3px;
  height: 15px;
  border-radius: 999px;
  background: linear-gradient(180deg, var(--accent-soft) 0%, var(--accent-strong) 100%);
  box-shadow: 0 0 8px rgba(180, 207, 149, 0.55);
}
.section-title {
  color: var(--accent-soft);
  font-size: 17px;
  font-weight: 650;
  letter-spacing: 0.8px;
}
.section-sub {
  padding-left: 11px;
  color: rgba(173, 185, 210, 0.7);
  font-size: 11px;
}
.section-more {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 3px;
  min-height: 28px;
  margin: 0;
  padding: 3px 11px;
  border: 1px solid rgba(180, 207, 149, 0.24);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.045);
  color: var(--accent-edge);
  font-size: 12px;
  font-weight: 550;
}
.section-more-arrow {
  font-size: 14px;
  line-height: 1;
}

/* 3D 居中悬浮舞台 */
.stage-wrap {
  position: relative;
}
.stage-floor-glow {
  position: absolute;
  right: 54px;
  bottom: 10px;
  left: 54px;
  height: 22px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(180, 207, 149, 0.22) 0%, rgba(11, 17, 33, 0) 72%);
  pointer-events: none;
}
.section-swiper {
  width: 100%;
  height: 248px;
}
.section-slide {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 14px 6px 24px;
  overflow: visible;
}

.slide-card {
  position: relative;
  overflow: hidden;
  width: 100%;
  height: 206px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 20px;
  background: #131c34;
  text-align: left;
  transform-origin: center center;
  transition:
    transform 0.42s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.42s ease,
    box-shadow 0.42s ease,
    border-color 0.42s ease;
}
.slide-card.is-active {
  z-index: 2;
  opacity: 1;
  border-color: rgba(180, 207, 149, 0.5);
  transform: translateY(-6px) scale(1);
  box-shadow:
    0 20px 34px -10px rgba(2, 5, 14, 0.85),
    0 8px 20px -4px rgba(10, 18, 40, 0.65),
    0 0 22px rgba(180, 207, 149, 0.2);
}
.slide-card.is-side {
  z-index: 1;
  opacity: 0.46;
  border-color: rgba(255, 255, 255, 0.08);
  transform: translateY(6px) scale(0.88);
  box-shadow: 0 6px 14px rgba(2, 5, 14, 0.45);
}

.slide-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.slide-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(180, 207, 149, 0.5);
  font-size: 28px;
}
.slide-rim {
  position: absolute;
  inset: 0;
  border-radius: 20px;
  box-shadow: inset 0 1px 0 rgba(230, 239, 219, 0.32), inset 0 -1px 0 rgba(0, 0, 0, 0.35);
  pointer-events: none;
}
.slide-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(9, 14, 28, 0.08) 0%,
    rgba(9, 14, 28, 0.12) 38%,
    rgba(9, 14, 28, 0.72) 72%,
    rgba(8, 13, 26, 0.96) 100%
  );
  pointer-events: none;
}

.slide-overlay {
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
.slide-top-glow {
  align-self: center;
  width: 44px;
  height: 2px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, rgba(180, 207, 149, 0.55), transparent);
  opacity: 0;
  transition: opacity 0.35s ease;
}
.slide-card.is-active .slide-top-glow {
  opacity: 1;
}
.slide-bottom {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.slide-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--accent-wash);
  font-size: 15px;
  font-weight: 650;
  line-height: 1.38;
  text-shadow: 0 2px 10px rgba(4, 8, 18, 0.65);
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.slide-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.slide-org {
  overflow: hidden;
  color: rgba(208, 218, 236, 0.8);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.slide-price {
  flex: none;
  padding: 2px 9px;
  border: 1px solid rgba(246, 222, 168, 0.34);
  border-radius: 999px;
  background: rgba(15, 23, 44, 0.62);
  color: #f6dca4;
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.section-empty {
  margin: 0 18px;
  padding: 24px 16px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.03);
  text-align: center;
}

.star-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 48px 20px;
  text-align: center;
}
.star-state-text {
  color: rgba(186, 198, 222, 0.72);
  font-size: 13px;
}
.star-state-error {
  color: #f2a199;
  font-size: 13px;
}
.star-retry {
  min-height: 34px;
  padding: 6px 18px;
  border: 1px solid rgba(232, 201, 138, 0.4);
  border-radius: 999px;
  background: rgba(232, 201, 138, 0.12);
  color: #f4d89e;
  font-size: 12px;
}
</style>
