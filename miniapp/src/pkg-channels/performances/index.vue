<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { onShareAppMessage, onShareTimeline, onLoad } from '@dcloudio/uni-app'
import { ref, computed } from 'vue'
import {
  activityImage,
  activityStatusLabels,
  listActivities,
  performanceLabels,
  formatActivityRange,
  formatActivityFee,
  type OfflineActivity,
  type PerformanceType,
} from '../../lib/activities'
import { go } from '../../lib/client'
import { browseDistrict } from '../../lib/location'
import { useStorePublisher } from '../../lib/stores'
import { pageLoad } from '../../lib/page'
import { useMenuLayout } from '../../lib/tab-page'
import BrowseLocation from '../../components/BrowseLocation.vue'
import LoadState from '../../components/LoadState.vue'

type TabKey = 'all' | PerformanceType

const layout = useMenuLayout()
const category = ref<TabKey>('all')
const input = ref('')
const query = ref('')
const activities = ref<OfflineActivity[]>([])
const publisher = useStorePublisher(() => 'offlineActivity')

const tabs: Array<{ id: TabKey; label: string; icon: string }> = [
  { id: 'all', label: '全部演出', icon: '✦' },
  { id: 'runway', label: '宠物走秀', icon: '👑' },
  { id: 'contest', label: '宠物赛事', icon: '🏆' },
  { id: 'show', label: '宠物表演', icon: '🎪' },
  { id: 'exhibition', label: '宠物展览', icon: '🎟️' },
]

onLoad(options => {
  if (options?.category && Object.prototype.hasOwnProperty.call(performanceLabels, options.category)) {
    category.value = options.category as PerformanceType
  }
})

let revision = 0
const { loading, error, refresh } = pageLoad(async () => {
  const seq = ++revision
  const all: OfflineActivity[] = []
  const district = browseDistrict.value?.id
  for (let page = 1; ; page++) {
    const result = await listActivities({
      performance: category.value,
      district,
      q: query.value || undefined,
      page,
    })
    if (seq !== revision) return
    all.push(
      ...result.activities.filter(activity =>
        category.value === 'all' ? Boolean(activity.performanceType) : activity.performanceType === category.value,
      ),
    )
    if (!result.hasMore) break
  }
  activities.value = all
})

const openCount = computed(() => activities.value.filter(a => a.status === 'open').length)

function back() {
  uni.navigateBack({ fail: () => go('home') })
}

function choose(type: TabKey) {
  if (category.value === type) return
  category.value = type
  void refresh()
}

function submitSearch() {
  query.value = input.value.trim()
  void refresh()
}

function clearSearch() {
  input.value = ''
  query.value = ''
  void refresh()
}

function openEditor(performance: PerformanceType) {
  if (publisher.value) go('activity-edit', { storeId: publisher.value.storeId, performance })
}

function publish() {
  if (!publisher.value) return
  if (category.value !== 'all') return openEditor(category.value)
  const types = Object.keys(performanceLabels) as PerformanceType[]
  uni.showActionSheet({
    itemList: types.map(type => performanceLabels[type]),
    success: ({ tapIndex }) => {
      if (types[tapIndex]) openEditor(types[tapIndex])
    },
  })
}

