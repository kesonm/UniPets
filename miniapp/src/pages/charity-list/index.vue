<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { adoptionStatuses } from '../../../../shared/institutions.mjs'
import { areaLabel, businessModules, type Listing } from '../../../../src/h5/business'
import ChannelPublisher from '../../components/ChannelPublisher.vue'
import { api, go, productCover, servicePostImage } from '../../lib/client'
import { institutionImage } from '../../lib/institutions'
import { openMapPicker, type MapLocation } from '../../lib/location'
import { pageLoad } from '../../lib/page'
import { useApprovedPublishers } from '../../lib/qualifications'
import { useMenuLayout } from '../../lib/tab-page'

const metaMap: Record<string, { title: string; note: string }> = {
  adoption: { title: '同城领养', note: '实名审核、科学喂养回访，给毛孩子一个安稳的新家' },
  volunteer: { title: '志愿与公益活动', note: '领养日志愿、暖冬猫屋搭建与社区免费公益行动' },
  stories: { title: '救助进展与公益项目', note: 'TNR 绝育周报、伤病康复追踪与专项账目透明公示' },
}

const category = ref('')
const layout = useMenuLayout()
const publishers = useApprovedPublishers()
const tab = ref<'adoption' | 'volunteer' | 'stories'>('adoption')
const location = ref<MapLocation | null>(null)
const items = ref<Listing[]>([])
let request = 0

onLoad(o => {
  category.value = businessModules.charity.categories.find(row => row.id === o?.category)?.id || ''
  if (o?.tab === 'adoption' || o?.tab === 'volunteer' || o?.tab === 'stories') tab.value = o.tab
})

const currentMeta = computed(() => {
  const selected = businessModules.charity.categories.find(row => row.id === category.value)
  return selected ? {title:selected.label,note:''} : metaMap[tab.value]
})

