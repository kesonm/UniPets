<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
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
import { api, go, message, toast, user } from '../../lib/client'
import { browseDistrict, openMapPicker, saveBrowseLocation, selectedLocation } from '../../lib/location'
import { pageLoad, submitAction } from '../../lib/page'
import { openPublicationForm, useStorePublisher } from '../../lib/stores'
import { useMenuLayout } from '../../lib/tab-page'
import BrowseLocation from '../../components/BrowseLocation.vue'

type MainTab = 'activities' | 'meetups'
type Meetup = {
  id: string
  title: string
  venue: string
  host: string
  district: string
  startsAt: string
  capacity: number
  joined: number
  attending: boolean
  isOwner: boolean
  meters: number | null
}

const layout = useMenuLayout()
const activeTab = ref<MainTab>('activities')
const input = ref('')
const query = ref('')
const nearest = ref(false)
const activities = ref<OfflineActivity[]>([])
const meetups = ref<Meetup[]>([])
const activityError = ref('')
const meetupError = ref('')
let seq = 0

async function fetchMeetups() {
  const params: string[] = []
  if (browseDistrict.value) params.push('district=' + encodeURIComponent(browseDistrict.value.id))
  const point = selectedLocation.value?.coordinates
  if (nearest.value && point) params.push('lat=' + point.latitude.toFixed(3), 'lng=' + point.longitude.toFixed(3))
  const res = await api<{ items: Meetup[] }>('/h5/activities/meetups?' + params.join('&'))
  const q = query.value.toLowerCase()
  return q
    ? res.items.filter(m => m.title.toLowerCase().includes(q) || m.venue.toLowerCase().includes(q) || m.host.toLowerCase().includes(q))
    : res.items
}

const { loading, error, refresh } = pageLoad(async () => {
  const current = ++seq
  const district = browseDistrict.value?.id
  const [actRes, meetupList] = await Promise.allSettled([
    listActivities({
      district,
      origin: nearest.value ? selectedLocation.value?.coordinates : undefined,
      q: query.value || undefined,
    }),
    fetchMeetups(),
  ])
  if (current !== seq) return
  activityError.value = actRes.status === 'rejected' ? message(actRes.reason) : ''
  meetupError.value = meetupList.status === 'rejected' ? message(meetupList.reason) : ''
  activities.value = actRes.status === 'fulfilled' ? actRes.value.activities : []
  meetups.value = meetupList.status === 'fulfilled' ? meetupList.value : []
})

const activeError = computed(() => error.value || (activeTab.value === 'activities' ? activityError.value : meetupError.value))
const publisher = useStorePublisher(() => 'offlineActivity')
const openCount = computed(() => activities.value.filter(a => a.status === 'open').length)

// 顶部活动轮播 Banner：优先取带封面图的精选活动，不足时补一张拼玩交友主题卡
const banners = computed(() => {
  const featured: Array<{
    key: string
    kind: 'activity' | 'meetup'
    id: string
    badge: string
    title: string
    sub: string
    image: string
  }> = activities.value.slice(0, 3).map(a => ({
    key: a.id,
    kind: 'activity',
    id: a.id,
    badge: a.status === 'open' ? '热门同城活动' : activityStatusLabels[a.status],
    title: a.title,
    sub: `${formatActivityRange(a.startsAt, a.endsAt)} · ${a.venue}`,
    image: a.imageCount ? activityImage(a.id, 1) : '',
  }))
  featured.push({
    key: 'meetup-promo',
    kind: 'meetup',
    id: '',
    badge: '宠友拼玩局',
    title: '周末一起遛宠露营 · 附近宠友随时组局',
    sub: meetupError.value ? '拼玩加载失败，点击查看并重试' : `当前 ${meetups.value.length} 场拼玩 · 按城市与距离排序`,
    image: '',
  })
  return featured
})

const { run, busy } = submitAction()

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

function openBanner(item: (typeof banners.value)[number]) {
  if (item.kind === 'activity') go('activity-detail', { id: item.id })
  else activeTab.value = 'meetups'
}

function openDetail(item: OfflineActivity) {
  go('activity-detail', { id: item.id })
}

function toggleAttend(item: Meetup) {
  if (!user.value) {
    go('meetups', { id: item.id })
    return toast('请先登录后报名拼玩')
  }
  return run(async () => {
    try {
      await api('/h5/activities/meetups/' + item.id + '/attendance', 'PUT', { active: !item.attending })
      toast(item.attending ? '已退出拼玩' : '已加入拼玩')
    } catch (cause) {
      toast(message(cause))
    }
    // A full, cancelled or expired meetup can no longer be joined from this card.
    await refresh()
  })
}

function localTime(iso: string) {
  return new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(5, 16).replace('T', ' ')
}

