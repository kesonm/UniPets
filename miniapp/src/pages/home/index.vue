<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { ref, watch } from 'vue'
import { onHide, onShow, onShareAppMessage } from '@dcloudio/uni-app'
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
        <HomeOfferCarousel placement="deal" :active="active" />
        <HomeOfferCarousel placement="hot" :active="active" />
      </view>

      <button class="partner-banner" @tap="go('partner',{type:'host'})">
        <view class="partner-copy">
          <text class="partner-title">主理人入驻</text>
          <text class="partner-detail">星级 · 白金 · 钻石礼包</text>
          <text class="partner-link">查看权益 <text aria-hidden="true">→</text></text>
        </view>
        <view class="member-art" aria-hidden="true">
          <view class="member-card card-back" />
          <view class="member-card card-front">
            <view class="pass-chip" /><view class="pass-line" />
            <view class="pass-seal"><view class="seal-pad" /><view class="seal-toe toe-one" /><view class="seal-toe toe-two" /><view class="seal-toe toe-three" /></view>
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

.home-offers { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; margin: 0 16px; }

.directory { padding: 0 12px 16px; }
.section-heading { justify-content: space-between; padding: 0 5px; }
.section-title { font-size: 20px; font-weight: 800; letter-spacing: -.7px; }
.market-entrances { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 5px 0; margin-top: 8px; }
.market-entry { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-width: 0; min-height: 62px; padding: 3px 0; border: 0; border-radius: 12px; background: transparent; }
.market-entry-art { display: block; width: 44px; height: 44px; }
.market-entry-label { font-size: 12px; line-height: 18px; font-weight: 600; color: #30372f; white-space: nowrap; }
.entry-pressed { background: #f4f1e8; }

.partner-banner { position: relative; display: flex; align-items: center; overflow: hidden; margin: 8px 16px 0; padding: 15px 18px; min-height: 93px; border: 0; border-radius: 16px; background: #284b3b; color: #fff8dc; text-align: left; }
.partner-copy { z-index:1; display: flex; flex-direction: column; align-items: flex-start; }
.partner-title { font-size: 21px; font-weight: 750; letter-spacing: -.6px; line-height:1.3; }
.partner-detail { font-size: 11px; color: #e2e7ce; margin-top: 2px; font-weight: 500; }
.partner-link { margin-top: 7px; font-size: 11px; color: #ffeab1; line-height: 1.2; }
.partner-link text { padding-left: 3px; }
.member-art { position:absolute; top:0; right:clamp(64px,20vw,84px); width:109px; height:100%; }
.member-card { position:absolute; width:83px; height:53px; border-radius:7px; border:1px solid rgba(255,255,255,.5); }
.card-back { top:18px; right:17px; transform:rotate(-18deg); background:#99ab8c; }
.card-front { top:32px; right:4px; transform:rotate(8deg); background:linear-gradient(115deg,#f1d395,#fff3c9 55%,#d5b978); }
.pass-chip { width:13px; height:9px; border:1px solid #987f4c; border-radius:3px; position:absolute; top:10px; left:10px; }
.pass-line { width:28px; height:2px; background:#a48e60; position:absolute; left:10px; bottom:10px; }
.pass-seal { position:absolute; right:9px; top:10px; width:24px; height:24px; transform:rotate(-12deg); }
.seal-toe,.seal-pad { position:absolute; background:#8b7447; }
.seal-pad { bottom:2px; left:6px; width:14px; height:11px; border-radius:60% 60% 40% 40%; }
.seal-toe { width:5px; height:7px; border-radius:50%; }
.toe-one { top:5px; left:3px; transform:rotate(-25deg); }.toe-two { left:10px; top:1px; }.toe-three { left:17px; top:4px; transform:rotate(24deg); }
.market-content { padding: 14px 16px 0; }
.market-search-tabs { display: flex; align-items: center; justify-content: space-between; padding: 2px 16px 0; }
.market-result { display: block; width: 100%; text-align: left; }
@media(max-width:350px){ .home-offers{margin:0 12px;gap:7px}.market-entry-label{font-size:11px}.directory{padding-left:8px;padding-right:8px} }
</style>
