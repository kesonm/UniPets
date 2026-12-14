<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { institutionContent, institutionPermissions } from '../../../../shared/institutions.mjs'
import { areaLabel, type Listing } from '../../../../src/h5/business'
import UiIcon from '../../components/UiIcon.vue'
import { api, go, productCover, servicePostImage } from '../../lib/client'
import { institutionImage } from '../../lib/institutions'
import { openMapPicker, type MapLocation } from '../../lib/location'
import { pageLoad } from '../../lib/page'
import { useApprovedPublisher } from '../../lib/qualifications'
import { useMenuLayout } from '../../lib/tab-page'

const notes = {
  hospice: '以无痛、尊严与少应激为核心的安宁陪伴',
  farewell: '一对一静谧相送，给最后一次相见应有的体面',
  storage: '阳光纪念格位、生命晶石与生态树葬安放',
  blessing: '祈福地点、活动时间及参与方式由发布机构提供',
}
type MemorialType = keyof typeof notes

const layout = useMenuLayout()
const contentType = ref<MemorialType>('farewell')
const contentTemplate = computed(() => institutionContent[contentType.value])
const location = ref<MapLocation | null>(null)
const items = ref<Listing[]>([])
let request = 0

onLoad(options => {
  const types = Object.keys(notes) as MemorialType[]
  const match = types.find(type => institutionContent[type].category === options?.category)
  if (match) contentType.value = match
})

const careTypes=Object.keys(notes) as MemorialType[]
function chooseType(type:MemorialType){
  if(contentType.value===type)return
  contentType.value=type
  void refresh()
}
const publisher = useApprovedPublisher(grant => institutionPermissions[grant.type]?.includes(contentType.value))

function openPublisher() {
  if (publisher.value) go('institution-publish', { id: publisher.value.id, type: contentType.value })
}

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const district = location.value?.district.id
  const all: Listing[] = []
  const seen = new Set<string>()
  let page = 1
  while (true) {
    const result = await api<{ listings: Listing[]; hasMore?: boolean }>(
      '/h5/catalog?module=immortality&category=' +
        encodeURIComponent(contentTemplate.value.category) +
        (district ? '&district=' + encodeURIComponent(district) + '&local=1' : '') +
        '&page=' +
        page,
    )
    for (const item of result.listings) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        all.push(item)
      }
    }
    if (!result.hasMore || !result.listings.length) break
    page++
  }
  if (current === request) items.value = all
})

