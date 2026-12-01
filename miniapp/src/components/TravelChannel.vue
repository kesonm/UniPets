<script setup lang="ts">
import { computed } from 'vue'
import { areaLabel, type Listing } from '../../../src/h5/business'
import { transportRouteFor } from '../../../src/h5/transport-routes'
import { money } from '../lib/cart'
import { go } from '../lib/client'
import { institutionImage } from '../lib/institutions'
import BrowseLocation from './BrowseLocation.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{
  items: Listing[]
  category: string
  loading: boolean
  error: string
}>()

const emit = defineEmits<{
  'update:category': [value: string]
  'location-change': []
}>()

const tabs = [
  { id: 'places', label: '宠物专线', sub: '按起点和终点查询', bg: '#e6f2fc', ink: '#1f5686' },
  { id: 'packages', label: '出游组队', sub: '周末露营 · 徒步', bg: '#e3f5ef', ink: '#1e6850' },
  { id: 'guides', label: '带宠攻略', sub: '避坑清单 · 经验', bg: '#eef0fb', ink: '#434b8e' },
]

const isGuideOnly = computed(() => props.category === 'guides')
const featuredItems = computed(() => props.items
  .filter(item => item.category !== 'guides' && item.institutionContent !== 'guide')
  .map(item => ({ item, route: transportRouteFor(item) }))
  .filter(entry => entry.item.category !== 'places' || entry.route))
const guideItems = computed(() => props.items.filter(item => item.category === 'guides' || item.institutionContent === 'guide'))

function toggle(id: string) {
  if (id === 'places') return go('travel-list', { category: 'places' })
  emit('update:category', props.category === id ? '' : id)
}

function open(item: Listing) {
  go('directory', { module: 'travel', id: item.id })
}

function cover(item: Listing) {
  return item.institutionImageCount ? institutionImage(item.id, 1) : ''
}

