<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref, watch } from 'vue'
import { onHide, onShow, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import type { Listing, StorySummary } from '../../../../src/h5/business'
import type { ServicePost } from '../../../../src/h5/types'
import { homeSearchKinds } from '../../../../src/h5/home'
import HomeOfferCarousel from '../../components/HomeOfferCarousel.vue'
import HomePartnerCarousel from '../../components/HomePartnerCarousel.vue'
import { api, go, message, publicImage } from '../../lib/client'
import { locateIfAuthorized, locatingDistrict } from '../../lib/district'
import { browseDistrict, openMapPicker, refreshBrowseDistrict, saveBrowseLocation, selectedLocation } from '../../lib/location'
import { useTabPage } from '../../lib/tab-page'
import FeedSection from '../../components/FeedSection.vue'
import ShopShelf from '../../components/ShopShelf.vue'
import UiIcon from '../../components/UiIcon.vue'

import { defaultHomeLayout, homeEntries, homeRoutePresets, normalizeHomeLayout, type HomeLayout } from '../../../../shared/home-layout.mjs'

const layout = ref<HomeLayout>(defaultHomeLayout())
const sections = computed(() => layout.value.blocks.filter(item=>item.enabled))
const entries = computed(() => layout.value.entries.flatMap(item=>{
  const route=homeEntries.find(entry=>entry.id===item.id)
  return item.enabled && route ? [{...route,label:item.label}] : []
}))
const activeBanners = computed(() => (layout.value.banners || []).filter(b => b.enabled && b.imageId))
function jumpPreset(routeId?: string) {
  if (!routeId) return
  const preset = homeRoutePresets.find(p => p.id === routeId)
  if (preset?.page) go(preset.page, preset.params)
}
let latest=0
async function readLayout(){
  const seq=++latest
  try {
    const {layout:next}=await api<{layout:HomeLayout}>('/h5/home-settings')
    if(seq===latest && Array.isArray(next?.entries) && Array.isArray(next.blocks)) layout.value=normalizeHomeLayout(next)
  } catch {
    // Retain the most recent valid layout if the settings service is temporarily unavailable.
  }
}
type SearchKind = (typeof homeSearchKinds)[number]['id']

const tabLayout = useTabPage('pages/home/index')
const active = ref(false)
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
  void readLayout()
  if (checkedLocation) return
  checkedLocation = true
  if (selectedLocation.value === undefined) void locateIfAuthorized()
  else void refreshBrowseDistrict()
})
onHide(() => { active.value = false })