const share = publicShare('performances', () => ({
  title: category.value === 'all' ? '宠物演出比赛 · 热门票务' : performanceLabels[category.value],
  params: category.value === 'all' ? undefined : { category: category.value },
}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="show-page" :style="layout">
    <!-- 美团演出风格暗紫舞台顶栏 -->
    <view class="show-header">
      <view class="show-nav">
        <button class="show-back" aria-label="返回" @tap="back">
          <view class="show-chevron" />
        </button>
        <text class="show-nav-title">宠物演出比赛</text>
        <view class="show-nav-right">
          <button class="show-pill-btn" @tap="go('activity')">我的票夹 ›</button>
        </view>
      </view>

      <view class="show-hero-copy">
        <text class="show-kicker">PET STAGE · LIVE</text>
        <text class="show-sub">
          {{ openCount ? `近期 ${openCount} 场演出与赛事火热预约中 · 参赛方/观众双通道` : '主办方发布 · 携宠参赛 · 观众观演一站预约' }}
        </text>
      </view>

      <view class="show-search-row">
        <view class="show-search-box">
          <input
            v-model="input"
            class="show-search-input"
            maxlength="60"
            confirm-type="search"
            placeholder="搜索走秀、赛事、表演、展览或场馆"
            placeholder-style="color: rgba(114, 102, 146, 0.72);"
            @confirm="submitSearch"
          />
          <button v-if="input" class="show-clear" @tap="clearSearch">✕</button>
          <button class="show-search-btn" @tap="submitSearch">搜索</button>
        </view>
        <BrowseLocation @change="refresh" />
      </view>

      <!-- 四大演出分类 + 全部横滑 Tab -->
      <scroll-view scroll-x class="show-tabs-scroll" :show-scrollbar="false">
        <view class="show-tabs">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            :class="['show-tab', { active: category === tab.id }]"
            @tap="choose(tab.id)"
          >
            <text class="show-tab-icon">{{ tab.icon }}</text>
            <text>{{ tab.label }}</text>
          </button>
        </view>
      </scroll-view>
    </view>

    <!-- 演出海报票务列表 -->
    <view class="show-body">
      <LoadState :loading="loading" :error="error" @retry="refresh" />

      <view v-if="!loading && !error && !activities.length" class="show-empty">
        <text class="show-empty-icon">🎟️</text>
        <text class="show-empty-title">当前地区暂无{{ category === 'all' ? '演出比赛' : performanceLabels[category] }}</text>
        <text class="show-empty-sub">{{ publisher ? '切换定位查看全国场次，或点击下方发布新场次' : '切换定位查看全国场次' }}</text>
      </view>

      <view v-else-if="!loading && !error" class="poster-list">
        <button
          v-for="event in activities"
          :key="event.id"
          class="poster-card"
          @tap="go('activity-detail', { id: event.id })"
        >
          <!-- 左侧 3:4 竖版演出海报 -->
          <view class="poster-media">
            <image
              v-if="event.imageCount"
              class="poster-img"
              :src="activityImage(event.id, 1)"
              mode="aspectFill"
              lazy-load
            />
            <view v-else class="poster-img poster-fallback">
              <text class="poster-fallback-icon">🏆</text>
              <text class="poster-fallback-text">{{ event.performanceType ? performanceLabels[event.performanceType] : '演出' }}</text>
            </view>
            <text v-if="event.performanceType" class="poster-type-tag">
              {{ performanceLabels[event.performanceType] }}
            </text>
            <text :class="['poster-status', event.status]">{{ activityStatusLabels[event.status] }}</text>
          </view>

          <!-- 右侧票务信息 -->
          <view class="poster-info">
            <text class="poster-title">{{ event.title }}</text>

            <view class="poster-meta">
              <text class="poster-meta-line">🕒 {{ formatActivityRange(event.startsAt, event.endsAt) }}</text>
              <text class="poster-meta-line">📍 {{ event.cityName ? event.cityName + ' · ' : '' }}{{ event.venue }}</text>
              <text class="poster-org">主办：{{ event.provider }}</text>
            </view>

            <view class="poster-roles">
              <text class="role-chip contestant">参赛方通道</text>
              <text class="role-chip spectator">观众席可约</text>
              <text v-if="event.mySignup" class="role-chip joined">✦ 已预约</text>
            </view>

            <view class="poster-foot">
              <view class="poster-price-col">
                <text :class="['poster-price', { free: !event.priceCents }]">{{ formatActivityFee(event.priceCents) }}</text>
                <text class="poster-seats">{{ event.remainingSeats > 0 ? `余 ${event.remainingSeats} 席` : '已售罄' }}</text>
              </view>
              <text class="poster-buy-btn">
                {{ event.mySignup ? '查看凭证' : event.status === 'open' ? '选身份报名' : '查看详情' }}
              </text>
            </view>
          </view>
        </button>
      </view>
    </view>

    <!-- 底部悬浮：主办方发布演出/比赛 -->
    <button v-if="publisher" class="show-publish-fab" @tap="publish">
      <text class="show-publish-plus">＋</text>
      <text>主办方发布演出/比赛</text>
    </button>
  </view>
</template>

<style scoped>
.show-page {
  min-height: 100vh;
  padding-bottom: calc(86px + env(safe-area-inset-bottom));
  background: #f6f5fa;
  color: #211a33;
}

.show-header {
  padding-bottom: 12px;
  border-radius: 0 0 24px 24px;
  background: linear-gradient(155deg, #2a1b4e 0%, #432875 56%, #2e1d57 100%);
  color: #fff;
  box-shadow: 0 12px 26px -14px rgba(34, 20, 68, 0.55);
}
.show-nav {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 12px) 0 14px;
}
.show-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
}
.show-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #fff;
  border-left: 1.8px solid #fff;
  transform: rotate(45deg);
}
.show-nav-title {
  color: #fff;
  font-size: 17px;
  font-weight: 800;
}
.show-nav-right {
  margin-left: auto;
}
.show-pill-btn {
  display: inline-flex;
  align-items: center;
  height: 29px;
  margin: 0;
  padding: 0 11px;
  border: 1px solid rgba(247, 210, 144, 0.48);
  border-radius: 999px;
  background: rgba(247, 210, 144, 0.16);
  color: #fde3ae;
  font-size: 11px;
  font-weight: 700;
}

