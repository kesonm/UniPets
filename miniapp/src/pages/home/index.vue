<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { ref, watch } from 'vue'
import { onHide, onShow, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import type { Listing, StorySummary } from '../../../../src/h5/business'
import type { ServicePost } from '../../../../src/h5/types'
import { homeSearchKinds } from '../../../../src/h5/home'
import HomeOfferCarousel from '../../components/HomeOfferCarousel.vue'
import { api, go, message } from '../../lib/client'
import { locateIfAuthorized, locatingDistrict } from '../../lib/district'
import { browseDistrict, openMapPicker, refreshBrowseDistrict, saveBrowseLocation, selectedLocation } from '../../lib/location'
import { useTabPage } from '../../lib/tab-page'
import FeedSection from '../../components/FeedSection.vue'
import ShopShelf from '../../components/ShopShelf.vue'
import UiIcon from '../../components/UiIcon.vue'

type Entry = { id: string; label: string; page: string; params?: Record<string,string> }
const entries: Entry[] = [
  {id:'services',label:'养护服务',page:'services'},
  {id:'shop',label:'线上超市',page:'directory',params:{module:'shop'}},
  {id:'medical',label:'医疗医药',page:'directory',params:{module:'medical'}},
  {id:'travel',label:'旅游出行',page:'travel'},
  {id:'logistics',label:'宠物物流',page:'travel-list',params:{category:'places',channel:'logistics'}},
  {id:'activities',label:'活动交友',page:'activities'},
  {id:'feed',label:'种草科普',page:'feed'},
  {id:'performances',label:'演出比赛',page:'performances'},
  {id:'education',label:'升学教育',page:'education'},
  {id:'charity',label:'公益慈善',page:'charity'},
  {id:'immortality',label:'数字永生',page:'immortality'},
  {id:'care',label:'临终关怀',page:'immortality-list',params:{category:'care'}},
  {id:'jobs',label:'求职招聘',page:'jobs'},
  {id:'franchise',label:'招商加盟',page:'partner',params:{type:'franchise'}},
  {id:'creator',label:'达人入驻',page:'partner',params:{type:'creator'}},
]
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
      <view class="directory">
        <view class="section-heading"><text class="section-title">全部服务</text></view>
        <view class="market-entrances" aria-label="宠物服务入口">
          <button v-for="entry in entries" :key="entry.id" :id="'entry-' + entry.id" class="market-entry"
            hover-class="entry-pressed" @tap="go(entry.page,entry.params)">
            <image class="market-entry-art" :src="'/static/icons/channel-' + entry.id + '.png'" mode="aspectFit" aria-hidden="true" />
            <text class="market-entry-label">{{ entry.label }}</text>
          </button>
        </view>
      </view>

      <view class="home-offers">
        <HomeOfferCarousel :active="active" />
      </view>

      <button class="partner-banner" @tap="go('partner',{type:'host'})">
        <view class="partner-glow" aria-hidden="true" />
        <view class="partner-ring ring-outer" aria-hidden="true" />
        <view class="partner-ring ring-inner" aria-hidden="true" />
        <view class="partner-copy">
          <view class="partner-kicker-row">
            <text class="partner-kicker">✦ PARTNER CLUB</text>
            <text class="partner-tier-dots">星级 · 白金 · 钻石礼包</text>
          </view>
          <text class="partner-title">主理人入驻计划</text>
          <view class="partner-cta-pill">
            <text>查看专享权益</text>
            <text class="partner-cta-arrow" aria-hidden="true">›</text>
          </view>
        </view>
        <view class="partner-emblem" aria-hidden="true">
          <view class="emblem-medal">
            <view class="seal-pad" />
            <view class="seal-toe toe-one" />
            <view class="seal-toe toe-two" />
            <view class="seal-toe toe-three" />
          </view>
        </view>
      </button>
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

.partner-banner {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  overflow: hidden;
  margin: 12px 16px 4px;
  padding: 15px 18px;
  min-height: 98px;
  border: 1px solid rgba(235, 205, 140, 0.38);
  border-radius: 20px;
  background: linear-gradient(128deg, #1b382c 0%, #274f3e 54%, #1a3529 100%);
  color: #fff8e6;
  text-align: left;
  box-shadow: 0 14px 28px -18px rgba(22, 48, 36, 0.55);
}
.partner-banner::after { border: 0; }
.partner-glow {
  position: absolute;
  top: -36px;
  right: 40px;
  width: 140px;
  height: 140px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(246, 212, 138, 0.24) 0%, rgba(246, 212, 138, 0) 70%);
}
.partner-ring {
  position: absolute;
  border-radius: 50%;
  border: 1px solid rgba(246, 216, 154, 0.14);
}
.ring-outer { right: -26px; bottom: -46px; width: 148px; height: 148px; }
.ring-inner { right: 4px; bottom: -22px; width: 96px; height: 96px; border-color: rgba(246, 216, 154, 0.2); }

.partner-copy {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}
.partner-kicker-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}
.partner-kicker {
  padding: 2px 7px;
  border: 1px solid rgba(247, 217, 152, 0.36);
  border-radius: 999px;
  background: rgba(247, 217, 152, 0.12);
  color: #f7dc9c;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.6px;
}
.partner-tier-dots {
  font-size: 11px;
  color: rgba(235, 242, 226, 0.85);
  font-weight: 550;
}
.partner-title {
  font-size: 19px;
  font-weight: 850;
  letter-spacing: -0.3px;
  line-height: 1.25;
  color: #fffdf6;
}
.partner-cta-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  padding: 4px 12px;
  border-radius: 999px;
  background: linear-gradient(135deg, #f8e2aa 0%, #e4be70 100%);
  color: #273728;
  font-size: 11px;
  font-weight: 800;
  box-shadow: 0 6px 14px -6px rgba(0, 0, 0, 0.35);
}
.partner-cta-arrow { font-size: 13px; line-height: 1; }

.partner-emblem {
  position: relative;
  z-index: 1;
  flex: none;
  margin-right: 54px;
}
.emblem-medal {
  position: relative;
  width: 46px;
  height: 46px;
  border-radius: 15px;
  border: 1px solid rgba(255, 240, 201, 0.55);
  background: linear-gradient(135deg, rgba(249, 223, 164, 0.26), rgba(213, 174, 96, 0.12));
  backdrop-filter: blur(4px);
  transform: rotate(-8deg);
}
.seal-toe, .seal-pad { position: absolute; background: #f6dca0; }
.seal-pad { bottom: 11px; left: 16px; width: 14px; height: 11px; border-radius: 60% 60% 42% 42%; }
.seal-toe { width: 5px; height: 7px; border-radius: 50%; }
.toe-one { top: 14px; left: 12px; transform: rotate(-24deg); }
.toe-two { top: 10px; left: 20px; }
.toe-three { top: 14px; left: 28px; transform: rotate(24deg); }
.market-content { padding: 14px 16px 0; }
.market-search-tabs { display: flex; align-items: center; justify-content: space-between; padding: 2px 16px 0; }
.market-result { display: block; width: 100%; text-align: left; }
@media(max-width:350px){ .home-offers{margin:0 12px;gap:7px}.market-entry-label{font-size:11px}.directory{padding-left:8px;padding-right:8px} }
</style>