const visibleItems = computed(() => {
  if (category.value) return items.value
  if (tab.value === 'adoption') {
    return items.value.filter(item => item.category === 'adoption' || item.institutionContent === 'adoption')
  }
  if (tab.value === 'volunteer') {
    return items.value.filter(item => item.kind === 'enrollment' || item.institutionContent === 'volunteer')
  }
  return items.value.filter(
    item =>
      item.category !== 'adoption' &&
      item.institutionContent !== 'adoption' &&
      item.kind !== 'enrollment' &&
      item.institutionContent !== 'volunteer',
  )
})

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const district = location.value?.district.id
  const all: Listing[] = []
  const seen = new Set<string>()
  let page = 1
  while (true) {
    const result = await api<{ listings: Listing[]; hasMore?: boolean }>(
      '/h5/catalog?module=charity' + (category.value ? '&category=' + category.value : '') +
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
  uni.navigateBack({ fail: () => go('charity') })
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

function shortDate(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`
}

function badgeText(item: Listing) {
  if (category.value) return item.adoptionStatus ? adoptionStatuses[item.adoptionStatus] : currentMeta.value.title
  if (tab.value === 'adoption') return item.adoptionStatus ? adoptionStatuses[item.adoptionStatus] : '待领养'
  if (tab.value === 'volunteer') return '公益免费'
  if (item.institutionContent === 'project') return '公益项目'
  if (item.institutionContent === 'projectNews') return '项目公示'
  return '救助进展'
}

function openItem(item: Listing) {
  go('directory', { module: 'charity', id: item.id })
}

const share = publicShare('charity-list', () => ({title:currentMeta.value.title,params:{category:category.value,tab:tab.value}}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="clist-page" :style="layout">
    <view class="clist-topbar">
      <button class="clist-back" aria-label="返回" @tap="back">
        <view class="clist-chevron" />
      </button>
      <text class="clist-topbar-title">{{ currentMeta.title }}</text>
    </view>


    <view class="clist-head">
      <text v-if="currentMeta.note" class="clist-note">{{ currentMeta.note }}</text>
      <view class="clist-meta">
        <text class="clist-count">共 {{ visibleItems.length }} 项</text>
        <button class="clist-loc" aria-label="地图选位置" @tap="chooseLocation">
          <text class="clist-loc-text">{{ location?.district.name || '全国' }}</text>
          <text class="clist-loc-caret">▾</text>
        </button>
      </view>
    </view>

    <view v-if="loading" class="clist-state">
      <text class="clist-state-text">正在加载…</text>
    </view>
    <view v-else-if="error" class="clist-state">
      <text class="clist-state-error">{{ error }}</text>
      <button class="clist-retry" @tap="refresh">重试</button>
    </view>

    <view v-else-if="visibleItems.length" class="clist-grid">
      <button v-for="item in visibleItems" :key="item.id" class="cgrid-card" @tap="openItem(item)">
        <view class="cgrid-media">
          <image v-if="coverUrl(item)" class="cgrid-img" :src="coverUrl(item)" mode="aspectFill" lazy-load />
          <view v-else class="cgrid-img cgrid-empty">♡</view>
          <text
            class="cgrid-pill"
            :class="[tab, item.adoptionStatus || 'open']"
          >{{ badgeText(item) }}</text>
        </view>
        <view class="cgrid-body">
          <text class="cgrid-title">{{ item.title }}</text>
          <text class="cgrid-org">{{ [item.provider, areaLabel(item.area, item.district)].filter(Boolean).join(' · ') }}</text>
          <view v-if="tab === 'volunteer'" class="cgrid-foot">
            <text class="cgrid-date">{{ shortDate(item.startsAt) || '近期开放' }}</text>
            <text v-if="item.stock !== null" class="cgrid-seats">余 {{ item.stock }} 位</text>
          </view>
        </view>
      </button>
    </view>

    <view v-else class="clist-state">
      <text class="clist-state-text">当前地区暂无{{ currentMeta.title }}</text>
      <button v-if="location" class="clist-retry" @tap="location = null; refresh()">查看全国</button>
    </view>
    <ChannelPublisher id="charity-publisher" channel="charity" :publishers="publishers" />
  </view>
</template>

<style scoped>
.clist-page {
  min-height: 100vh;
  padding-bottom: calc(92px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, #fceee7 0%, #fbf6f1 190px, #f8f4ef 100%);
  color: #36221c;
}
.clist-topbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 8px 16px;
}
.clist-back {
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
  border: 1px solid #f0d7cc;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.88);
}
.clist-back::after { border: 0; }
.clist-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #4a2820;
  border-left: 1.8px solid #4a2820;
  transform: rotate(45deg);
}
.clist-topbar-title {
  color: #381e17;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.4px;
  white-space: nowrap;
}
.clist-topbar-right {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
}

.clist-head {
  padding: 2px 16px 12px;
}
.clist-note {
  display: block;
  color: #846a61;
  font-size: 12px;
  line-height: 1.5;
}
.clist-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}
.clist-count {
  color: #c15133;
  font-size: 12px;
  font-weight: 650;
}
.clist-loc {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  margin: 0;
  padding: 3px 10px;
  border: 1px solid #eed7cc;
  border-radius: 999px;
  background: #fff;
  color: #5b3a30;
  font-size: 11px;
  font-weight: 600;
}
.clist-loc-text {
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.clist-loc-caret {
  font-size: 10px;
  opacity: 0.7;
}

.clist-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 11px;
  padding: 0 14px;
}
.cgrid-card {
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
  box-shadow: 0 6px 18px -8px rgba(148, 68, 46, 0.14);
}
.cgrid-media {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3.2;
  background: #f8eae4;
}
.cgrid-img {
  display: block;
  width: 100%;
  height: 100%;
}
.cgrid-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #c87b64;
  font-size: 24px;
}
.cgrid-pill {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
  color: #b84f32;
  font-size: 10px;
  font-weight: 700;
}
.cgrid-pill.adoption.open { background: #2f855a; color: #fff; }
.cgrid-pill.adoption.matching { background: #c97d19; color: #fff; }
.cgrid-pill.adoption.adopted { background: #776f68; color: #fff; }
.cgrid-pill.volunteer { background: rgba(212, 92, 66, 0.9); color: #fff; }

.cgrid-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  padding: 10px 10px 11px;
}
.cgrid-title {
  display: -webkit-box;
  overflow: hidden;
  color: #36211b;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.cgrid-org {
  overflow: hidden;
  color: #8f776e;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cgrid-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  margin-top: auto;
  padding-top: 3px;
}
.cgrid-date {
  color: #c15133;
  font-size: 11px;
  font-weight: 700;
}
.cgrid-seats {
  color: #967c72;
  font-size: 10px;
}

.clist-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 52px 20px;
  text-align: center;
}
.clist-state-text {
  color: #8c746b;
  font-size: 13px;
}
.clist-state-error {
  color: #bd4337;
  font-size: 13px;
}
.clist-retry {
  min-height: 34px;
  padding: 6px 18px;
  border: 0;
  border-radius: 999px;
  background: #d26042;
  color: #fff;
  font-size: 12px;
  font-weight: 650;
}
</style>
