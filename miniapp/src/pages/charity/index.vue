<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'
import { businessModules } from '../../../../src/h5/business'
import { adoptionStatuses } from '../../../../shared/institutions.mjs'
import { areaLabel, type Listing } from '../../../../src/h5/business'
import ChannelPublisher from '../../components/ChannelPublisher.vue'
import { api, go, productCover, servicePostImage } from '../../lib/client'
import { institutionImage } from '../../lib/institutions'
import { openMapPicker, type MapLocation } from '../../lib/location'
import { pageLoad } from '../../lib/page'
import { useApprovedPublishers } from '../../lib/qualifications'
import { useMenuLayout } from '../../lib/tab-page'

type CharityTab = 'adoption' | 'volunteer' | 'stories'

const layout = useMenuLayout()
const publishers = useApprovedPublishers()
const activeTab = ref<CharityTab>('adoption')
const searchOpen = ref(false)
const input = ref('')
const query = ref('')
const location = ref<MapLocation | null>(null)
const allItems = ref<Listing[]>([])
let request = 0

async function fetchAllCharity(q: string, district?: string) {
  const all: Listing[] = []
  const seen = new Set<string>()
  let page = 1
  while (true) {
    const result = await api<{ listings: Listing[]; hasMore?: boolean }>(
      '/h5/catalog?module=charity&q=' +
        encodeURIComponent(q) +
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
  return all
}

const adoptions = computed(() =>
  allItems.value.filter(item => item.category === 'adoption' || item.institutionContent === 'adoption'),
)
const volunteers = computed(() =>
  allItems.value.filter(item => item.kind === 'enrollment' || item.institutionContent === 'volunteer'),
)
const stories = computed(() =>
  allItems.value.filter(
    item =>
      item.category !== 'adoption' &&
      item.institutionContent !== 'adoption' &&
      item.kind !== 'enrollment' &&
      item.institutionContent !== 'volunteer',
  ),
)

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const list = await fetchAllCharity(query.value, location.value?.district.id)
  if (current === request) allItems.value = list
})

function back() {
  uni.navigateBack({ fail: () => go('home') })
}

function openSearch() {
  searchOpen.value = true
}

function closeSearch() {
  searchOpen.value = false
  if (input.value || query.value) {
    input.value = ''
    query.value = ''
    void refresh()
  }
}

function submitSearch() {
  query.value = input.value.trim()
  void refresh()
}

function chooseLocation() {
  void openMapPicker(next => {
    location.value = next
    void refresh()
  }, undefined, !!location.value)
}

function switchTab(tab: CharityTab) {
  activeTab.value = tab
}

function openItem(item: Listing) {
  go('directory', { module: 'charity', id: item.id })
}

function coverUrl(item: Listing) {
  if (item.institutionImageCount) return institutionImage(item.id, 1)
  if (item.hasServiceCover) return servicePostImage(item.id)
  if (item.hasCover) return productCover(item.id)
  return ''
}

function calendarParts(iso?: string | null) {
  if (!iso) return { month: '近期', day: 'GO', time: '待定' }
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return {
    month: `${d.getUTCMonth() + 1}月`,
    day: String(d.getUTCDate()).padStart(2, '0'),
    time: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
  }
}

function shortPetLabel(title: string) {
  const cleaned = title.replace(/^【[^】]+】/, '').trim()
  return cleaned || title
}

function storyTag(item: Listing) {
  if (item.institutionContent === 'project') return '公益项目'
  if (item.institutionContent === 'projectNews') return '项目公示'
  if (item.institutionContent === 'rescueNews' || item.category === 'rescue') return '救助进展'
  return '透明日报'
}

