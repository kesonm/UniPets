<script setup lang="ts">
import { ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import type { Listing, StorySummary } from '../../../../src/h5/business'
import type { ServicePost } from '../../../../src/h5/types'
import { homeEntries, homeSearchKinds, homeSlides } from '../../../../src/h5/home'
import { api, go, message } from '../../lib/client'
import { homeImage } from '../../lib/home'
import { locateIfAuthorized, locatingDistrict } from '../../lib/district'
import { browseDistrict, openMapPicker, refreshBrowseDistrict, saveBrowseLocation, selectedLocation } from '../../lib/location'
import { useTabPage } from '../../lib/tab-page'
import FeedSection from '../../components/FeedSection.vue'
import HomeRecommendations from '../../components/HomeRecommendations.vue'
import ShopShelf from '../../components/ShopShelf.vue'
import UiIcon from '../../components/UiIcon.vue'

const entries = homeEntries.map(entry => {
  if (entry.id === 'friends') return { id: 'stories', label: '宠物创作', tone: entry.tone } as const
  if (entry.id === 'stories') return { id: 'jobs', label: '宠物人才就业', tone: entry.tone } as const
  return entry
})
const slides = [
  { title: '同城线下活动', line: '认证机构发起 · 携宠见面 · 扫码入场', cta: '查看同城活动', image: 'pet-hero.png', action: 'activities' as const },
  ...homeSlides,
]
type Destination = (typeof entries)[number]['id'] | (typeof slides)[number]['action']
type SearchKind = (typeof homeSearchKinds)[number]['id']

const tabLayout = useTabPage('pages/home/index')
const active = ref(false)
const slide = ref(0)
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

const slideEyebrow: Record<string, string> = {
  activities: '✦ 同城聚会 · 线下活动',
  training: '✦ 宠物升学 · 职业考证',
  immortality: '✦ 数字永生 · 云端纪念',
  events: '✦ 萌宠赛事 · 赛程报名',
}

function openEntry(id: Destination) {
  if (id === 'stories' || id === 'jobs' || id === 'immortality' || id === 'services' || id === 'travel' || id === 'charity' || id === 'education' || id === 'activities') go(id)
  else go('directory', { module: id })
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
      <view class="market-promo" aria-label="精选画报轮播">
        <swiper
          class="market-swiper"
          :current="slide"
          :autoplay="active && slides.length > 1"
          :interval="5000"
          :duration="500"
          circular
          previous-margin="22px"
          next-margin="22px"
          @change="slide = $event.detail.current"
        >
          <swiper-item v-for="(item, index) in slides" :key="item.action" class="market-slide-item">
            <view
              :class="['market-hero', 'hero-' + item.action, slide === index ? 'is-active' : 'is-side']"
              @tap="openEntry(item.action)"
            >
              <image class="market-hero-image" mode="aspectFill" :src="homeImage(item.image)" />
              <view class="market-hero-shade" />
              <view class="market-hero-copy">
                <text class="market-hero-label">{{ slideEyebrow[item.action] || '✦ 拼宠宠精选' }}</text>
                <text class="market-hero-title">{{ item.title }}</text>
                <text class="market-hero-line">{{ item.line }}</text>
                <view class="market-hero-link">
                  <text>{{ item.cta }}</text>
                  <UiIcon :name="item.action === 'events' ? 'right' : 'right-light'" :size="10" />
                </view>
              </view>
            </view>
          </swiper-item>
        </swiper>
        <view class="market-dots">
          <button
            v-for="(item, index) in slides"
            :key="item.action"
            :id="'slide-' + item.action"
            :aria-label="item.title"
            :aria-pressed="slide === index"
            @tap="slide = index"
          ><view :class="{ active: slide === index }" /></button>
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

    <view v-if="!query" class="market-content market-content-flush">
      <HomeRecommendations :active="active" />
    </view>
    <view v-else-if="kind === 'feed'" class="market-content">
      <FeedSection :active="active" :query="query" />
    </view>
    <view v-else class="market-content">
      <view v-if="error || loading" class="card empty-card" role="status">
        <text>{{ error || '正在搜索…' }}</text>
        <button v-if="error" class="text-button" @tap="retry++">重试</button>
      </view>
      <template v-else-if="kind === 'stories'">
        <button v-for="story in stories" :key="story.id" class="card market-result" @tap="go('stories', { id: story.id })">
          <text class="heading">{{ story.title }}</text>
          <text class="sub">{{ story.author }} · {{ story.sceneCount }} 幕</text>
        </button>
        <view v-if="!stories.length" class="card empty-card">没有匹配的短剧</view>
      </template>
      <ShopShelf v-else-if="kind === 'shop'" :listings="listings" :query="query" />
      <template v-else>
        <button
          v-for="item in services"
          :key="item.id"
          class="card market-result"
          @tap="go('services', { id: item.id })"
        >
          <text class="heading">{{ item.title }}</text>
          <text class="sub">{{ item.provider }}</text>
        </button>
        <view v-if="!services.length" class="card empty-card">没有匹配的服务帖</view>
      </template>
    </view>
  </view>
</template>

<style scoped>
.market-home { max-width: 500px; margin: auto; }
.market-top {
  padding: var(--tab-start, 8px) 14px 5px;
  background: var(--accent-header);
}
.market-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}
.market-search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 5px;
  min-width: 0;
  min-height: 37px;
  padding: 3px 4px 3px 9px;
  border-radius: 30px;
  background: #fff;
}
.market-search input {
  flex: 1;
  width: 0;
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
.market-entry:active {
  transform: scale(0.94);
}
.market-entry-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
}
.market-entry-art {
  display: block;
  width: 52px;
  height: 52px;
}
.market-entry-label {
  letter-spacing: 0.15px;
}
.market-promo { position: relative; margin: 12px 0 0; }
.market-swiper { height: 184px; }
.market-slide-item {
  display: flex;
  align-items: center;
  padding: 4px 5px 14px;
  box-sizing: border-box;
}
.market-hero {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  height: 164px;
  overflow: hidden;
  border: 1px solid rgba(197, 214, 181, 0.72);
  border-radius: 20px;
  background: var(--accent-soft);
  transition: transform 0.36s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.36s ease, box-shadow 0.36s ease;
}
.market-hero.is-active {
  transform: scale(1);
  opacity: 1;
  box-shadow: 0 14px 26px -14px rgba(34, 54, 28, 0.34);
}
.market-hero.is-side {
  transform: scale(0.92);
  opacity: 0.74;
}
.market-hero-image, .market-hero-shade { position: absolute; inset: 0; width: 100%; height: 100%; }
.market-hero-shade { background: linear-gradient(95deg, rgba(244, 248, 238, 0.96) 0%, rgba(235, 244, 224, 0.84) 44%, rgba(235, 244, 224, 0) 70%); }
.hero-training .market-hero-shade { background: linear-gradient(95deg, rgba(247, 245, 236, 0.96) 0%, rgba(240, 244, 228, 0.82) 44%, rgba(240, 244, 228, 0) 70%); }
.hero-events { color: #f7faf3; border-color: rgba(255, 255, 255, 0.14); }
.hero-events .market-hero-shade { background: linear-gradient(95deg, rgba(20, 38, 25, 0.92) 0%, rgba(20, 38, 25, 0.56) 54%, rgba(20, 38, 25, 0.04) 82%); }
.market-hero-copy { position: relative; z-index: 2; max-width: 66%; padding: 12px 0 12px 16px; }
.market-hero-label, .market-hero-title, .market-hero-line { display: block; }
.market-hero-label {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(53, 78, 44, 0.1);
  color: #354e2c;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.3px;
}
.hero-events .market-hero-label {
  background: rgba(255, 255, 255, 0.16);
  color: #e4f2d4;
}
.market-hero-title { margin: 7px 0 4px; font-size: 20px; font-weight: 850; letter-spacing: -0.02em; line-height: 1.18; }
.market-hero-line { margin-bottom: 12px; font-size: 11px; line-height: 1.4; opacity: 0.84; }
.market-hero-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 12px;
  border-radius: 999px;
  background: #2f4b25;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  box-shadow: 0 6px 14px -8px rgba(34, 56, 26, 0.6);
}
.hero-events .market-hero-link { background: #c5df9f; color: #1f3318; }
.market-dots {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: -2px;
}
.market-dots button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: auto;
  height: 14px;
  padding: 0 2px;
  border: 0;
  background: transparent;
}
.market-dots button view {
  width: 6px;
  height: 5px;
  border-radius: 999px;
  background: #cfd9c7;
  transition: width 0.25s ease, background-color 0.25s ease;
}
.market-dots button view.active {
  width: 18px;
  background: #3d5d31;
}
.market-content { padding: 14px 14px 0; }
.market-content.market-content-flush { padding: 14px 0 0; }
.market-search-tabs { display: flex; align-items: center; justify-content: space-between; padding: 2px 14px 0; }
.market-result { display: block; width: 100%; text-align: left; }
@media (min-width: 517px) { .market-hero-title { font-size: 31px; } }
@media (max-width: 350px) { .market-hero-title { font-size: 21px; } }
</style>