function back() {
  uni.navigateBack({ fail: () => go('immortality') })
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

function priceText(cents: number | null) {
  if (cents === null) return ''
  const yuan = cents / 100
  return `¥${Number.isInteger(yuan) ? yuan : yuan.toFixed(2)} 起`
}

function openItem(item: Listing) {
  go('directory', { module: 'immortality', id: item.id })
}

const share = publicShare('immortality-list', () => ({title:contentTemplate.value.label,params:{category:contentTemplate.value.category}}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="star-list-page" :class="{ 'with-publish': !!publisher }" :style="layout">
    <view class="star-topbar">
      <button class="star-back" aria-label="返回" @tap="back">
        <view class="star-chevron" />
      </button>
      <text class="star-topbar-title">{{ contentTemplate.label }}</text>
    </view>
    <view class="care-types"><button v-for="type in careTypes" :key="type" :class="{chosen:type===contentType}" @tap="chooseType(type)">{{institutionContent[type].label}}</button></view>


    <view class="star-list-head">
      <text class="star-list-note">{{ notes[contentType] }}</text>
      <view class="star-list-meta">
        <text class="star-list-count">共 {{ items.length }} 项礼遇</text>
        <button class="star-loc-btn" aria-label="地图选位置" @tap="chooseLocation">
          <text class="star-loc-text">{{ location?.district.name || '全国' }}</text>
          <text class="star-loc-caret">▾</text>
        </button>
      </view>
    </view>

    <view v-if="loading" class="star-state">
      <text class="star-state-text">正在加载…</text>
    </view>
    <view v-else-if="error" class="star-state">
      <text class="star-state-error">{{ error }}</text>
      <button class="star-retry" @tap="refresh">重试</button>
    </view>

    <view v-else-if="items.length" class="star-grid">
      <button v-for="item in items" :key="item.id" class="grid-card" @tap="openItem(item)">
        <view class="grid-media">
          <image v-if="coverUrl(item)" class="grid-img" :src="coverUrl(item)" mode="aspectFill" lazy-load />
          <view v-else class="grid-img grid-empty">✦</view>
          <view class="grid-fade" />
        </view>
        <view class="grid-body">
          <text class="grid-title">{{ item.title }}</text>
          <text class="grid-org">{{ [item.provider, areaLabel(item.area, item.district)].filter(Boolean).join(' · ') }}</text>
          <view class="grid-foot">
            <text v-if="item.priceCents !== null" class="grid-price">{{ priceText(item.priceCents) }}</text>
            <text v-else class="grid-consult">预约详询</text>
            <text class="grid-arrow">›</text>
          </view>
        </view>
      </button>
    </view>

    <view v-else class="star-state">
      <text class="star-state-text">当前地区暂无{{ contentTemplate.label }}项目</text>
      <button v-if="location" class="star-retry" @tap="location = null; refresh()">查看全国</button>
    </view>

    <button v-if="publisher" id="memorial-publish" class="star-publish" hover-class="star-publish-pressed"
      :aria-label="'发布' + contentTemplate.label" @tap="openPublisher">
      <UiIcon name="plus" :size="15" />
      <text>发布</text>
    </button>
  </view>
</template>

<style scoped>
.care-types { display:flex; flex-wrap:wrap; gap:8px; margin:6px 16px 8px; }
.care-types button { margin:0; padding:5px 12px; border:1px solid rgba(240,216,163,0.18); font-size:12px; font-weight:650; line-height:1.3; border-radius:999px; background:rgba(34,44,64,0.85); color:#e3e9f2; }
.care-types button::after { border:0; }
.care-types .chosen { border-color:#f0d8a3; color:#1d2536; background:#f0d8a3; }
.star-list-page {
  min-height: 100vh;
  padding-bottom: calc(32px + env(safe-area-inset-bottom));
  background: radial-gradient(circle at 50% 0%, #16213d 0%, #0b1121 34%, #090e1c 100%);
  color: #f4eee1;
}
.star-list-page.with-publish {
  padding-bottom: calc(76px + env(safe-area-inset-bottom, 0px));
}
.star-publish {
  position: fixed;
  z-index: 61;
  bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-width: 116px;
  min-height: 44px;
  margin: 0;
  padding: 8px 22px;
  border: 1px solid #f4dfa7;
  border-radius: 999px;
  background: #edcf91;
  color: #302717;
  box-shadow: 0 4px 14px rgba(4, 8, 18, 0.45);
  font-size: 15px;
  font-weight: 650;
}
.star-publish-pressed { background: #dfba73; }

.star-topbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 8px 16px;
}
.star-back {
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
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.06);
}
.star-back::after { border: 0; }
.star-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #f7f2e7;
  border-left: 1.8px solid #f7f2e7;
  transform: rotate(45deg);
}
.star-topbar-title {
  color: #fbf6ea;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.4px;
  white-space: nowrap;
}
.star-topbar-right {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
}

.star-list-head {
  padding: 8px 16px 14px;
}
.star-list-note {
  display: block;
  color: rgba(184, 196, 220, 0.78);
  font-size: 12px;
  line-height: 1.5;
}
.star-list-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}
.star-list-count {
  color: rgba(232, 201, 138, 0.88);
  font-size: 12px;
  font-weight: 550;
}
.star-loc-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  margin: 0;
  padding: 3px 10px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.05);
  color: rgba(226, 232, 245, 0.88);
  font-size: 11px;
}
.star-loc-text {
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.star-loc-caret {
  font-size: 10px;
  opacity: 0.7;
}

.star-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 11px;
  padding: 0 14px;
}
.grid-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(180, 207, 149, 0.14);
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.05);
  text-align: left;
}
.grid-media {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  background: #141d36;
}
.grid-img {
  display: block;
  width: 100%;
  height: 100%;
}
.grid-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(180, 207, 149, 0.55);
  font-size: 24px;
}
.grid-fade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(11, 17, 33, 0) 50%, rgba(13, 19, 36, 0.75) 100%);
}
.grid-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  padding: 10px 10px 11px;
}
.grid-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--accent-soft);
  font-size: 13px;
  font-weight: 550;
  line-height: 1.4;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.grid-org {
  overflow: hidden;
  color: rgba(173, 185, 210, 0.7);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.grid-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  margin-top: auto;
  padding-top: 3px;
}
.grid-price {
  color: #e8c98a;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.grid-consult {
  color: rgba(180, 207, 149, 0.75);
  font-size: 11px;
}
.grid-arrow {
  color: rgba(180, 207, 149, 0.65);
  font-size: 14px;
  line-height: 1;
}

.star-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 52px 20px;
  text-align: center;
}
.star-state-text {
  color: rgba(186, 198, 222, 0.72);
  font-size: 13px;
}
.star-state-error {
  color: #f2a199;
  font-size: 13px;
}
.star-retry {
  min-height: 34px;
  padding: 6px 18px;
  border: 1px solid rgba(232, 201, 138, 0.4);
  border-radius: 999px;
  background: rgba(232, 201, 138, 0.12);
  color: #f4d89e;
  font-size: 12px;
}
</style>