const charityCategoryMeta: Record<string, { icon: string; tone: string }> = {
  rescue: { icon: '🩹', tone: 'coral' },
  adoption: { icon: '🐾', tone: 'peach' },
  donation: { icon: '💝', tone: 'rose' },
  petition: { icon: '📣', tone: 'amber' },
  disclosure: { icon: '📋', tone: 'sage' },
  activity: { icon: '🏕️', tone: 'mint' },
  volunteers: { icon: '🤝', tone: 'teal' },
  ambassadors: { icon: '⭐', tone: 'gold' },
  bundles: { icon: '🎁', tone: 'terra' },
}

const share = publicShare('charity', () => ({title:'宠物公益慈善'}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="journal-page" :style="layout">
    <!-- 杂志刊头式极简顶栏（无厚重大图，纯暖纸质印刷感） -->
    <view class="masthead-bar">
      <button class="mh-back" aria-label="返回" @tap="back">
        <view class="mh-chevron" />
      </button>

      <view v-if="searchOpen" class="mh-search-box">
        <input
          v-model="input"
          class="mh-search-input"
          confirm-type="search"
          focus
          placeholder="搜索领养毛孩子、活动或公示"
          placeholder-style="color: #9e8d82;"
          @confirm="submitSearch"
        />
        <button class="mh-search-cancel" @tap="closeSearch">取消</button>
      </view>
      <template v-else>
        <view class="mh-title-wrap">
          <text class="mh-kicker">PET CHARITY JOURNAL</text>
          <text class="mh-title">公益守护志</text>
        </view>
        <button class="mh-search-btn" aria-label="搜索" @tap="openSearch">
          <view class="mh-loupe" />
        </button>
      </template>
    </view>

    <!-- 公益九大频道图文入口卡 -->
    <view class="charity-hub-card">
      <view class="charity-categories">
        <button
          v-for="part in businessModules.charity.categories"
          :key="part.id"
          class="charity-cat-item"
          hover-class="charity-cat-pressed"
          @tap="go('charity-list', { category: part.id })"
        >
          <view :class="['charity-cat-icon', charityCategoryMeta[part.id]?.tone || 'peach']">
            <text aria-hidden="true">{{ charityCategoryMeta[part.id]?.icon || '♡' }}</text>
          </view>
          <text class="charity-cat-label">{{ part.label }}</text>
        </button>
      </view>
    </view>

    <!-- 公益透明数据看板（点击数字直接切换三大视图） -->
    <view class="impact-strip">
      <button class="impact-cell" :class="{ active: activeTab === 'adoption' }" @tap="switchTab('adoption')">
        <text class="impact-num coral">{{ adoptions.length }}</text>
        <text class="impact-label">等家毛孩子</text>
        <view v-if="activeTab === 'adoption'" class="impact-dot coral" />
      </button>
      <view class="impact-divider" />
      <button class="impact-cell" :class="{ active: activeTab === 'volunteer' }" @tap="switchTab('volunteer')">
        <text class="impact-num sage">{{ volunteers.length }}</text>
        <text class="impact-label">志愿招募中</text>
        <view v-if="activeTab === 'volunteer'" class="impact-dot sage" />
      </button>
      <view class="impact-divider" />
      <button class="impact-cell" :class="{ active: activeTab === 'stories' }" @tap="switchTab('stories')">
        <text class="impact-num ink">{{ stories.length }}</text>
        <text class="impact-label">透明公示栏</text>
        <view v-if="activeTab === 'stories'" class="impact-dot ink" />
      </button>
    </view>

    <!-- 当前板块轻导语 + 地区筛选 -->
    <view class="journal-subbar">
      <text class="journal-note">
        {{
          activeTab === 'adoption'
            ? '以领养代替购买 · 每一张相片都在等待一个家'
            : activeTab === 'volunteer'
              ? '按日期排期的免费公益行动 · 欢迎同行'
              : '救助进展、TNR 周报与项目账目透明公开'
        }}
      </text>
      <button class="journal-loc" aria-label="地图选位置" @tap="chooseLocation">
        <text class="journal-loc-text">{{ location?.district.name || '全国' }}</text>
        <text class="journal-loc-caret">▾</text>
      </button>
    </view>

    <!-- 加载 / 错误态 -->
    <view v-if="loading" class="journal-state">
      <text class="journal-state-text">正在翻开公益守护志…</text>
    </view>
    <view v-else-if="error" class="journal-state">
      <text class="journal-state-error">{{ error }}</text>
      <button class="journal-retry" @tap="refresh">重新加载</button>
    </view>

    <!-- 视图 1：拍立得手工领养相片墙（2列错落相纸感） -->
    <template v-else-if="activeTab === 'adoption'">
      <view v-if="adoptions.length" class="polaroid-wall">
        <button
          v-for="(item, idx) in adoptions"
          :key="item.id"
          class="polaroid-card"
          :class="idx % 2 === 0 ? 'tilt-l' : 'tilt-r'"
          @tap="openItem(item)"
        >
          <view class="polaroid-tape" />
          <view class="polaroid-frame">
            <image v-if="coverUrl(item)" class="polaroid-photo" :src="coverUrl(item)" mode="aspectFill" lazy-load />
            <view v-else class="polaroid-photo polaroid-empty">♡</view>
            <text class="polaroid-stamp" :class="item.adoptionStatus || 'open'">
              {{ item.adoptionStatus ? adoptionStatuses[item.adoptionStatus] : '待领养' }}
            </text>
          </view>
          <view class="polaroid-caption">
            <text class="polaroid-title">{{ shortPetLabel(item.title) }}</text>
            <view class="polaroid-meta">
              <text class="polaroid-org">{{ item.provider }}</text>
              <text class="polaroid-city">{{ areaLabel(item.area, item.district) || '同城' }}</text>
            </view>
          </view>
        </button>
      </view>
      <view v-else class="journal-state">
        <text class="journal-state-text">当前范围暂无待领养毛孩子</text>
        <button v-if="location || query" class="journal-retry" @tap="location = null; closeSearch(); refresh()">查看全部</button>
      </view>
    </template>

    <!-- 视图 2：垂直日历撕页时间轴（志愿与公益活动） -->
    <template v-else-if="activeTab === 'volunteer'">
      <view v-if="volunteers.length" class="timeline-list">
        <view v-for="(item, idx) in volunteers" :key="item.id" class="tl-row">
          <view class="tl-left">
            <view class="tl-cal">
              <text class="tl-month">{{ calendarParts(item.startsAt).month }}</text>
              <text class="tl-day">{{ calendarParts(item.startsAt).day }}</text>
            </view>
            <view v-if="idx < volunteers.length - 1" class="tl-line" />
          </view>
          <button class="tl-card" @tap="openItem(item)">
            <view class="tl-card-top">
              <view class="tl-tags">
                <text class="tl-free">公益免费</text>
                <text v-if="item.stock !== null" class="tl-seats">余 {{ item.stock }} 席</text>
              </view>
              <text class="tl-time">{{ calendarParts(item.startsAt).time }}</text>
            </view>
            <view class="tl-card-body">
              <view class="tl-copy">
                <text class="tl-title">{{ item.title }}</text>
                <text class="tl-venue">{{ item.venue || item.provider }}</text>
              </view>
              <image v-if="coverUrl(item)" class="tl-thumb" :src="coverUrl(item)" mode="aspectFill" lazy-load />
            </view>
            <view class="tl-card-foot">
              <text class="tl-org">{{ item.provider }}</text>
              <text class="tl-join">报名同行 ›</text>
            </view>
          </button>
        </view>
      </view>
      <view v-else class="journal-state">
        <text class="journal-state-text">当前范围暂无志愿活动招募</text>
        <button v-if="location || query" class="journal-retry" @tap="location = null; closeSearch(); refresh()">查看全部</button>
      </view>
    </template>

    <!-- 视图 3：公开透明救助日报（报刊编辑部版式） -->
    <template v-else>
      <view v-if="stories.length" class="ledger-list">
        <button v-for="(item, idx) in stories" :key="item.id" class="ledger-card" @tap="openItem(item)">
          <view class="ledger-head">
            <text class="ledger-issue">NO.{{ String(idx + 1).padStart(2, '0') }}</text>
            <text class="ledger-stamp" :class="item.institutionContent === 'project' ? 'proj' : 'news'">{{ storyTag(item) }}</text>
            <text class="ledger-org">{{ item.provider }}</text>
          </view>
          <view class="ledger-body">
            <image v-if="coverUrl(item)" class="ledger-thumb" :src="coverUrl(item)" mode="aspectFill" lazy-load />
            <view class="ledger-copy">
              <text class="ledger-title">{{ shortPetLabel(item.title) }}</text>
              <text class="ledger-desc">{{ item.description }}</text>
            </view>
          </view>
        </button>
      </view>
      <view v-else class="journal-state">
        <text class="journal-state-text">当前范围暂无救助公示内容</text>
        <button v-if="location || query" class="journal-retry" @tap="location = null; closeSearch(); refresh()">查看全部</button>
      </view>
    </template>
    <ChannelPublisher id="charity-publisher" channel="charity" :publishers="publishers" />
  </view>
</template>

<style scoped>
.charity-hub-card {
  margin: 4px 16px 12px;
  padding: 10px;
  border: 1px solid #f0e4d8;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: 0 10px 26px -20px rgba(84, 48, 30, 0.2);
}
.charity-categories {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.charity-cat-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 40px;
  margin: 0;
  padding: 0 8px;
  border: 1px solid #f3e8dd;
  border-radius: 13px;
  background: #fdf9f4;
  text-align: left;
  box-sizing: border-box;
}
.charity-cat-item::after { border: 0; }
.charity-cat-pressed {
  opacity: 0.8;
  transform: scale(0.97);
}
.charity-cat-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 9px;
  font-size: 13px;
}
.charity-cat-icon.coral { background: #fde8e2; }
.charity-cat-icon.peach { background: #fceee2; }
.charity-cat-icon.rose { background: #fce7ef; }
.charity-cat-icon.amber { background: #fdf3dc; }
.charity-cat-icon.sage { background: #e8f3ea; }
.charity-cat-icon.mint { background: #e5f5ee; }
.charity-cat-icon.teal { background: #e5f3f5; }
.charity-cat-icon.gold { background: #fbf1d6; }
.charity-cat-icon.terra { background: #f8ebe4; }
.charity-cat-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #3f2b22;
  font-size: 12px;
  font-weight: 700;
}
.journal-page {
  min-height: 100vh;
  padding-bottom: calc(92px + env(safe-area-inset-bottom));
  background: #faf6f0;
  color: #2b211b;
}

/* 温暖纸质杂志刊头 */
.masthead-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 44px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 10px 16px;
}
.mh-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid #e6ddd2;
  border-radius: 50%;
  background: #fffdf9;
}
.mh-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #3c2b21;
  border-left: 1.8px solid #3c2b21;
  transform: rotate(45deg);
}
.mh-title-wrap {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  line-height: 1.15;
}
.mh-kicker {
  color: #b46a52;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 1.5px;
}
.mh-title {
  margin-top: 2px;
  color: #261b15;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 1.2px;
}
.mh-search-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid #e6ddd2;
  border-radius: 50%;
  background: #fffdf9;
}
.mh-loupe {
  position: relative;
  width: 11px;
  height: 11px;
  border: 1.6px solid #4d3a2e;
  border-radius: 50%;
}
.mh-loupe::after {
  content: '';
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 4px;
  height: 1.6px;
  background: #4d3a2e;
  transform: rotate(45deg);
}
.mh-search-box {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 10px 0 13px;
  border: 1px solid #e0d1c3;
  border-radius: 999px;
  background: #fff;
}
.mh-search-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #2b211b;
  font-size: 12px;
}
.mh-search-cancel {
  flex: none;
  min-height: 24px;
  margin: 0;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #c25739;
  font-size: 12px;
  font-weight: 650;
}

/* 公益透明数据看板（兼主导航） */
.impact-strip {
  display: flex;
  align-items: center;
  margin: 4px 15px 0;
  padding: 12px 6px 10px;
  border: 1px solid #ece3d7;
  border-radius: 18px;
  background: #fffdf9;
  box-shadow: 0 8px 22px -14px rgba(84, 52, 32, 0.16);
}
.impact-cell {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  margin: 0;
  padding: 2px 0 6px;
  border: 0;
  background: transparent;
  line-height: 1.25;
}
.impact-num {
  font-size: 23px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.impact-num.coral { color: #cc593b; }
.impact-num.sage { color: #2b7556; }
.impact-num.ink { color: #3a312b; }
.impact-label {
  color: #8b7b70;
  font-size: 11px;
  font-weight: 600;
}
.impact-cell.active .impact-label {
  color: #261b15;
  font-weight: 750;
}
.impact-dot {
  position: absolute;
  bottom: 0;
  width: 18px;
  height: 3px;
  border-radius: 999px;
}
.impact-dot.coral { background: #cc593b; }
.impact-dot.sage { background: #2b7556; }
.impact-dot.ink { background: #3a312b; }
.impact-divider {
  width: 1px;
  height: 28px;
  background: #efe7dc;
}

.journal-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 16px 10px;
}
.journal-note {
  overflow: hidden;
  color: #857469;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.journal-loc {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  margin: 0;
  padding: 2px 10px;
  border: 1px solid #e6dbd0;
  border-radius: 999px;
  background: #fffdf9;
  color: #5d473b;
  font-size: 11px;
  font-weight: 600;
}
.journal-loc-text {
  max-width: 64px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.journal-loc-caret {
  font-size: 10px;
  opacity: 0.7;
}

/* 视图 1：拍立得手工领养相片墙 */
.polaroid-wall {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px 12px;
  padding: 6px 14px 10px;
}
.polaroid-card {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  margin: 0;
  padding: 8px 8px 12px;
  border: 1px solid #eee6dc;
  border-radius: 6px;
  background: #fff;
  text-align: left;
  box-shadow: 0 10px 22px -10px rgba(72, 46, 28, 0.2), 0 2px 5px rgba(72, 46, 28, 0.06);
}
.polaroid-card.tilt-l {
  transform: rotate(-0.8deg);
}
.polaroid-card.tilt-r {
  transform: rotate(0.8deg);
  margin-top: 8px;
}
.polaroid-tape {
  position: absolute;
  top: -6px;
  left: 50%;
  z-index: 2;
  width: 38px;
  height: 12px;
  border-radius: 2px;
  background: rgba(235, 196, 162, 0.55);
  transform: translateX(-50%) rotate(-2deg);
}
.polaroid-frame {
  position: relative;
  overflow: hidden;
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 3px;
  background: #f5ebe3;
}
.polaroid-photo {
  display: block;
  width: 100%;
  height: 100%;
}
.polaroid-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #c77b62;
  font-size: 28px;
}
.polaroid-stamp {
  position: absolute;
  top: 7px;
  left: 7px;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(38, 128, 86, 0.92);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.5px;
}
.polaroid-stamp.matching { background: rgba(202, 126, 24, 0.92); }
.polaroid-stamp.adopted { background: rgba(114, 108, 102, 0.92); }
.polaroid-caption {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
  padding: 9px 2px 0;
}
.polaroid-title {
  display: -webkit-box;
  overflow: hidden;
  color: #2c2019;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.polaroid-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-top: auto;
}
.polaroid-org {
  overflow: hidden;
  color: #938277;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.polaroid-city {
  flex: none;
  color: #c25739;
  font-size: 10px;
  font-weight: 700;
}

/* 视图 2：垂直日历撕页时间轴（志愿活动） */
.timeline-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 15px 0;
}
.tl-row {
  display: flex;
  align-items: stretch;
  gap: 11px;
}
.tl-left {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  width: 44px;
}
.tl-cal {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 48px;
  border: 1px solid #d6e7de;
  border-radius: 12px;
  background: #fff;
  line-height: 1.1;
  box-shadow: 0 4px 12px -6px rgba(34, 96, 68, 0.16);
}
.tl-month {
  color: #2b7556;
  font-size: 9px;
  font-weight: 700;
}
.tl-day {
  margin-top: 2px;
  color: #1f332a;
  font-size: 17px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.tl-line {
  flex: 1;
  width: 1.5px;
  min-height: 16px;
  margin: 4px 0;
  background: repeating-linear-gradient(180deg, #d7e4dc 0, #d7e4dc 4px, transparent 4px, transparent 8px);
}
.tl-card {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 8px;
  margin: 0 0 12px;
  padding: 12px 13px;
  border: 1px solid #ece4da;
  border-radius: 16px;
  background: #fff;
  text-align: left;
  box-shadow: 0 6px 18px -10px rgba(72, 46, 28, 0.12);
}
.tl-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.tl-tags {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tl-free {
  padding: 2px 7px;
  border-radius: 5px;
  background: #e4f3ec;
  color: #226b4c;
  font-size: 10px;
  font-weight: 700;
}
.tl-seats {
  color: #9e6a32;
  font-size: 11px;
  font-weight: 600;
}
.tl-time {
  color: #96857a;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.tl-card-body {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tl-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.tl-title {
  display: -webkit-box;
  overflow: hidden;
  color: #291e17;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.tl-venue {
  overflow: hidden;
  color: #8b7b70;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tl-thumb {
  flex: none;
  width: 72px;
  height: 58px;
  border-radius: 10px;
  background: #f5ebe3;
}
.tl-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 7px;
  border-top: 1px dashed #efe7dd;
}
.tl-org {
  color: #8f7e73;
  font-size: 11px;
}
.tl-join {
  color: #247151;
  font-size: 12px;
  font-weight: 750;
}

/* 视图 3：公开透明救助日报（刊物编辑部风） */
.ledger-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 2px 15px 0;
}
.ledger-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
  width: 100%;
  margin: 0;
  padding: 13px 14px;
  border: 1px solid #eae0d4;
  border-radius: 14px;
  background: #fffdf9;
  text-align: left;
  box-shadow: 0 4px 14px -8px rgba(72, 46, 28, 0.12);
}
.ledger-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid #f2ebe2;
}
.ledger-issue {
  color: #b49d8c;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.ledger-stamp {
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
}
.ledger-stamp.proj {
  background: #f9eae3;
  color: #b54c2e;
}
.ledger-stamp.news {
  background: #e8f2ed;
  color: #266b4e;
}
.ledger-org {
  margin-left: auto;
  color: #938277;
  font-size: 11px;
}
.ledger-body {
  display: flex;
  align-items: stretch;
  gap: 11px;
}
.ledger-thumb {
  flex: none;
  width: 84px;
  height: 84px;
  border-radius: 10px;
  background: #f4eae2;
}
.ledger-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.ledger-title {
  display: -webkit-box;
  overflow: hidden;
  color: #291e17;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.ledger-desc {
  display: -webkit-box;
  overflow: hidden;
  color: #7c6d63;
  font-size: 12px;
  line-height: 1.48;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.journal-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 52px 20px;
  text-align: center;
}
.journal-state-text {
  color: #8c7a6e;
  font-size: 13px;
}
.journal-state-error {
  color: #b84236;
  font-size: 13px;
}
.journal-retry {
  min-height: 34px;
  padding: 6px 18px;
  border: 0;
  border-radius: 999px;
  background: #cc593b;
  color: #fff;
  font-size: 12px;
  font-weight: 650;
}
</style>
