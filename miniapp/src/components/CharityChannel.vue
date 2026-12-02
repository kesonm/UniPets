<script setup lang="ts">
import { computed } from 'vue'
import { adoptionStatuses } from '../../../shared/institutions.mjs'
import { areaLabel, type Listing } from '../../../src/h5/business'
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

const adoptionCount = computed(() =>
  props.items.filter(item => item.category === 'adoption' || item.institutionContent === 'adoption').length,
)

function select(value: string) {
  emit('update:category', props.category === value ? '' : value)
}

function open(item: Listing) {
  go('directory', { module: 'charity', id: item.id })
}

function cover(item: Listing) {
  return item.institutionImageCount ? institutionImage(item.id, 1) : ''
}

function shortDate(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

function badgeLabel(item: Listing) {
  if (item.institutionContent === 'adoption' || item.category === 'adoption') {
    return item.adoptionStatus ? adoptionStatuses[item.adoptionStatus] : '待领养'
  }
  if (item.institutionContent === 'volunteer' || item.kind === 'enrollment') return '志愿活动'
  if (item.institutionContent === 'project') return '公益项目'
  if (item.institutionContent === 'projectNews') return '项目公示'
  if (item.institutionContent === 'rescueNews' || item.category === 'rescue') return '救助进展'
  return '公益慈善'
}
</script>

<template>
  <view class="charity-wrap">
    <view class="charity-bento">
      <button class="bento-main" :class="{ active: category === 'adoption' }" @tap="select('adoption')">
        <text class="bento-kicker">领养代替购买</text>
        <text class="bento-title">同城领养</text>
        <text class="bento-sub">{{ adoptionCount ? `当前 ${adoptionCount} 只毛孩子等待新家` : '实名审核 · 科学领养回访' }}</text>
        <text class="bento-cta">{{ category === 'adoption' ? '查看全部 ›' : '找有缘毛孩子 ›' }}</text>
      </button>
      <view class="bento-side">
        <button class="bento-mini bento-rescue" :class="{ active: category === 'rescue' }" @tap="select('rescue')">
          <text class="bento-mini-title">救助进展 & 公示</text>
          <text class="bento-mini-sub">TNR 周报 · 伤病康复追踪</text>
        </button>
        <button class="bento-mini bento-activity" :class="{ active: category === 'activity' }" @tap="select('activity')">
          <text class="bento-mini-title">志愿活动 & 项目</text>
          <text class="bento-mini-sub">免费公益报名 · 暖冬计划</text>
        </button>
      </view>
    </view>

    <view class="charity-bar">
      <view class="charity-chips">
        <button class="charity-chip" :class="{ active: !category }" @tap="emit('update:category', '')">全部</button>
        <button class="charity-chip" :class="{ active: category === 'adoption' }" @tap="emit('update:category', 'adoption')">领养</button>
        <button class="charity-chip" :class="{ active: category === 'rescue' }" @tap="emit('update:category', 'rescue')">救助公示</button>
        <button class="charity-chip" :class="{ active: category === 'activity' }" @tap="emit('update:category', 'activity')">公益活动</button>
      </view>
      <BrowseLocation placeholder="全国" @change="emit('location-change')" />
    </view>

    <template v-if="!loading && !error">
      <view v-if="items.length" class="charity-list">
        <template v-for="item in items" :key="item.id">
          <!-- 领养档案拍立得大卡 -->
          <button
            v-if="item.institutionContent === 'adoption' || item.category === 'adoption'"
            class="adopt-card"
            @tap="open(item)"
          >
            <view class="adopt-media">
              <image v-if="cover(item)" class="adopt-img" :src="cover(item)" mode="aspectFill" lazy-load />
              <view v-else class="adopt-img adopt-empty"><UiIcon name="entry-charity" :size="32" /></view>
              <text
                class="adopt-status"
                :class="item.adoptionStatus || 'open'"
              >{{ badgeLabel(item) }}</text>
            </view>
            <view class="adopt-body">
              <text class="adopt-title">{{ item.title }}</text>
              <text class="adopt-desc">{{ item.description }}</text>
              <view class="adopt-foot">
                <text class="adopt-org">{{ [item.provider, areaLabel(item.area, item.district)].filter(Boolean).join(' · ') }}</text>
                <text class="adopt-go">申请领养 ›</text>
              </view>
            </view>
          </button>

          <!-- 志愿 / 公益报名活动横卡 -->
          <button
            v-else-if="item.kind === 'enrollment'"
            class="event-card"
            @tap="open(item)"
          >
            <image v-if="cover(item)" class="event-img" :src="cover(item)" mode="aspectFill" lazy-load />
            <view v-else class="event-img event-empty"><UiIcon name="account-charity" :size="26" /></view>
            <view class="event-body">
              <view class="event-tags">
                <text class="event-tag">公益免费</text>
                <text v-if="item.stock !== null" class="event-seats">余 {{ item.stock }} 名额</text>
              </view>
              <text class="event-title">{{ item.title }}</text>
              <text v-if="item.startsAt" class="event-meta">时间：{{ shortDate(item.startsAt) }}</text>
              <view class="event-foot">
                <text class="event-org">{{ item.provider }}</text>
                <text class="event-btn">去报名</text>
              </view>
            </view>
          </button>

          <!-- 救助进展 / 项目公示 / 公益项目：左文右图资讯快报条 -->
          <button v-else class="news-card" @tap="open(item)">
            <view class="news-copy">
              <view class="news-head">
                <text class="news-badge">{{ badgeLabel(item) }}</text>
                <text class="news-org">{{ item.provider }}</text>
              </view>
              <text class="news-title">{{ item.title }}</text>
              <text class="news-desc">{{ item.description }}</text>
            </view>
            <image v-if="cover(item)" class="news-thumb" :src="cover(item)" mode="aspectFill" lazy-load />
          </button>
        </template>
      </view>
      <view v-else class="card empty-card">当前分类暂无公益或救助内容</view>
    </template>
  </view>
</template>

<style scoped>
.charity-wrap {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.charity-bento {
  display: grid;
  grid-template-columns: 1.08fr 1fr;
  gap: 9px;
}
.bento-main {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: space-between;
  gap: 5px;
  min-height: 122px;
  margin: 0;
  padding: 14px 13px;
  border: 1px solid #f4cec0;
  border-radius: 16px;
  background: linear-gradient(145deg, #fff5ef 0%, #fde4d8 100%);
  text-align: left;
  line-height: 1.3;
}
.bento-main.active {
  border-color: #d76c4d;
  box-shadow: 0 4px 12px rgba(206, 98, 66, 0.16);
}
.bento-kicker {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  color: #b54e32;
  font-size: 10px;
  font-weight: 700;
}
.bento-title {
  margin-top: 2px;
  color: #3f1d14;
  font-size: 17px;
  font-weight: 800;
}
.bento-sub {
  color: #825345;
  font-size: 11px;
  line-height: 1.4;
}
.bento-cta {
  margin-top: auto;
  color: #b84b2c;
  font-size: 12px;
  font-weight: 750;
}
.bento-side {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.bento-mini {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 3px;
  margin: 0;
  padding: 10px 11px;
  border: 1px solid #f0dfd6;
  border-radius: 14px;
  text-align: left;
  line-height: 1.3;
}
.bento-rescue {
  background: linear-gradient(135deg, #fffaf6 0%, #fceee5 100%);
}
.bento-activity {
  background: linear-gradient(135deg, #fff8fb 0%, #f9e6ef 100%);
}
.bento-mini.active {
  border-color: #c95f76;
  box-shadow: 0 3px 10px rgba(188, 86, 108, 0.14);
}
.bento-mini-title {
  color: #3b2220;
  font-size: 13px;
  font-weight: 750;
}
.bento-mini-sub {
  color: #806865;
  font-size: 10px;
}
.charity-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.charity-chips {
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  overflow-x: auto;
}
.charity-chip {
  flex: none;
  min-height: 28px;
  margin: 0;
  padding: 4px 11px;
  border: 1px solid #eadcd6;
  border-radius: 999px;
  background: #fffdfb;
  color: #6b5752;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
}
.charity-chip.active {
  border-color: #d66848;
  background: #d66848;
  color: #fff;
}
.charity-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.adopt-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 1px solid #f0e1da;
  border-radius: 16px;
  background: var(--paper);
  text-align: left;
}
.adopt-media {
  position: relative;
  width: 100%;
  height: 176px;
  background: #f8ece6;
}
.adopt-img {
  display: block;
  width: 100%;
  height: 100%;
}
.adopt-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.adopt-status {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 3px 10px;
  border-radius: 999px;
  background: #2f7d58;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}
.adopt-status.matching {
  background: #c77b16;
}
.adopt-status.adopted {
  background: #777269;
}
.adopt-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px 13px;
}
.adopt-title {
  color: var(--ink);
  font-size: 15px;
  font-weight: 750;
  line-height: 1.35;
}
.adopt-desc {
  display: -webkit-box;
  overflow: hidden;
  color: #70665a;
  font-size: 12px;
  line-height: 1.5;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.adopt-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 2px;
  padding-top: 8px;
  border-top: 1px solid #f5ece6;
}
.adopt-org {
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.adopt-go {
  flex: none;
  color: #c45638;
  font-size: 12px;
  font-weight: 750;
}
.event-card {
  display: flex;
  align-items: stretch;
  gap: 11px;
  width: 100%;
  margin: 0;
  padding: 11px;
  border: 1px solid #f0e2e8;
  border-radius: 15px;
  background: var(--paper);
  text-align: left;
}
.event-img {
  flex: none;
  width: 96px;
  height: 96px;
  border-radius: 12px;
  background: #f8eaf0;
}
.event-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.event-body {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.event-tags {
  display: flex;
  align-items: center;
  gap: 6px;
}
.event-tag {
  padding: 2px 7px;
  border-radius: 6px;
  background: #fce6ee;
  color: #a13a5e;
  font-size: 10px;
  font-weight: 700;
}
.event-seats {
  color: #8c6a24;
  font-size: 11px;
  font-weight: 600;
}
.event-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.35;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.event-meta {
  color: #7d6f67;
  font-size: 11px;
}
.event-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: auto;
}
.event-org {
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.event-btn {
  flex: none;
  padding: 3px 10px;
  border-radius: 999px;
  background: #d66848;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}
.news-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin: 0;
  padding: 13px;
  border: 1px solid var(--border);
  border-radius: 15px;
  background: var(--paper);
  text-align: left;
}
.news-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.news-head {
  display: flex;
  align-items: center;
  gap: 7px;
}
.news-badge {
  flex: none;
  padding: 2px 7px;
  border-radius: 6px;
  background: #fdeee5;
  color: #a64d2a;
  font-size: 10px;
  font-weight: 700;
}
.news-org {
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.news-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.news-desc {
  display: -webkit-box;
  overflow: hidden;
  color: #776d61;
  font-size: 12px;
  line-height: 1.45;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.news-thumb {
  flex: none;
  width: 92px;
  height: 76px;
  border-radius: 10px;
  background: #f5ece6;
}
</style>