const share = publicShare('activities', () => ({ title: '宠物活动交友 · 同城拼玩' }))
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
        <button class="act-mine-btn" @tap="go('activity')">
          <text>我的报名 ›</text>
        </button>
      </view>

      <view class="act-hero-copy">
        <text class="act-sub">
          {{ openCount && !meetupError ? `同城 ${openCount} 场活动 · ${meetups.length} 场宠友拼玩` : '同城携宠组局 · 按距离找附近宠友一起玩' }}
        </text>
      </view>

      <view class="act-search-row">
        <view class="act-search-box">
          <input
            v-model="input"
            class="act-search-input"
            maxlength="60"
            confirm-type="search"
            placeholder="搜索活动、拼玩主题或场地"
            placeholder-style="color: #8a9586;"
            @confirm="submitSearch"
          />
          <button v-if="input" class="act-clear-btn" @tap="clearSearch">✕</button>
          <button class="act-search-btn" @tap="submitSearch">搜索</button>
        </view>
        <BrowseLocation @change="changeLocation" />
      </view>

      <view class="meet-tools">
        <button :class="{ selected: nearest }" @tap="sortByDistance">
          {{ nearest ? '📍 距离优先 · 已开' : '📍 按距离排序' }}
        </button>
        <button v-if="publisher" id="activity-publish" @tap="openPublicationForm(publisher, 'offlineActivity')">＋ 发布活动</button>
        <button @tap="go('meetups', { compose: '1' })">＋ 发起拼玩</button>
        <button @tap="go('social')">💞 宠友匹配 ›</button>
      </view>
    </view>

    <!-- 顶部活动交友轮播 Banner -->
    <view v-if="!loading && banners.length" class="act-banner-wrap">
      <swiper class="act-banner-swiper" :indicator-dots="banners.length > 1" autoplay circular :interval="4200">
        <swiper-item v-for="b in banners" :key="b.key" class="act-banner-slide">
          <button class="act-banner-card" @tap="openBanner(b)">
            <image v-if="b.image" class="act-banner-bg" :src="b.image" mode="aspectFill" lazy-load />
            <view v-else class="act-banner-bg fallback" />
            <view class="act-banner-veil" />
            <view class="act-banner-copy">
              <text class="act-banner-badge">{{ b.badge }}</text>
              <text class="act-banner-title">{{ b.title }}</text>
              <text class="act-banner-sub">{{ b.sub }}</text>
            </view>
          </button>
        </swiper-item>
      </swiper>
    </view>

    <!-- 主视图切换：同城活动 | 宠友拼玩 -->
    <view class="act-view-tabs" role="tablist">
      <button :class="['act-view-tab', { active: activeTab === 'activities' }]" @tap="activeTab = 'activities'">
        <text>🎪 同城活动（{{ activityError ? '—' : activities.length }}）</text>
      </button>
      <button :class="['act-view-tab', { active: activeTab === 'meetups' }]" @tap="activeTab = 'meetups'">
        <text>🐾 宠友拼玩（{{ meetupError ? '—' : meetups.length }}）</text>
      </button>
    </view>

    <view v-if="loading" class="act-state">
      <text class="act-state-text">正在查找同城活动与拼玩局…</text>
    </view>
    <view v-else-if="activeError" class="act-state">
      <text class="act-state-error">{{ activeError }}</text>
      <button class="act-retry" @tap="refresh">重试</button>
    </view>

    <!-- 视图 1：门店同城活动 -->
    <template v-else-if="activeTab === 'activities'">
      <view v-if="!activities.length" class="act-empty">
        <text class="act-empty-title">当前地区暂无线下活动</text>
        <text class="act-empty-sub">切换定位为「全国」，或切换到「宠友拼玩」看看附近组局</text>
      </view>
      <view v-else class="act-list">
        <button v-for="item in activities" :key="item.id" class="act-card" @tap="openDetail(item)">
          <view class="act-media">
            <image v-if="item.imageCount" class="act-cover" :src="activityImage(item.id, 1)" mode="aspectFill" lazy-load />
            <view v-else class="act-cover act-cover-empty">🐾</view>
            <text class="act-status-pill" :class="item.status">{{ activityStatusLabels[item.status] }}</text>
            <text v-if="item.mySignup" class="act-joined-pill">✦ 已报名</text>
            <text class="act-policy-pill">
              {{ item.performanceType ? '参赛须携宠，观众不携宠' : petPolicyLabels[item.petPolicy] }}
              <template v-if="item.petPolicy !== 'none' && item.allowedSpecies !== 'all'">
                · {{ allowedSpeciesLabels[item.allowedSpecies] }}
              </template>
            </text>
          </view>

          <view class="act-body">
            <view class="act-org-row">
              <text class="act-org-badge">认证门店</text>
              <text class="act-org-name">{{ item.provider }}</text>
              <text v-if="item.cityName" class="act-city">{{ item.cityName }}</text>
            </view>

            <text class="act-title">{{ item.title }}</text>

            <view class="act-meta">
              <text class="act-meta-line">🕒 {{ formatActivityRange(item.startsAt, item.endsAt) }}</text>
              <text class="act-meta-line">📍 {{ item.venue }}{{ item.distanceMeters != null ? ' · ' + (item.distanceMeters / 1000).toFixed(1) + ' km' : '' }}</text>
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
    </template>

    <!-- 视图 2：宠友自由拼玩局 -->
    <template v-else>
      <view v-if="!meetups.length" class="act-empty">
        <text class="act-empty-title">当前地区暂无待成团拼玩</text>
        <text class="act-empty-sub">点击下方按钮发起一场周末遛狗、猫咖聚会或公园社交吧</text>
        <button class="act-retry" @tap="go('meetups', { compose: '1' })">＋ 立即发起拼玩</button>
      </view>
      <view v-else class="act-list">
        <view v-for="m in meetups" :key="m.id" class="meetup-card" @tap="go('meetups', { id: m.id })">
          <view class="meetup-top">
            <view class="meetup-host">
              <view class="meetup-avatar">{{ (m.host || '宠').slice(0, 1) }}</view>
              <text class="meetup-host-name">{{ m.host }} 发起</text>
            </view>
            <text v-if="m.meters != null" class="meetup-dist">📍 {{ (m.meters / 1000).toFixed(1) }} km</text>
            <text v-else class="meetup-dist">{{ m.district }}</text>
          </view>

          <text class="meetup-title">{{ m.title }}</text>
          <text class="meetup-meta">🕒 {{ localTime(m.startsAt) }} · 📍 {{ m.venue }}</text>

          <view class="meetup-progress-wrap">
            <view class="meetup-progress-bar">
              <view class="meetup-progress-fill" :style="{ width: Math.min(100, Math.round((m.joined / Math.max(1, m.capacity)) * 100)) + '%' }" />
            </view>
            <text class="meetup-seats">已拼 {{ m.joined }} / {{ m.capacity }} 人</text>
          </view>

          <view class="meetup-foot">
            <text class="meetup-detail-link">查看拼玩详情 ›</text>
            <button
              v-if="!m.isOwner"
              class="meetup-join-btn"
              :class="{ joined: m.attending }"
              :disabled="busy || (!m.attending && m.joined >= m.capacity) || Date.parse(m.startsAt) <= Date.now()"
              @tap.stop="toggleAttend(m)"
            >
              {{ m.attending ? '退出拼玩' : m.joined >= m.capacity ? '已满员' : '一键加入拼玩' }}
            </button>
            <text v-else class="meetup-owner-tag">我发起的</text>
          </view>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.meet-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 14px 0;
}
.meet-tools button {
  margin: 0;
  padding: 5px 12px;
  border: 0;
  border-radius: 999px;
  background: rgba(230, 241, 219, 0.92);
  color: #2b4826;
  font-size: 12px;
  font-weight: 650;
}
.meet-tools button::after { border: 0; }
.meet-tools .selected {
  background: #f9dd96;
  color: #362506;
}

