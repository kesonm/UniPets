<script setup lang="ts">
import { ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import type { Listing, StorySummary } from '../../../../src/h5/business'
import type { ServicePost } from '../../../../src/h5/types'
import { homeEntries, homeSearchKinds } from '../../../../src/h5/home'
import {
  activityImage,
  activityStatusLabels,
  formatActivityFee,
  formatActivityRange,
  listActivities,
  petPolicyLabels,
  type OfflineActivity,
} from '../../lib/activities'
import { money } from '../../lib/cart'
import { api, go, message, servicePostImage } from '../../lib/client'
import { locateIfAuthorized, locatingDistrict } from '../../lib/district'
import {
  educationStageMeta,
  educationTaskCover,
  formatTuition,
  listEducationTasks,
  type EducationTask,
} from '../../lib/education'
import { browseDistrict, openMapPicker, refreshBrowseDistrict, saveBrowseLocation, selectedLocation } from '../../lib/location'
import { useTabPage } from '../../lib/tab-page'
import FeedSection from '../../components/FeedSection.vue'
import ShopShelf from '../../components/ShopShelf.vue'
import UiIcon from '../../components/UiIcon.vue'

const entries = homeEntries.map(entry => {
  if (entry.id === 'friends') return { id: 'stories', label: '宠物创作', tone: entry.tone } as const
  if (entry.id === 'stories') return { id: 'jobs', label: '宠物人才就业', tone: entry.tone } as const
  return entry
})
type Destination = (typeof entries)[number]['id'] | 'activities'
type SearchKind = (typeof homeSearchKinds)[number]['id']

const tabLayout = useTabPage('pages/home/index')
const active = ref(false)
const actSlide = ref(0)
const eduSlide = ref(0)
const svcSlide = ref(0)

const bannerActivities = ref<OfflineActivity[]>([])
const bannerEducation = ref<EducationTask[]>([])
const bannerServices = ref<ServicePost[]>([])
let bannerReq = 0

const queryInput = ref('')
const query = ref('')
const kind = ref<SearchKind>('shop')
const listings = ref<Listing[]>([])
const services = ref<ServicePost[]>([])
const stories = ref<StorySummary[]>([])
const loading = ref(false)
const error = ref('')
const retry = ref(0)

let checkedLocation = false
onShow(() => {
  active.value = true
  if (checkedLocation) return
  checkedLocation = true
  if (selectedLocation.value === undefined) void locateIfAuthorized()
  else void refreshBrowseDistrict()
})
onHide(() => { active.value = false })

async function loadHomeBanners(area?: string) {
  const current = ++bannerReq
  const [actRes, eduRes, svcRes] = await Promise.all([
    listActivities({ district: area }).catch(() => ({ activities: [] as OfflineActivity[] })),
    listEducationTasks().catch(() => ({ tasks: [] as EducationTask[], earnedBadges: [] })),
    api<{ posts: ServicePost[] }>(
      '/h5/catalog/service-posts' + (area ? '?district=' + encodeURIComponent(area) : ''),
    ).catch(() => ({ posts: [] as ServicePost[] })),
  ])
  if (current !== bannerReq) return

  let acts = actRes.activities
  if (!acts.length && area) {
    const fallback = await listActivities().catch(() => ({ activities: [] as OfflineActivity[] }))
    if (current !== bannerReq) return
    acts = fallback.activities
  }
  bannerActivities.value = acts.slice(0, 6)
  if (actSlide.value >= bannerActivities.value.length) actSlide.value = 0

  bannerEducation.value = eduRes.tasks.slice(0, 6)
  if (eduSlide.value >= bannerEducation.value.length) eduSlide.value = 0

  let svcs = svcRes.posts
  if (!svcs.length && area) {
    const fallback = await api<{ posts: ServicePost[] }>('/h5/catalog/service-posts').catch(() => ({ posts: [] as ServicePost[] }))
    if (current !== bannerReq) return
    svcs = fallback.posts
  }
  bannerServices.value = svcs.slice(0, 6)
  if (svcSlide.value >= bannerServices.value.length) svcSlide.value = 0
}

watch(
  [active, () => browseDistrict.value?.id],
  ([isActive, area]) => {
    if (!isActive) return
    void loadHomeBanners(area)
  },
  { immediate: true },
)

function openEntry(id: Destination) {
  if (
    id === 'stories' ||
    id === 'jobs' ||
    id === 'immortality' ||
    id === 'services' ||
    id === 'travel' ||
    id === 'charity' ||
    id === 'education' ||
    id === 'activities'
  ) {
    go(id)
  } else {
    go('directory', { module: id })
  }
}

function chooseHomeLocation() {
  return openMapPicker(saveBrowseLocation, selectedLocation.value)
}

async function search() {
  const number = queryInput.value.trim().toUpperCase()
  if (/^MD[0-9]{8,18}$/.test(number)) {
    try {
      const {store} = await api<{store:{id:string}}>('/h5/catalog/stores/number/'+number)
      go('storefront',{id:store.id})
    } catch (error) { uni.showToast({title:message(error), icon:'none'}) }
    return
  }
  query.value = queryInput.value.trim()
  kind.value = 'shop'
}

function clearSearch() {
  queryInput.value = ''
  query.value = ''
}

watch([query, kind, () => browseDistrict.value?.id, retry], async ([term, target, area], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  listings.value = []
  stories.value = []
  services.value = []
  error.value = ''
  loading.value = false
  if (!term || target === 'feed') return
  loading.value = true
  const q = '?q=' + encodeURIComponent(term)
  try {
    if (target === 'stories') {
      const result = await api<{ stories: StorySummary[] }>('/h5/stories' + q)
      if (current) stories.value = result.stories
    } else if (target === 'services') {
      const result = await api<{ posts: ServicePost[] }>('/h5/catalog/service-posts' + q + (area ? '&district=' + encodeURIComponent(area) : ''))
      if (current) services.value = result.posts
    } else {
      const result = await api<{ listings: Listing[] }>('/h5/catalog?kind=product' + (area ? '&district=' + encodeURIComponent(area) : ''))
      if (current) listings.value = result.listings
    }
  } catch (cause) {
    if (current) error.value = message(cause)
  } finally {
    if (current) loading.value = false
  }
})
</script>

<template>
  <view class="market-home tab-screen" :style="tabLayout">
    <view class="market-top">
      <view class="tab-leading market-controls">
        <button id="home-location" class="market-location" :aria-label="'地图选位置 ' + (browseDistrict?.name || '')" @tap="chooseHomeLocation">
          <UiIcon name="location" :size="13" />
          <text>{{ locatingDistrict ? '定位中' : browseDistrict?.name || '定位' }}</text>
        </button>
        <view class="market-search">
          <UiIcon name="search" :size="15" />
          <input v-model="queryInput" :always-embed="true" maxlength="60" placeholder="服务、商品、动态" confirm-type="search" aria-label="搜索服务、商品或动态" @confirm="search" />
          <button @tap="search">搜索</button>
        </view>
      </view>
    </view>

    <template v-if="!query">
      <!-- 9 宫格 3D 图标入口 -->
      <view class="market-entrances-wrap">
        <view class="market-entrances" aria-label="宠物服务入口">
          <button v-for="entry in entries" :key="entry.id" :id="'entry-' + entry.id" class="market-entry" @tap="openEntry(entry.id)">
            <view class="market-entry-icon">
              <image class="market-entry-art" :src="'/static/icons/home-grid-' + entry.id + '.jpg'" mode="aspectFit" aria-hidden="true" />
            </view>
            <text class="market-entry-label">{{ entry.label }}</text>
          </button>
        </view>
      </view>

      <!-- 三行精选 Banner（每行右上角均带「更多 ›」） -->
      <view class="home-banners">
        <!-- 第 1 行 Banner：同城线下活动（3D 居中景深全图轮播） -->
        <view class="banner-block">
          <view class="banner-head">
            <view class="banner-head-left">
              <view class="banner-bar forest" />
              <text class="banner-title">同城线下活动</text>
              <text class="banner-sub">携宠见面 · 扫码核销</text>
            </view>
            <button class="banner-more" @tap="go('activities')">
              <text>更多</text>
              <text class="banner-more-arrow">›</text>
            </button>
          </view>

          <swiper
            v-if="bannerActivities.length"
            class="act-banner-swiper"
            :current="Math.min(actSlide, bannerActivities.length - 1)"
            :autoplay="active && bannerActivities.length > 1"
            :interval="5000"
            :duration="480"
            :circular="bannerActivities.length > 1"
            previous-margin="20px"
            next-margin="20px"
            @change="actSlide = $event.detail.current"
          >
            <swiper-item v-for="(act, idx) in bannerActivities" :key="act.id" class="act-slide-item">
              <view
                class="act-banner-card"
                :class="actSlide === idx ? 'is-active' : 'is-side'"
                @tap="go('activity-detail', { id: act.id })"
              >
                <image v-if="act.imageCount" class="act-bg" :src="activityImage(act.id, 1)" mode="aspectFill" lazy-load />
                <view v-else class="act-bg act-bg-fallback" />
                <view class="act-veil" />
                <view class="act-overlay">
                  <view class="act-top">
                    <text class="act-pill status">{{ activityStatusLabels[act.status] }} · {{ petPolicyLabels[act.petPolicy] }}</text>
                    <text class="act-pill fee">{{ formatActivityFee(act.priceCents) }}</text>
                  </view>
                  <view class="act-bottom">
                    <text class="act-card-title">{{ act.title }}</text>
                    <view class="act-meta-row">
                      <text class="act-meta-txt">{{ formatActivityRange(act.startsAt, act.endsAt) }} · {{ act.provider }}</text>
                      <text class="act-seats-txt">余 {{ act.remainingSeats }} 席</text>
                    </view>
                  </view>
                </view>
              </view>
            </swiper-item>
          </swiper>
          <button v-else class="banner-fallback forest" @tap="go('activities')">
            <text class="fb-title">探索同城线下宠友活动</text>
            <text class="fb-sub">认证机构发起 · 查看近期聚会与领养日 ›</text>
          </button>
        </view>

        <!-- 第 2 行 Banner：宠物升学与培训（学院墨蓝烫金横幅轮播） -->
        <view class="banner-block">
          <view class="banner-head">
            <view class="banner-head-left">
              <view class="banner-bar navy" />
              <text class="banner-title">宠物升学与培训</text>
              <text class="banner-sub">报名解锁任务 · 结业颁证</text>
            </view>
            <button class="banner-more" @tap="go('education')">
              <text>更多</text>
              <text class="banner-more-arrow">›</text>
            </button>
          </view>

          <swiper
            v-if="bannerEducation.length"
            class="edu-banner-swiper"
            :current="Math.min(eduSlide, bannerEducation.length - 1)"
            :circular="bannerEducation.length > 2"
            :duration="420"
            previous-margin="14px"
            next-margin="42px"
            @change="eduSlide = $event.detail.current"
          >
            <swiper-item v-for="(task, idx) in bannerEducation" :key="task.id" class="edu-slide-item">
              <view
                class="edu-banner-card"
                :class="eduSlide === idx ? 'is-active' : 'is-side'"
                @tap="go('education-task', { id: task.id })"
              >
                <view class="edu-media">
                  <image v-if="task.hasCover" class="edu-img" :src="educationTaskCover(task.id)" mode="aspectFill" lazy-load />
                  <view v-else class="edu-img edu-img-empty">🎓</view>
                  <text class="edu-stage-tag">{{ educationStageMeta[task.stage]?.label }}</text>
                </view>
                <view class="edu-copy">
                  <text class="edu-org">{{ task.provider }} · {{ task.durationLabel }}</text>
                  <text class="edu-card-title">{{ task.title }}</text>
                  <text class="edu-cert">{{ task.certificateTitle }}</text>
                  <view class="edu-foot">
                    <text class="edu-price">{{ formatTuition(task.priceCents) }}</text>
                    <text class="edu-cta">看大纲报名 ›</text>
                  </view>
                </view>
              </view>
            </swiper-item>
          </swiper>
          <button v-else class="banner-fallback navy" @tap="go('education')">
            <text class="fb-title">宠物升学与主人培训课程</text>
            <text class="fb-sub">启蒙幼教 → 行为小学 → 技能进阶 · 点此选课 ›</text>
          </button>
        </view>

        <!-- 第 3 行 Banner：门店精选服务（暖奶油质感横幅轮播） -->
        <view class="banner-block">
          <view class="banner-head">
            <view class="banner-head-left">
              <view class="banner-bar warm" />
              <text class="banner-title">门店精选服务</text>
              <text class="banner-sub">洗护美容 · 上门喂养 · 寄养摄影</text>
            </view>
            <button class="banner-more" @tap="go('services')">
              <text>更多</text>
              <text class="banner-more-arrow">›</text>
            </button>
          </view>

          <swiper
            v-if="bannerServices.length"
            class="svc-banner-swiper"
            :current="Math.min(svcSlide, bannerServices.length - 1)"
            :circular="bannerServices.length > 2"
            :duration="420"
            previous-margin="14px"
            next-margin="48px"
            @change="svcSlide = $event.detail.current"
          >
            <swiper-item v-for="(svc, idx) in bannerServices" :key="svc.id" class="svc-slide-item">
              <view
                class="svc-banner-card"
                :class="svcSlide === idx ? 'is-active' : 'is-side'"
                @tap="go('services', { id: svc.id })"
              >
                <image v-if="svc.imageCount" class="svc-img" :src="servicePostImage(svc.id, 1)" mode="aspectFill" lazy-load />
                <view v-else class="svc-img svc-img-empty">✨</view>
                <view class="svc-copy">
                  <view class="svc-top">
                    <text class="svc-cat">{{ svc.categoryLabel || '到店/上门服务' }}</text>
                    <text class="svc-org">{{ svc.provider }}</text>
                  </view>
                  <text class="svc-card-title">{{ svc.title }}</text>
                  <view class="svc-foot">
                    <text v-if="svc.priceCents !== null" class="svc-price">{{ money(svc.priceCents).replace(/\.00$/, '') }}</text>
                    <text v-else class="svc-price consult">到店咨询</text>
                    <text class="svc-cta">预约详情 ›</text>
                  </view>
                </view>
              </view>
            </swiper-item>
          </swiper>
          <button v-else class="banner-fallback warm" @tap="go('services')">
            <text class="fb-title">同城实名宠物门店服务</text>
            <text class="fb-sub">洗护 SPA · 上门喂猫 · 精致寄养 · 立即浏览 ›</text>
          </button>
        </view>
      </view>
    </template>

    <view v-else class="market-search-tabs">
      <view class="chips">
        <button v-for="item in homeSearchKinds" :key="item.id" :class="['chip', { active: kind === item.id }]" @tap="kind = item.id">
          {{ item.name }}
        </button>
      </view>
      <button class="text-button" @tap="clearSearch">返回首页</button>
    </view>

    <view v-if="query && kind === 'feed'" class="market-content">
      <FeedSection :active="active" :query="query" />
    </view>
    <view v-else-if="query" class="market-content">
      <view v-if="error || loading" class="card empty-card" role="status">
        <text>{{ error || '正在搜索…' }}</text>
        <button v-if="error" class="text-button" @tap="retry++">重试</button>
      </view>
      <template v-else-if="kind === 'stories'">
        <button v-for="story in stories" :key="story.id" class="card market-result" @tap="go('stories', { id: story.id })">
          <text class="heading">{{ story.title }}</text>
          <text class="sub">{{ story.author }} · {{ story.sceneCount }} 幕</text>
        </button>
        <view v-if="!stories.length" class="card empty-card">没有找到相关创作</view>
      </template>
      <template v-else-if="kind === 'services'">
        <button v-for="post in services" :key="post.id" class="card market-result" @tap="go('services', { id: post.id })">
          <text class="heading">{{ post.title }}</text>
          <text class="sub">{{ post.provider }} · {{ post.categoryLabel }}</text>
        </button>
        <view v-if="!services.length" class="card empty-card">没有找到相关服务</view>
      </template>
      <ShopShelf v-else :listings="listings" :query="query" />
    </view>
  </view>
</template>

<style scoped>
.market-home { max-width: 500px; min-height: 100vh; margin: auto; }
.market-top {
  padding: var(--tab-start, 10px) 14px 4px;
  background: var(--accent-header);
}
.market-controls { display: flex; align-items: center; gap: 6px; }
.market-search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: 36px;
  padding: 2px 4px 2px 10px;
  border-radius: 22px;
  background: var(--paper);
}
.market-search input {
  flex: 1;
  min-width: 0;
  height: 28px;
  min-height: 28px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  font-size: 12px;
}
.market-search button {
  flex: none;
  padding: 5px 8px;
  border: 0;
  border-radius: 20px;
  background: var(--accent-strong);
  color: var(--paper);
  font-size: 12px;
}
.market-location {
  display: flex;
  flex: none;
  align-items: center;
  gap: 3px;
  min-height: 36px;
  max-width: 92px;
  padding: 5px 7px;
  border: 0;
  border-radius: 22px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
}
.market-location text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 350px) {
  .market-controls { gap: 4px; }
  .market-search { gap: 4px; padding-left: 7px; }
  .market-search input { font-size: 11px; }
  .market-search button { padding-inline: 6px; }
}
.market-entrances-wrap { padding: 8px 14px 0; background: linear-gradient(var(--accent-header), var(--accent-soft) 39px, var(--canvas) 115px); }
.market-entrances {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 4px;
  padding: 14px 8px 13px;
  border: 1px solid rgba(215, 226, 205, 0.85);
  border-radius: 20px;
  background: #fff;
  box-shadow: 0 10px 26px -18px rgba(36, 58, 28, 0.18);
}
.market-entry {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 2px 0;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: #263123;
  font-size: 11.5px;
  font-weight: 650;
  line-height: 1.35;
  transition: transform 0.16s ease;
}
.market-entry:active { transform: scale(0.94); }
.market-entry-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
}
.market-entry-art { display: block; width: 52px; height: 52px; }
.market-entry-label { letter-spacing: 0.15px; }

