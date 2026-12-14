<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref, watch } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { areaLabel, type Listing } from '../../../../src/h5/business'
import { matchingTransportRoutes, type RouteEndpoints } from '../../../../src/h5/transport-routes'
import { api, go, message, productCover, servicePostImage, user } from '../../lib/client'
import { institutionImage } from '../../lib/institutions'
import { openMapPicker, type MapLocation } from '../../lib/location'
import { pageLoad } from '../../lib/page'
import { useMenuLayout } from '../../lib/tab-page'
import { useApprovedPublishers } from '../../lib/qualifications'
import ChannelPublisher from '../../components/ChannelPublisher.vue'
import { travelListings, type TravelCategory } from '../../lib/travel'
import RouteCityFilter from '../../components/RouteCityFilter.vue'

const metaMap: Record<TravelCategory, { title: string; note: string; badge: string }> = {
  places: { title: '活体物流', note: '按起讫城市找专线，选择宠物并提交托运申请', badge: '托运专线' },
  hotels: { title: '酒店入住', note: '选择目的地，查看携宠规则并预约入住', badge: '携宠酒店' },
  packages: { title: '出游组队', note: '周末轻露营、森林徒步与宠友主题派对', badge: '组队活动' },
  guides: { title: '带宠攻略', note: '', badge: '出行攻略' },
}

const layout = useMenuLayout()
const publishers = useApprovedPublishers()
const category = ref<TravelCategory>('places')
const keyword = ref('')
const historyOpen=ref(false), historyError=ref(''), historyLoading=ref(false)
const history=ref<{id:string;itemId:string;title:string;petName:string;status:string;travelDay:string;checkoutDay:string|null}[]>([])
const statusLabels=computed<Record<string,string>>(()=>({requested:'待受理',accepted:'已受理',started:category.value==='hotels'?'已入住':'运输中',completed:category.value==='hotels'?'已退房':'已签收',cancelled:'已取消'}))
async function toggleHistory(){
  historyOpen.value=!historyOpen.value
  history.value=[]
  historyError.value=''
  if(!historyOpen.value || !user.value)return
  historyLoading.value=true
  const account=user.value.id
  try{
    const result=await api<{bookings:typeof history.value}>('/h5/catalog/travel-bookings/mine?category='+category.value)
    if(user.value?.id===account) history.value=result.bookings
  }catch(error){historyError.value=message(error)}
  finally{historyLoading.value=false}
}
const location = ref<MapLocation | null>(null)
const routeFilter = ref<RouteEndpoints>({ from: '', to: '' })
const items = ref<Listing[]>([])
let request = 0

watch(()=>user.value?.id,()=>{historyOpen.value=false;history.value=[]})
function queryText(value = '') {
  try { return decodeURIComponent(value) } catch { return value }
}

onLoad(o => {
  if (o?.category === 'packages' || o?.category === 'guides' || o?.category === 'hotels') category.value = o.category
  keyword.value = queryText(o?.q)
  routeFilter.value = { from: queryText(o?.from), to: queryText(o?.to) }
})

const isRouteList = computed(() => category.value === 'places')
const currentMeta = computed(() => metaMap[category.value])

const visibleItems = computed(() => isRouteList.value
  ? matchingTransportRoutes(items.value, routeFilter.value.from, routeFilter.value.to)
  : items.value.map(item => ({ item, route: null })))

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const district = !isRouteList.value ? location.value?.district.id : undefined
  const all = await travelListings(category.value, keyword.value, district)
  if (current === request) items.value = all
})

function back() {
  uni.navigateBack({ fail: () => go('travel') })
}

function clearRouteFilter() {
  routeFilter.value = { from: '', to: '' }
  if (keyword.value) {
    keyword.value = ''
    void refresh()
  }
}

function chooseLocation() {
  void openMapPicker(next => {
    location.value = next
    void refresh()
  }, undefined, !!location.value)
}