function chooseHomeLocation() {
  return openMapPicker(saveBrowseLocation)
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

const share = publicShare('home', () => ({title:'拼宠宠 · 首页'}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="market-home tab-screen" :style="tabLayout">
    <view class="market-top">
      <view class="tab-leading masthead">
        <view class="wordmark"><image src="/static/brand-mark.png" mode="aspectFill" aria-hidden="true" /><text>拼宠宠</text></view>
        <button id="home-location" class="market-location" :aria-label="'地图选位置 ' + (browseDistrict?.name || '')" @tap="chooseHomeLocation">
          <UiIcon name="location" :size="13" />
          <text>{{ locatingDistrict ? '定位中' : browseDistrict?.name || '定位' }}</text>
          <view class="chevron-down" aria-hidden="true" />
        </button>
      </view>
      <view class="market-search">
        <UiIcon name="search" :size="18" />
        <input v-model="queryInput" :always-embed="true" maxlength="60" placeholder="搜服务、商品、宠友动态" placeholder-style="color:#75776f" confirm-type="search" aria-label="搜索服务、商品或动态" @confirm="search" />
        <button @tap="search">搜索</button>
      </view>
    </view>

    <template v-if="!query">
      <button
        v-if="layout.announcement?.enabled && layout.announcement.text"
        class="home-announce"
        @tap="jumpPreset(layout.announcement.routeId)"
      >
        <text class="home-announce-tag">公告</text>
        <text class="home-announce-text">{{ layout.announcement.text }}</text>
        <text v-if="layout.announcement.routeId" class="home-announce-arrow">›</text>
      </button>

      <view v-for="section in sections" :key="section.id" class="market-section">
      <view v-if="section.id==='banners' && activeBanners.length" class="home-banners">
        <swiper class="home-banner-swiper" circular :autoplay="active && activeBanners.length > 1" :interval="4200" :indicator-dots="activeBanners.length > 1" indicator-color="rgba(255,255,255,0.45)" indicator-active-color="#ffffff">
          <swiper-item v-for="bn in activeBanners" :key="bn.id" @tap="jumpPreset(bn.routeId)">
            <view class="home-banner-card">
              <image class="home-banner-img" :src="publicImage('/h5/home-settings/banners/' + bn.imageId)" mode="aspectFill" />
              <view v-if="bn.title || bn.subtitle" class="home-banner-caption">
                <text v-if="bn.title" class="home-banner-title">{{ bn.title }}</text>
                <text v-if="bn.subtitle" class="home-banner-sub">{{ bn.subtitle }}</text>
              </view>
            </view>
          </swiper-item>
        </swiper>
      </view>
      <view v-else-if="section.id==='directory'" class="directory">
        <view class="section-heading"><text class="section-title">全部服务</text></view>
        <view class="market-entrances" aria-label="宠物服务入口">
          <button v-for="entry in entries" :key="entry.id" :id="'entry-' + entry.id" class="market-entry"
            hover-class="entry-pressed" @tap="go(entry.page,entry.params)">
            <image class="market-entry-art" :src="'/static/icons/channel-' + entry.id + '.png'" mode="aspectFit" aria-hidden="true" />
            <text class="market-entry-label">{{ entry.label }}</text>
          </button>
        </view>
      </view>

      <view v-else-if="section.id==='offers'" class="home-offers">
        <HomeOfferCarousel :active="active" :lanes="layout.lanes" />
      </view>

      <view v-else-if="section.id==='partner'" class="home-partner">
        <HomePartnerCarousel :active="active" />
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
.market-home {
  max-width: 500px;
  min-height: 100vh;
  margin: auto;
  background: #fffdf8;
  color: #242d27;
}
.market-top { padding: var(--tab-start, 40px) 16px 0; }
.masthead, .wordmark, .market-location, .market-search, .section-heading { display: flex; align-items: center; }
.masthead { gap: 13px; }
.wordmark { gap: 7px; flex: none; font-size: 23px; font-weight: 850; letter-spacing: -1.4px; }
.wordmark image { width: 29px; height: 29px; border-radius: 9px; }
.market-location {
  gap: 4px; min-width: 0; min-height: 32px; max-width: 100px; padding: 0 2px;
  background: transparent; border: 0; color: #575d52; font-weight: 550; font-size: 12px;
}
.market-location text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chevron-down { width: 5px; height: 5px; margin: -2px 2px 0 1px; transform: rotate(45deg); border: solid #686d61; border-width: 0 1px 1px 0; }
.market-search {
  gap: 9px; margin: 9px 0 14px; padding: 4px 5px 4px 12px; min-height: 40px;
  background: #f3f2eb; border: 1px solid #e8e7df; border-radius: 13px;
}
.market-search input { flex: 1; min-width: 0; height: 30px; min-height: 30px; padding: 0; border: 0; background: transparent; font-size: 13px; }
.market-search button { padding: 5px 15px; border: 0; border-radius: 9px; color: #fffdf5; background: #284b3b; font-size: 12px; }

.home-offers { margin: 0 16px; }
.home-partner { margin: 0 16px 4px; }
.market-section + .market-section { margin-top: 12px; }

.directory {
  margin: 0 16px 14px;
  padding: 13px 8px 12px;
  border: 1px solid #efeadd;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: 0 10px 26px -20px rgba(42, 56, 44, 0.18);
}
.section-heading { justify-content: space-between; padding: 0 8px 2px; }
.section-title { font-size: 17px; font-weight: 850; letter-spacing: -0.4px; color: #202b23; }
.market-entrances { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 8px 0; margin-top: 8px; }
.market-entry { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-width: 0; min-height: 64px; padding: 3px 0; border: 0; border-radius: 12px; background: transparent; }
.market-entry::after { border: 0; }
.market-entry-art { display: block; width: 42px; height: 42px; }
.market-entry-label { font-size: 11.5px; line-height: 16px; font-weight: 650; color: #303830; white-space: nowrap; }
.entry-pressed { background: #f6f3eb; }

.market-content { padding: 14px 16px 0; }
.market-search-tabs { display: flex; align-items: center; justify-content: space-between; padding: 2px 16px 0; }
.market-result { display: block; width: 100%; text-align: left; }
@media(max-width:350px){ .home-offers,.home-partner{margin-left:12px;margin-right:12px}.market-entry-label{font-size:11px}.directory{padding-left:8px;padding-right:8px} }
.home-announce { display: flex; align-items: center; gap: 8px; margin: 8px 14px 4px; padding: 8px 12px; border-radius: 12px; background: #fff5e2; border: 1px solid #f4dfb6; text-align: left; }
.home-announce-tag { flex: none; padding: 1px 6px; border-radius: 6px; background: #d97706; color: #fff; font-size: 10px; font-weight: 700; }
.home-announce-text { flex: 1; font-size: 12px; color: #7c4a0d; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.home-announce-arrow { color: #b47324; font-size: 14px; }
.home-banners { padding: 4px 14px 8px; }
.home-banner-swiper { height: 142px; border-radius: 16px; overflow: hidden; }
.home-banner-card { position: relative; width: 100%; height: 100%; border-radius: 16px; overflow: hidden; }
.home-banner-img { width: 100%; height: 100%; display: block; }
.home-banner-caption { position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 14px 10px; background: linear-gradient(transparent, rgba(16, 36, 28, 0.72)); display: flex; flex-direction: column; gap: 2px; }
.home-banner-title { color: #fff; font-size: 15px; font-weight: 700; }
.home-banner-sub { color: rgba(255, 255, 255, 0.88); font-size: 12px; }
</style>