function departDate(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日出发`
}
</script>

<template>
  <view class="travel-wrap">
    <view class="travel-hero">
      <view class="travel-hero-head">
        <view>
          <text class="travel-hero-title">带宠去吹风</text>
          <text class="travel-hero-sub">城际宠物托运、周末组队露营与实用攻略</text>
        </view>
        <BrowseLocation placeholder="全国" @change="emit('location-change')" />
      </view>
      <view class="travel-tabs">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          class="travel-tab"
          :class="{ active: category === tab.id }"
          :style="{ '--t-bg': tab.bg, '--t-ink': tab.ink }"
          @tap="toggle(tab.id)"
        >
          <text class="travel-tab-title">{{ tab.label }}</text>
          <text class="travel-tab-sub">{{ tab.sub }}</text>
        </button>
      </view>
    </view>

    <view v-if="category" class="travel-filter-bar">
      <text class="travel-filter-note">当前查看：{{ tabs.find(t => t.id === category)?.label || '出行内容' }}</text>
      <button class="travel-clear" @tap="emit('update:category', '')">查看全部</button>
    </view>

    <template v-if="!loading && !error">
      <template v-if="featuredItems.length || guideItems.length">
        <!-- 宠物专线与出游组队：宽幅杂志画报卡 -->
        <view v-if="!isGuideOnly && featuredItems.length" class="travel-posters">
          <button
            v-for="entry in featuredItems"
            :key="entry.item.id"
            class="poster-card"
            @tap="open(entry.item)"
          >
            <view class="poster-media">
              <image v-if="cover(entry.item)" class="poster-img" :src="cover(entry.item)" mode="aspectFill" lazy-load />
              <view v-else class="poster-img poster-empty"><UiIcon name="entry-travel" :size="32" /></view>
              <text v-if="entry.item.kind === 'enrollment'" class="poster-badge outing">
                {{ departDate(entry.item.startsAt) || '组队活动中' }}
              </text>
              <text v-else-if="entry.route" class="poster-badge place">宠物专线</text>
              <view v-if="entry.item.venue || areaLabel(entry.item.area, entry.item.district)" class="poster-loc">
                <UiIcon name="location" :size="11" />
                <text class="poster-loc-text">{{ entry.item.venue || areaLabel(entry.item.area, entry.item.district) }}</text>
              </view>
            </view>
            <view class="poster-body">
              <text v-if="entry.route" class="poster-title">{{ entry.route.from }} → {{ entry.route.to }}</text>
              <text class="poster-title">{{ entry.item.title }}</text>
              <text class="poster-desc">{{ entry.item.description }}</text>
              <view class="poster-foot">
                <text class="poster-org">{{ entry.item.provider }}</text>
                <view v-if="entry.item.kind === 'enrollment'" class="poster-right">
                  <text v-if="entry.item.stock !== null" class="poster-seats">余 {{ entry.item.stock }} 位</text>
                  <text v-if="entry.item.priceCents !== null" class="poster-price">{{ money(entry.item.priceCents) }}</text>
                  <text class="poster-go">报名同行</text>
                </view>
                <text v-else class="poster-explore">{{ entry.route ? '查看专线' : '查看详情' }} ›</text>
              </view>
            </view>
          </button>
        </view>

        <!-- 带宠攻略：3:4 杂志双列笔记流 -->
        <template v-if="guideItems.length">
          <view v-if="!isGuideOnly && featuredItems.length" class="travel-section-head">
            <text class="travel-section-title">带宠出行攻略</text>
            <text class="travel-section-sub">{{ guideItems.length }} 篇实用经验</text>
          </view>
          <view class="guide-grid">
            <button v-for="item in guideItems" :key="item.id" class="guide-card" @tap="open(item)">
              <view class="guide-media">
                <image v-if="cover(item)" class="guide-img" :src="cover(item)" mode="aspectFill" lazy-load />
                <view v-else class="guide-img guide-empty"><UiIcon name="entry-travel" :size="28" /></view>
                <text class="guide-tag">出行攻略</text>
              </view>
              <view class="guide-copy">
                <text class="guide-title">{{ item.title }}</text>
                <text class="guide-author">{{ item.provider }}</text>
              </view>
            </button>
          </view>
        </template>
      </template>
      <view v-else class="card empty-card">暂无已发布的出行内容</view>
    </template>
  </view>
</template>

<style scoped>
.travel-wrap {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.travel-hero {
  padding: 14px 13px;
  border: 1px solid #cfe2f5;
  border-radius: 18px;
  background: linear-gradient(145deg, #f8fcff 0%, #e4f1fc 100%);
}
.travel-hero-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.travel-hero-title {
  display: block;
  color: #163653;
  font-size: 18px;
  font-weight: 800;
  line-height: 1.25;
}
.travel-hero-sub {
  display: block;
  margin-top: 3px;
  color: #4f6f8b;
  font-size: 11px;
}
.travel-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;
}
.travel-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
  margin: 0;
  padding: 10px 9px;
  border: 1px solid rgba(31, 86, 134, 0.12);
  border-radius: 13px;
  background: var(--t-bg);
  text-align: left;
  line-height: 1.3;
}
.travel-tab.active {
  border-color: var(--t-ink);
  background: #fff;
  box-shadow: 0 3px 10px rgba(31, 86, 134, 0.16);
}
.travel-tab-title {
  color: var(--t-ink);
  font-size: 13px;
  font-weight: 800;
}
.travel-tab-sub {
  overflow: hidden;
  width: 100%;
  color: #617486;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.travel-filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
}
.travel-filter-note {
  color: #3d5d7a;
  font-size: 12px;
  font-weight: 650;
}
.travel-clear {
  min-height: 24px;
  margin: 0;
  padding: 2px 10px;
  border: 0;
  border-radius: 999px;
  background: #e1eef9;
  color: #1f5686;
  font-size: 11px;
  font-weight: 700;
}
.travel-posters {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.poster-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 1px solid #e1ebf3;
  border-radius: 16px;
  background: var(--paper);
  text-align: left;
}
.poster-media {
  position: relative;
  width: 100%;
  height: 172px;
  background: #e5eff8;
}
.poster-img {
  display: block;
  width: 100%;
  height: 100%;
}
.poster-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.poster-badge {
  position: absolute;
  top: 10px;
  right: 10px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
}
.poster-badge.place {
  background: rgba(25, 76, 122, 0.85);
  color: #fff;
}
.poster-badge.outing {
  background: rgba(25, 114, 83, 0.9);
  color: #fff;
}
.poster-loc {
  position: absolute;
  right: 10px;
  bottom: 10px;
  left: 10px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 20px);
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(18, 28, 38, 0.62);
  color: #fff;
  font-size: 11px;
}
.poster-loc-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.poster-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px 13px;
}
.poster-title {
  color: var(--ink);
  font-size: 15px;
  font-weight: 750;
  line-height: 1.35;
}
.poster-desc {
  display: -webkit-box;
  overflow: hidden;
  color: #6b7178;
  font-size: 12px;
  line-height: 1.48;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.poster-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 2px;
  padding-top: 8px;
  border-top: 1px solid #eef3f7;
}
.poster-org {
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.poster-right {
  display: flex;
  flex: none;
  align-items: center;
  gap: 7px;
}
.poster-seats {
  color: #6a7680;
  font-size: 11px;
}
.poster-price {
  color: #1e6850;
  font-size: 14px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.poster-go {
  padding: 3px 9px;
  border-radius: 999px;
  background: #1f6c9a;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}
.poster-explore {
  flex: none;
  color: #216296;
  font-size: 12px;
  font-weight: 700;
}
.travel-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 6px 2px 0;
}
.travel-section-title {
  color: #1f3d59;
  font-size: 15px;
  font-weight: 800;
}
.travel-section-sub {
  color: var(--muted);
  font-size: 11px;
}
.guide-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.guide-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 1px solid #e4e7f2;
  border-radius: 14px;
  background: var(--paper);
  text-align: left;
}
.guide-media {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 3.4;
  background: #ebeef8;
}
.guide-img {
  display: block;
  width: 100%;
  height: 100%;
}
.guide-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.guide-tag {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(45, 56, 118, 0.8);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
}
.guide-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  padding: 9px 10px 10px;
}
.guide-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink);
  font-size: 13px;
  font-weight: 750;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.guide-author {
  margin-top: auto;
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