.act-page {
  min-height: 100vh;
  padding-bottom: calc(36px + env(safe-area-inset-bottom));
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
.act-hero-copy { padding: 8px 16px 0; }
.act-sub { color: rgba(235, 244, 226, 0.88); font-size: 12px; }

.act-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 0;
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
  color: #21301e;
  font-size: 12.5px;
}
.act-clear-btn { margin: 0; padding: 0 4px; border: 0; background: transparent; color: #8a9586; font-size: 12px; }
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

/* 顶部轮播 Banner */
.act-banner-wrap {
  padding: 12px 14px 0;
}
.act-banner-swiper {
  width: 100%;
  height: 146px;
  border-radius: 18px;
  overflow: hidden;
  box-shadow: 0 10px 24px -14px rgba(32, 54, 26, 0.35);
}
.act-banner-slide {
  width: 100%;
  height: 100%;
}
.act-banner-card {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  text-align: left;
}
.act-banner-card::after { border: 0; }
.act-banner-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.act-banner-bg.fallback {
  background: linear-gradient(135deg, #2d5c42 0%, #50865c 60%, #7aa86a 100%);
}
.act-banner-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(16, 30, 14, 0.14) 0%, rgba(16, 30, 14, 0.78) 100%);
}
.act-banner-copy {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 4px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 14px 16px 22px;
}
.act-banner-badge {
  align-self: flex-start;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(249, 221, 150, 0.92);
  color: #312306;
  font-size: 10px;
  font-weight: 800;
}
.act-banner-title {
  overflow: hidden;
  color: #ffffff;
  font-size: 16px;
  font-weight: 800;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.act-banner-sub {
  overflow: hidden;
  color: rgba(240, 248, 236, 0.88);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 双视图切换 */
.act-view-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 12px 14px 0;
  padding: 4px;
  border: 1px solid #e1e9d8;
  border-radius: 14px;
  background: #ffffff;
}
.act-view-tab {
  min-height: 36px;
  margin: 0;
  padding: 6px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: #677564;
  font-size: 13px;
  font-weight: 650;
}
.act-view-tab::after { border: 0; }
.act-view-tab.active {
  background: #2f4e27;
  color: #f4fae9;
  font-weight: 800;
}

.act-state,
.act-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 54px 20px;
  text-align: center;
}
.act-state-text,
.act-empty-sub { color: #7c8778; font-size: 12.5px; }
.act-empty-title { color: #2c3c28; font-size: 15px; font-weight: 700; }
.act-state-error { color: #b44332; font-size: 13px; }
.act-retry {
  padding: 7px 18px;
  border: 0;
  border-radius: 999px;
  background: #35542b;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}

.act-list {
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding: 12px 14px 0;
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
.act-media { position: relative; width: 100%; height: 156px; background: #e9efe1; }
.act-cover { display: block; width: 100%; height: 100%; }
.act-cover-empty { display: flex; align-items: center; justify-content: center; font-size: 36px; }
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

.act-body { display: flex; flex-direction: column; gap: 8px; padding: 13px 14px 14px; }
.act-org-row { display: flex; align-items: center; gap: 6px; }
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
.act-city { color: #7d8979; font-size: 11px; }
.act-title { color: #1f2d1c; font-size: 16px; font-weight: 800; line-height: 1.38; }
.act-meta { display: flex; flex-direction: column; gap: 3px; }
.act-meta-line { overflow: hidden; color: #63705f; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.act-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 9px;
  border-top: 1px dashed #e7ede0;
}
.act-price-wrap { display: flex; align-items: baseline; gap: 8px; }
.act-price { color: #b8531b; font-size: 17px; font-weight: 850; }
.act-price.free { color: #217a49; font-size: 13.5px; }
.act-seats { color: #7f8b7b; font-size: 11.5px; }
.act-cta {
  padding: 5px 12px;
  border-radius: 999px;
  background: #2f4b25;
  color: #f3f9eb;
  font-size: 11.5px;
  font-weight: 700;
}

/* 宠友拼玩卡片 */
.meetup-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid #e1e9d8;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 10px 24px -18px rgba(34, 56, 28, 0.2);
}
.meetup-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.meetup-host {
  display: flex;
  align-items: center;
  gap: 7px;
}
.meetup-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #e3f0d9;
  color: #2f5127;
  font-size: 11px;
  font-weight: 800;
}
.meetup-host-name {
  color: #4d5d49;
  font-size: 12px;
  font-weight: 650;
}
.meetup-dist {
  padding: 2px 8px;
  border-radius: 999px;
  background: #f1f6ec;
  color: #2e5930;
  font-size: 11px;
  font-weight: 700;
}
.meetup-title {
  color: #1f2e1c;
  font-size: 15.5px;
  font-weight: 800;
  line-height: 1.35;
}
.meetup-meta {
  color: #687664;
  font-size: 12px;
}
.meetup-progress-wrap {
  display: flex;
  align-items: center;
  gap: 9px;
}
.meetup-progress-bar {
  flex: 1;
  overflow: hidden;
  height: 6px;
  border-radius: 999px;
  background: #eaf0e4;
}
.meetup-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #569d49 0%, #2f6c3a 100%);
}
.meetup-seats {
  flex: none;
  color: #3c5936;
  font-size: 11.5px;
  font-weight: 700;
}
.meetup-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 8px;
  border-top: 1px dashed #e8eee1;
}
.meetup-detail-link {
  color: #6b7b67;
  font-size: 11.5px;
}
.meetup-join-btn {
  min-height: 30px;
  margin: 0;
  padding: 4px 14px;
  border: 0;
  border-radius: 999px;
  background: #2f5127;
  color: #f4fae9;
  font-size: 12px;
  font-weight: 700;
}
.meetup-join-btn::after { border: 0; }
.meetup-join-btn.joined {
  background: #edf2e8;
  color: #4f5f4c;
}
.meetup-owner-tag {
  padding: 3px 10px;
  border-radius: 999px;
  background: #fff5d6;
  color: #8c5c12;
  font-size: 11px;
  font-weight: 700;
}
</style>
