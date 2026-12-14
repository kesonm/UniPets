<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'
import {
  activityImage,
  activityStatusLabels,
  allowedSpeciesLabels,
  formatActivityFee,
  formatActivityRange,
  listActivities,
  petPolicyLabels,
  type OfflineActivity,
} from '../../lib/activities'
import { go } from '../../lib/client'
import { browseDistrict, openMapPicker, saveBrowseLocation, selectedLocation } from '../../lib/location'
import { pageLoad } from '../../lib/page'
import { useMenuLayout } from '../../lib/tab-page'
import BrowseLocation from '../../components/BrowseLocation.vue'

const layout = useMenuLayout()
const input = ref('')
const query = ref('')
const nearest = ref(false)
const activities = ref<OfflineActivity[]>([])
let seq = 0

const { loading, error, refresh } = pageLoad(async () => {
  const current = ++seq
  const district = browseDistrict.value?.id
  const res = await listActivities({
    district,
    origin: nearest.value ? selectedLocation.value?.coordinates : undefined,
    q: query.value || undefined,
  })
  if (current !== seq) return
  activities.value = res.activities
})

const openCount = computed(() => activities.value.filter(a => a.status === 'open').length)

function back() {
  uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/home/index' }) })
}

async function sortByDistance() {
  if (!nearest.value && !selectedLocation.value) {
    await openMapPicker(saveBrowseLocation)
    if (!selectedLocation.value) return
  }
  nearest.value = !nearest.value
  void refresh()
}
function changeLocation() {
  if (!selectedLocation.value) nearest.value = false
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

function openDetail(item: OfflineActivity) {
  go('activity-detail', { id: item.id })
}

const share = publicShare('activities', () => ({title:'活动交友'}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="act-page" :style="layout">
    <view class="act-header">
      <view class="act-nav">
        <button class="act-back" aria-label="返回" @tap="back">
          <view class="act-chevron" />
        </button>
        <text class="act-nav-title">活动交友</text>
        <TimelineShare inline tone="glass" />
        <button class="act-mine-btn" @tap="go('activity')">
          <text>我的报名 ›</text>
        </button>
      </view>

      <view class="act-hero-copy">
        <text class="act-sub">
          {{ openCount ? `当前 ${openCount} 场同城活动火热报名中` : '认证机构发起 · 携宠见面 · 扫码核销入场' }}
        </text>
      </view>

      <view class="meet-tools">
        <button :class="{selected:nearest}" @tap="sortByDistance">{{ nearest ? '距离优先 · 已选' : '按距离排序' }}</button>
        <button @tap="go('meetups')">组局拼玩 ›</button>
        <button @tap="go('social')">宠友匹配 ›</button>
      </view>
      <view class="act-search-row">
        <view class="act-search-box">
          <input
            v-model="input"
            class="act-search-input"
            confirm-type="search"
            placeholder="搜索活动标题、场地或主办机构"
            placeholder-style="color: #8a9586;"
            @confirm="submitSearch"
          />
          <button v-if="input" class="act-clear-btn" @tap="clearSearch">✕</button>
          <button class="act-search-btn" @tap="submitSearch">搜索</button>
        </view>
        <BrowseLocation @change="changeLocation" />
      </view>
    </view>


    <view v-if="loading" class="act-state">
      <text class="act-state-text">正在查找同城线下活动…</text>
    </view>
    <view v-else-if="error" class="act-state">
      <text class="act-state-error">{{ error }}</text>
      <button class="act-retry" @tap="refresh">重试</button>
    </view>
    <view v-else-if="!activities.length" class="act-empty">
      <text class="act-empty-title">当前地区暂无线下活动</text>
      <text class="act-empty-sub">切换右上角城市为「全国」，或稍后再来看看</text>
    </view>

    <view v-else class="act-list">
      <button v-for="item in activities" :key="item.id" class="act-card" @tap="openDetail(item)">
        <view class="act-media">
          <image v-if="item.imageCount" class="act-cover" :src="activityImage(item.id, 1)" mode="aspectFill" lazy-load />
          <view v-else class="act-cover act-cover-empty">🐾</view>
          <text class="act-status-pill" :class="item.status">{{ activityStatusLabels[item.status] }}</text>
          <text v-if="item.mySignup" class="act-joined-pill">✦ 已报名</text>
          <text class="act-policy-pill">
            {{ petPolicyLabels[item.petPolicy] }}
            <template v-if="item.petPolicy !== 'none' && item.allowedSpecies !== 'all'">
              · {{ allowedSpeciesLabels[item.allowedSpecies] }}
            </template>
          </text>
        </view>

        <view class="act-body">
          <view class="act-org-row">
            <text class="act-org-badge">认证机构</text>
            <text class="act-org-name">{{ item.provider }}</text>
            <text v-if="item.cityName" class="act-city">{{ item.cityName }}</text>
          </view>

          <text class="act-title">{{ item.title }}</text>

          <view class="act-meta">
            <text class="act-meta-line">🕒 {{ formatActivityRange(item.startsAt, item.endsAt) }}</text>
            <text class="act-meta-line">📍 {{ item.venue }}{{ item.distanceMeters != null ? ' · '+(item.distanceMeters/1000).toFixed(1)+' km' : '' }}</text>
          </view>

          <view class="act-foot">
            <view class="act-price-wrap">
              <text class="act-price" :class="{ free: !item.priceCents }">{{ formatActivityFee(item.priceCents) }}</text>
              <text class="act-seats">
                {{ item.remainingSeats > 0 ? `余 ${item.remainingSeats} 席` : '已报满' }}
              </text>
            </view>
            <text class="act-cta">
              {{ item.mySignup ? '查看入场码 ›' : item.status === 'open' ? '立即报名 ›' : '查看详情 ›' }}
            </text>
          </view>
        </view>
      </button>
    </view>
  </view>
</template>

<style scoped>
.meet-tools{display:flex;gap:8px;padding:8px 14px}.meet-tools button{margin:0;padding:5px 12px;border-radius:16px;background:#e6f1db;color:#304f2a;font-size:12px}.meet-tools .selected{background:#f9dd96}
.act-page {
  min-height: 100vh;
  padding-bottom: 36px;
  background: #f5f7f1;
  color: #21301e;
}

.act-header {
  padding-bottom: 14px;
  border-radius: 0 0 22px 22px;
  background: linear-gradient(160deg, #2d4c26 0%, #3d6234 100%);
  color: #f8faf4;
  box-shadow: 0 10px 24px -14px rgba(30, 52, 24, 0.4);
}
.act-nav {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 12px) 0 14px;
}
.act-back {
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
.act-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #fff;
  border-left: 1.8px solid #fff;
  transform: rotate(45deg);
}
.act-nav-title {
  color: #fff;
  font-size: 17px;
  font-weight: 750;
}
.act-mine-btn {
  display: inline-flex;
  align-items: center;
  height: 29px;
  margin: 0 0 0 auto;
  padding: 0 11px;
  border: 1px solid rgba(206, 232, 174, 0.45);
  border-radius: 999px;
  background: rgba(206, 232, 174, 0.16);
  color: #e9f6d7;
  font-size: 11px;
  font-weight: 650;
}
.act-hero-copy {
  padding: 8px 16px 0;
}
.act-sub {
  color: rgba(235, 244, 226, 0.88);
  font-size: 12px;
}

.act-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px 0;
}
.act-search-box {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 4px 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
}
.act-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: #21301e;
  font-size: 12.5px;
}
.act-clear-btn {
  margin: 0;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #8a9586;
  font-size: 12px;
}
.act-search-btn {
  height: 28px;
  margin: 0;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: #35542b;
  color: #fff;
  font-size: 11.5px;
  font-weight: 650;
  line-height: 28px;
}

.act-state,
.act-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 60px 20px;
}
.act-state-text,
.act-empty-sub {
  color: #7c8778;
  font-size: 12.5px;
}
.act-empty-title {
  color: #2c3c28;
  font-size: 15px;
  font-weight: 700;
}
.act-state-error {
  color: #b44332;
  font-size: 13px;
}
.act-retry {
  padding: 7px 18px;
  border: 0;
  border-radius: 999px;
  background: #35542b;
  color: #fff;
  font-size: 12px;
}

.act-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 14px 0;
}
.act-card {
  display: flex;
  flex-direction: column;
  width: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid #e1e9d8;
  border-radius: 18px;
  background: #fff;
  text-align: left;
  box-shadow: 0 10px 24px -18px rgba(34, 56, 28, 0.22);
}
.act-media {
  position: relative;
  width: 100%;
  height: 156px;
  background: #e9efe1;
}
.act-cover {
  display: block;
  width: 100%;
  height: 100%;
}
.act-cover-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36px;
}
.act-status-pill {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  color: #fff;
}
.act-status-pill.open { background: rgba(34, 128, 76, 0.92); }
.act-status-pill.full { background: rgba(196, 108, 32, 0.92); }
.act-status-pill.closed,
.act-status-pill.ended { background: rgba(92, 102, 92, 0.85); }
.act-joined-pill {
  position: absolute;
  top: 10px;
  right: 10px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(35, 58, 28, 0.9);
  color: #d8f0b7;
  font-size: 10.5px;
  font-weight: 700;
}
.act-policy-pill {
  position: absolute;
  bottom: 10px;
  left: 10px;
  padding: 3px 9px;
  border-radius: 8px;
  background: rgba(20, 34, 18, 0.72);
  color: #f6faf2;
  font-size: 10.5px;
  font-weight: 600;
}

.act-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 13px 14px 14px;
}
.act-org-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.act-org-badge {
  padding: 1px 6px;
  border-radius: 4px;
  background: #eaf3e0;
  color: #35542b;
  font-size: 10px;
  font-weight: 700;
}
.act-org-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: #556451;
  font-size: 12px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.act-city {
  color: #7d8979;
  font-size: 11px;
}
.act-title {
  color: #1f2d1c;
  font-size: 16px;
  font-weight: 800;
  line-height: 1.38;
}
.act-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.act-meta-line {
  overflow: hidden;
  color: #63705f;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.act-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 9px;
  border-top: 1px dashed #e7ede0;
}
.act-price-wrap {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.act-price {
  color: #b8531b;
  font-size: 17px;
  font-weight: 850;
}
.act-price.free {
  color: #217a49;
  font-size: 13.5px;
}
.act-seats {
  color: #7f8b7b;
  font-size: 11.5px;
}
.act-cta {
  padding: 5px 12px;
  border-radius: 999px;
  background: #2f4b25;
  color: #f3f9eb;
  font-size: 11.5px;
  font-weight: 700;
}
</style>