/* 三行精选 Banner 公共抬头（右上角统一「更多 ›」） */
.home-banners {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 14px;
}
.banner-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.banner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 14px;
}
.banner-head-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.banner-bar {
  flex: none;
  width: 4px;
  height: 15px;
  border-radius: 999px;
}
.banner-bar.forest { background: linear-gradient(180deg, #2d5526, #87b563); }
.banner-bar.navy { background: linear-gradient(180deg, #1b3154, #d8a336); }
.banner-bar.warm { background: linear-gradient(180deg, #b86a27, #e8b06d); }
.banner-title {
  color: #1f2e1c;
  font-size: 15.5px;
  font-weight: 800;
  white-space: nowrap;
}
.banner-sub {
  overflow: hidden;
  color: #7d8979;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.banner-more {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 24px;
  margin: 0;
  padding: 0 9px;
  border: 1px solid #d9e3d0;
  border-radius: 999px;
  background: #fff;
  color: #465b40;
  font-size: 11px;
  font-weight: 650;
}
.banner-more::after { border: 0; }
.banner-more-arrow { font-size: 13px; line-height: 1; }

/* 行 1：同城线下活动 3D 居中景深 Banner */
.act-banner-swiper { height: 186px; }
.act-slide-item {
  display: flex;
  align-items: center;
  padding: 2px 5px 14px;
  box-sizing: border-box;
}
.act-banner-card {
  position: relative;
  width: 100%;
  height: 168px;
  overflow: hidden;
  border-radius: 20px;
  background: #22381d;
  transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.34s ease, box-shadow 0.34s ease;
}
.act-banner-card.is-active {
  transform: scale(1);
  opacity: 1;
  box-shadow: 0 14px 26px -14px rgba(26, 48, 22, 0.42);
}
.act-banner-card.is-side {
  transform: scale(0.92);
  opacity: 0.76;
}
.act-bg, .act-veil { position: absolute; inset: 0; width: 100%; height: 100%; }
.act-bg-fallback { background: linear-gradient(135deg, #2d4d26, #4b743f); }
.act-veil { background: linear-gradient(180deg, rgba(16, 28, 14, 0.24) 0%, rgba(16, 28, 14, 0.14) 38%, rgba(15, 27, 13, 0.84) 100%); }
.act-overlay {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  padding: 12px 14px;
  box-sizing: border-box;
}
.act-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.act-pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
}
.act-pill.status {
  background: rgba(24, 44, 20, 0.72);
  color: #e4f5d0;
  backdrop-filter: blur(6px);
}
.act-pill.fee {
  background: rgba(255, 255, 255, 0.94);
  color: #a95119;
}
.act-bottom {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.act-card-title {
  display: -webkit-box;
  overflow: hidden;
  color: #fff;
  font-size: 16px;
  font-weight: 800;
  line-height: 1.32;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.act-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.act-meta-txt {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: rgba(238, 246, 230, 0.88);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.act-seats-txt {
  flex: none;
  color: #d7f0b7;
  font-size: 11px;
  font-weight: 700;
}

/* 行 2：宠物升学与培训 学院墨蓝横幅 Banner */
.edu-banner-swiper { height: 146px; }
.edu-slide-item {
  padding: 2px 10px 12px 0;
  box-sizing: border-box;
}
.edu-banner-card {
  display: flex;
  align-items: stretch;
  gap: 11px;
  height: 132px;
  padding: 10px;
  overflow: hidden;
  border: 1px solid rgba(235, 196, 108, 0.34);
  border-radius: 18px;
  background: linear-gradient(145deg, #1b3154 0%, #264370 100%);
  color: #f8f5ee;
  box-sizing: border-box;
  transition: transform 0.3s ease, opacity 0.3s ease;
}
.edu-banner-card.is-active {
  transform: scale(1);
  opacity: 1;
  box-shadow: 0 12px 24px -16px rgba(20, 38, 68, 0.55);
}
.edu-banner-card.is-side {
  transform: scale(0.96);
  transform-origin: left center;
  opacity: 0.88;
}
.edu-media {
  position: relative;
  flex: none;
  width: 98px;
  height: 110px;
  overflow: hidden;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.1);
}
.edu-img { display: block; width: 100%; height: 100%; }
.edu-img-empty { display: flex; align-items: center; justify-content: center; font-size: 28px; }
.edu-stage-tag {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 2px 6px;
  border-radius: 6px;
  background: rgba(216, 163, 54, 0.92);
  color: #192b48;
  font-size: 9.5px;
  font-weight: 800;
}
.edu-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.edu-org {
  overflow: hidden;
  color: rgba(218, 228, 244, 0.84);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.edu-card-title {
  display: -webkit-box;
  overflow: hidden;
  color: #fffdf8;
  font-size: 13.5px;
  font-weight: 750;
  line-height: 1.35;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.edu-cert {
  overflow: hidden;
  color: #f6d992;
  font-size: 10.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.edu-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
}
.edu-price {
  color: #fae0a2;
  font-size: 14px;
  font-weight: 850;
}
.edu-cta {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(250, 224, 162, 0.18);
  color: #fbe5b2;
  font-size: 10.5px;
  font-weight: 700;
}

/* 行 3：门店精选服务 暖奶油沙龙横幅 Banner */
.svc-banner-swiper { height: 132px; }
.svc-slide-item {
  padding: 2px 10px 12px 0;
  box-sizing: border-box;
}
.svc-banner-card {
  display: flex;
  align-items: stretch;
  gap: 11px;
  height: 118px;
  padding: 10px;
  overflow: hidden;
  border: 1px solid #ede2d0;
  border-radius: 18px;
  background: linear-gradient(145deg, #fffdf9 0%, #faf3e8 100%);
  box-sizing: border-box;
  transition: transform 0.3s ease, opacity 0.3s ease;
}
.svc-banner-card.is-active {
  transform: scale(1);
  opacity: 1;
  box-shadow: 0 10px 22px -15px rgba(132, 84, 34, 0.28);
}
.svc-banner-card.is-side {
  transform: scale(0.96);
  transform-origin: left center;
  opacity: 0.9;
}
.svc-img {
  flex: none;
  width: 96px;
  height: 96px;
  border-radius: 12px;
  background: #f0e6d6;
}
.svc-img-empty { display: flex; align-items: center; justify-content: center; font-size: 26px; }
.svc-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.svc-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.svc-cat {
  flex: none;
  padding: 2px 7px;
  border-radius: 6px;
  background: #f3e2c8;
  color: #8c531b;
  font-size: 10px;
  font-weight: 700;
}
.svc-org {
  overflow: hidden;
  color: #8b7762;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.svc-card-title {
  display: -webkit-box;
  overflow: hidden;
  color: #362719;
  font-size: 13.5px;
  font-weight: 750;
  line-height: 1.36;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.svc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
}
.svc-price {
  color: #b8531b;
  font-size: 15px;
  font-weight: 850;
}
.svc-price.consult { font-size: 12px; color: #8c531b; }
.svc-cta {
  color: #7c4d21;
  font-size: 11px;
  font-weight: 700;
}

/* 兜底 Banner */
.banner-fallback {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin: 0 14px;
  padding: 16px;
  border: 0;
  border-radius: 18px;
  text-align: left;
}
.banner-fallback.forest { background: linear-gradient(135deg, #2d4d26, #436a39); color: #fff; }
.banner-fallback.navy { background: linear-gradient(135deg, #1b3154, #2b4a7a); color: #fff; }
.banner-fallback.warm { background: linear-gradient(135deg, #f8eee0, #f2dfc4); color: #462f1a; }
.fb-title { font-size: 15px; font-weight: 800; }
.fb-sub { font-size: 11.5px; opacity: 0.86; }

.market-content { padding: 14px 14px 0; }
.market-search-tabs { display: flex; align-items: center; justify-content: space-between; padding: 2px 14px 0; }
.market-result { display: block; width: 100%; text-align: left; }
</style>