function coverUrl(item: Listing) {
  if (item.institutionImageCount) return institutionImage(item.id, 1)
  if (item.hasServiceCover) return servicePostImage(item.id)
  if (item.hasCover) return productCover(item.id)
  return ''
}

function departTag(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`
}

function priceText(cents: number | null) {
  if (cents === null) return ''
  const yuan = cents / 100
  return `¥${Number.isInteger(yuan) ? yuan : yuan.toFixed(2)}`
}

function openItem(item: Listing) {
  go('directory', { module: 'travel', id: item.id })
}

const share = publicShare('travel-list', () => ({title:currentMeta.value.title,params:{category:category.value}}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="tlist-page" :style="layout">
    <view class="tlist-topbar">
      <button class="tlist-back" aria-label="返回" @tap="back">
        <view class="tlist-chevron" />
      </button>
      <text class="tlist-topbar-title">{{ currentMeta.title }}</text>
    </view>

    <view class="tlist-head">
      <text v-if="currentMeta.note" class="tlist-note">{{ currentMeta.note }}</text>

      <!-- 宠物专线：起点 → 终点搜索条 -->
      <view v-if="isRouteList" class="route-finder">
        <RouteCityFilter :filter="routeFilter" @search="routeFilter = $event" />
      </view>

      <view class="tlist-meta">
        <text class="tlist-count">共 {{ visibleItems.length }} {{ isRouteList ? '条专线' : category === 'guides' ? '篇攻略' : category === 'hotels' ? '家酒店' : '项活动' }}</text>
        <view class="tlist-tools">
          <button
            v-if="user && (isRouteList || category === 'hotels')"
            :class="['tlist-record-btn', { active: historyOpen }]"
            @tap="toggleHistory"
          >
            <text>{{ historyOpen ? '收起记录' : isRouteList ? '我的托运单' : '我的预约' }}</text>
          </button>
          <button v-if="isRouteList && (routeFilter.from || routeFilter.to || keyword)" class="tlist-reset" @tap="clearRouteFilter">重置筛选</button>
          <button v-else-if="!isRouteList" class="tlist-loc" aria-label="地图选位置" @tap="chooseLocation">
            <text class="tlist-loc-text">{{ location?.district.name || '全国' }}</text>
            <text class="tlist-loc-caret">▾</text>
          </button>
        </view>
      </view>

      <!-- 我的预约 / 我的托运单展开卡片 -->
      <view v-if="historyOpen" class="history-panel">
        <view class="history-head">
          <text class="history-title">{{ isRouteList ? '我的托运记录' : '我的入住预约' }}</text>
          <button class="history-close" @tap="historyOpen = false">收起</button>
        </view>
        <text v-if="historyLoading" class="history-empty">读取中…</text>
        <text v-else-if="historyError" class="history-error">{{ historyError }}</text>
        <text v-else-if="!history.length" class="history-empty">暂无相关预约记录</text>
        <view v-else class="history-list">
          <button
            v-for="record in history"
            :key="record.id"
            class="history-row"
            @tap="go('directory', { module: 'travel', id: record.itemId })"
          >
            <view class="history-row-main">
              <text class="history-row-title">{{ record.title }}</text>
              <text class="history-row-sub">
                {{ record.petName }} · {{ record.travelDay }}{{ record.checkoutDay ? ' 至 ' + record.checkoutDay : '' }}
              </text>
            </view>
            <text class="history-status">{{ statusLabels[record.status] || record.status }}</text>
          </button>
        </view>
      </view>
    </view>

    <view v-if="loading" class="tlist-state">
      <text class="tlist-state-text">正在加载…</text>
    </view>
    <view v-else-if="error" class="tlist-state">
      <text class="tlist-state-error">{{ error }}</text>
      <button class="tlist-retry" @tap="refresh">重试</button>
    </view>

    <view v-else-if="visibleItems.length" class="tlist-grid">
      <button v-for="entry in visibleItems" :key="entry.item.id" class="tgrid-card" @tap="openItem(entry.item)">
        <view class="tgrid-media">
          <image v-if="coverUrl(entry.item)" class="tgrid-img" :src="coverUrl(entry.item)" mode="aspectFill" lazy-load />
          <view v-else class="tgrid-img tgrid-empty">✦</view>
          <text v-if="entry.route" class="tgrid-pill outing">{{ entry.route.mode }}</text>
          <text v-else-if="entry.item.startsAt" class="tgrid-pill outing">{{ departTag(entry.item.startsAt) }}</text>
          <text v-else class="tgrid-pill">{{ currentMeta.badge }}</text>
        </view>
        <view class="tgrid-body">
          <view v-if="entry.route" class="tgrid-route-row">
            <text class="tgrid-city">{{ entry.route.from }}</text>
            <text class="tgrid-arrow">→</text>
            <text class="tgrid-city">{{ entry.route.to }}</text>
          </view>
          <text class="tgrid-title">{{ entry.item.title }}</text>
          <text class="tgrid-org">{{ isRouteList ? entry.item.provider : (entry.item.venue || [entry.item.provider, areaLabel(entry.item.area, entry.item.district)].filter(Boolean).join(' · ')) }}</text>
          <view v-if="category !== 'guides'" class="tgrid-foot">
            <text v-if="entry.item.priceCents !== null" class="tgrid-price">{{ priceText(entry.item.priceCents) }}<text v-if="isRouteList" class="tgrid-unit"> 起</text></text>
            <text v-else class="tgrid-free">{{ isRouteList ? '运费面议' : '免费参加' }}</text>
            <text v-if="!isRouteList && entry.item.stock !== null" class="tgrid-seats">余 {{ entry.item.stock }} 位</text>
          </view>
        </view>
      </button>
    </view>

    <view v-else class="tlist-state">
      <text class="tlist-state-text">
        {{ isRouteList && (routeFilter.from || routeFilter.to) ? `暂未找到「${routeFilter.from || '不限'} → ${routeFilter.to || '不限'}」专线` : `暂无${currentMeta.title}` }}
      </text>
      <button v-if="isRouteList && (routeFilter.from || routeFilter.to || keyword)" class="tlist-retry" @tap="clearRouteFilter">查看全部专线</button>
      <button v-else-if="!isRouteList && location" class="tlist-retry" @tap="location = null; refresh()">查看全国</button>
    </view>
    <ChannelPublisher id="travel-publisher" channel="travel" :publishers="publishers" />
  </view>
</template>

<style scoped>
.tlist-page {
  min-height: 100vh;
  padding-bottom: calc(92px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, #ebf4ee 0%, #f5f6f2 190px, #f5f4ef 100%);
  color: #1f2e27;
}
.tlist-topbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 8px 16px;
}
.tlist-back {
  position: relative;
  z-index: 2;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid #d4e3da;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.88);
}
.tlist-back::after { border: 0; }
.tlist-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #1f3d30;
  border-left: 1.8px solid #1f3d30;
  transform: rotate(45deg);
}
.tlist-topbar-title {
  color: #193026;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.4px;
  white-space: nowrap;
}
.tlist-topbar-right {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
}

.tlist-head {
  padding: 2px 16px 12px;
}
.tlist-note {
  display: block;
  color: #5e7268;
  font-size: 12px;
  line-height: 1.45;
}

.route-finder {
  margin-top: 10px;
  padding: 9px 10px;
  border: 1px solid #d8e7de;
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.94);
}
.tlist-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
}
.tlist-count {
  color: #216b4f;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.tlist-tools {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.tlist-record-btn {
  display: inline-flex;
  align-items: center;
  height: 28px;
  margin: 0;
  padding: 0 11px;
  border: 1px solid #cfe2d7;
  border-radius: 999px;
  background: #ffffff;
  color: #1f684b;
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
}
.tlist-record-btn::after { border: 0; }
.tlist-record-btn.active {
  border-color: #21684b;
  background: #21684b;
  color: #ffffff;
}
.tlist-reset {
  display: inline-flex;
  align-items: center;
  height: 28px;
  margin: 0;
  padding: 0 11px;
  border: 0;
  border-radius: 999px;
  background: #e1efe7;
  color: #1f684b;
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
}
.tlist-reset::after { border: 0; }

.history-panel {
  margin-top: 10px;
  padding: 12px 13px;
  border: 1px solid #dce8e0;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 10px 24px -18px rgba(24, 62, 46, 0.2);
}
.history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.history-title {
  color: #1a3328;
  font-size: 13px;
  font-weight: 750;
}
.history-close {
  margin: 0;
  padding: 2px 8px;
  border: 0;
  border-radius: 999px;
  background: #f2f5f2;
  color: #5e7268;
  font-size: 11px;
}
.history-close::after { border: 0; }
.history-empty {
  display: block;
  padding: 8px 0;
  color: #7c8d84;
  font-size: 12px;
  text-align: center;
}
.history-error {
  display: block;
  color: #b54236;
  font-size: 12px;
}
.history-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 9px 11px;
  border: 1px solid #edf2ee;
  border-radius: 12px;
  background: #f9fbf9;
  text-align: left;
}
.history-row::after { border: 0; }
.history-row-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.history-row-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1c3127;
  font-size: 12.5px;
  font-weight: 700;
}
.history-row-sub {
  color: #6b7d74;
  font-size: 11px;
}
.history-status {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: #e3f2ea;
  color: #1f684b;
  font-size: 10.5px;
  font-weight: 700;
}
.tlist-loc {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  margin: 0;
  padding: 3px 10px;
  border: 1px solid #d4e3da;
  border-radius: 999px;
  background: #fff;
  color: #264839;
  font-size: 11px;
  font-weight: 600;
}
.tlist-loc-text {
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tlist-loc-caret {
  font-size: 10px;
  opacity: 0.7;
}

.tlist-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 11px;
  padding: 0 14px;
}
.tgrid-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 16px;
  background: #fff;
  text-align: left;
  box-shadow: 0 6px 18px -8px rgba(24, 54, 42, 0.14);
}
.tgrid-media {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3.2;
  background: #e1ece5;
}
.tgrid-img {
  display: block;
  width: 100%;
  height: 100%;
}
.tgrid-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #6b887c;
  font-size: 24px;
}
.tgrid-pill {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  color: #215e47;
  font-size: 10px;
  font-weight: 700;
}
.tgrid-pill.outing {
  background: rgba(22, 92, 66, 0.88);
  color: #fff;
}
.tgrid-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  padding: 10px 10px 11px;
}
.tgrid-route-row {
  display: flex;
  align-items: center;
  gap: 5px;
}
.tgrid-city {
  color: #163326;
  font-size: 15px;
  font-weight: 800;
}
.tgrid-arrow {
  color: #237a57;
  font-size: 13px;
  font-weight: 700;
}
.tgrid-title {
  display: -webkit-box;
  overflow: hidden;
  color: #36473f;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.tgrid-org {
  overflow: hidden;
  color: #77877f;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tgrid-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  margin-top: auto;
  padding-top: 3px;
}
.tgrid-price {
  color: #1f6f50;
  font-size: 14px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.tgrid-unit {
  color: #77877f;
  font-size: 10px;
  font-weight: 500;
}
.tgrid-free {
  color: #216b4f;
  font-size: 11px;
  font-weight: 700;
}
.tgrid-seats {
  color: #7d8d84;
  font-size: 10px;
}

.tlist-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 52px 20px;
  text-align: center;
}
.tlist-state-text {
  color: #6a7c73;
  font-size: 13px;
}
.tlist-state-error {
  color: #b54236;
  font-size: 13px;
}
.tlist-retry {
  min-height: 34px;
  padding: 6px 18px;
  border: 0;
  border-radius: 999px;
  background: #207454;
  color: #fff;
  font-size: 12px;
  font-weight: 650;
}
</style>