.show-hero-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 16px 0;
}
.show-kicker {
  color: rgba(246, 209, 138, 0.9);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 1.6px;
}
.show-sub {
  color: rgba(239, 232, 255, 0.88);
  font-size: 12px;
}

.show-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 14px 0;
}
.show-search-box {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 4px 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
}
.show-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  color: #261d3d;
  font-size: 12.5px;
}
.show-clear {
  margin: 0;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #8c82a3;
  font-size: 12px;
}
.show-search-btn {
  height: 28px;
  margin: 0;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: #533194;
  color: #fff;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 28px;
}

.show-tabs-scroll {
  width: 100%;
  margin-top: 11px;
}
.show-tabs {
  display: flex;
  gap: 8px;
  padding: 0 14px;
}
.show-tab {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  margin: 0;
  padding: 4px 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(242, 236, 255, 0.88);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}
.show-tab::after { border: 0; }
.show-tab.active {
  border-color: #f8d487;
  background: linear-gradient(135deg, #fbe2a4 0%, #eab95c 100%);
  color: #281906;
  font-weight: 800;
}
.show-tab-icon {
  font-size: 12px;
}

.show-body {
  padding: 14px 14px 0;
}
.show-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 58px 20px;
  text-align: center;
}
.show-empty-icon { font-size: 36px; }
.show-empty-title { color: #2b2142; font-size: 15px; font-weight: 750; }
.show-empty-sub { color: #7e7594; font-size: 12px; }

.poster-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.poster-card {
  display: flex;
  align-items: stretch;
  gap: 12px;
  width: 100%;
  margin: 0;
  padding: 11px;
  border: 1px solid #eae6f5;
  border-radius: 18px;
  background: #ffffff;
  text-align: left;
  box-shadow: 0 10px 24px -18px rgba(45, 26, 86, 0.28);
}
.poster-card::after { border: 0; }

.poster-media {
  position: relative;
  flex: none;
  width: 104px;
  height: 142px;
  overflow: hidden;
  border-radius: 12px;
  background: linear-gradient(145deg, #372364 0%, #583696 100%);
}
.poster-img {
  display: block;
  width: 100%;
  height: 100%;
}
.poster-fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #f9e1a8;
}
.poster-fallback-icon { font-size: 28px; }
.poster-fallback-text { font-size: 11px; font-weight: 700; }
.poster-type-tag {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(25, 14, 48, 0.78);
  color: #fde3a4;
  font-size: 9.5px;
  font-weight: 750;
}
.poster-status {
  position: absolute;
  right: 6px;
  bottom: 6px;
  padding: 2px 6px;
  border-radius: 6px;
  background: rgba(34, 134, 82, 0.9);
  color: #fff;
  font-size: 9.5px;
  font-weight: 700;
}
.poster-status.full { background: rgba(202, 108, 30, 0.92); }
.poster-status.closed,
.poster-status.ended { background: rgba(94, 88, 112, 0.88); }

.poster-info {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.poster-title {
  display: -webkit-box;
  overflow: hidden;
  color: #1e1630;
  font-size: 15px;
  font-weight: 800;
  line-height: 1.35;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.poster-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.poster-meta-line,
.poster-org {
  overflow: hidden;
  color: #6b6380;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.poster-org {
  color: #8a829e;
}
.poster-roles {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}
.role-chip {
  padding: 1px 7px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 700;
}
.role-chip.contestant {
  background: #f3ecff;
  color: #5b31a8;
}
.role-chip.spectator {
  background: #ebf7f0;
  color: #1f7349;
}
.role-chip.joined {
  background: #fff3d6;
  color: #a6620c;
}

.poster-foot {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 4px;
}
.poster-price-col {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.poster-price {
  color: #d13d2e;
  font-size: 17px;
  font-weight: 850;
}
.poster-price.free {
  color: #1f7c4b;
  font-size: 13.5px;
}
.poster-seats {
  color: #877f9c;
  font-size: 10.5px;
}
.poster-buy-btn {
  flex: none;
  padding: 5px 12px;
  border-radius: 999px;
  background: linear-gradient(135deg, #5d35a8 0%, #3d2178 100%);
  color: #fff;
  font-size: 11px;
  font-weight: 750;
}

.show-publish-fab {
  position: fixed;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  transform: translateX(-50%);
  z-index: 60;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  margin: 0;
  padding: 8px 22px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #4b2b8a 0%, #2e1959 100%);
  color: #fde6b4;
  font-size: 13.5px;
  font-weight: 750;
  box-shadow: 0 10px 24px -8px rgba(42, 23, 82, 0.55);
}
.show-publish-fab::after { border: 0; }
.show-publish-plus { font-size: 17px; font-weight: 700; line-height: 1; }
</style>
