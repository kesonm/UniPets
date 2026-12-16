<script setup lang="ts">
import ContentReport from '../../components/ContentReport.vue'
import { showReviewResult, type SubmissionResult } from '../../lib/community-feedback'
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, nextTick, ref } from 'vue'
import { onLoad, onShow, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { servicePhone, sortsByDistance, type ServiceCategory, type ServiceSort } from '../../../../shared/h5-discovery.mjs'
import { serviceRegions } from '../../../../shared/h5-service-regions.mjs'
import type { H5Comment, ServicePost } from '../../../../src/h5/types'
import { api, go, message, servicePostImage, toast, user } from '../../lib/client'
import { openMapPicker, saveBrowseLocation, selectedLocation } from '../../lib/location'
import { pageLoad, submitAction } from '../../lib/page'
import { useStorePublisher, openPublicationForm } from '../../lib/stores'
import { useMenuLayout } from '../../lib/tab-page'
import BrowseLocation from '../../components/BrowseLocation.vue'
import BrowseToolbar from '../../components/BrowseToolbar.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import LoginDialog from '../../components/LoginDialog.vue'
import ServicePostCard from '../../components/ServicePostCard.vue'
import UiIcon from '../../components/UiIcon.vue'

const layout = useMenuLayout()
const endpoint = '/h5/catalog/service-posts'
const categories = ref<ServiceCategory[]>([])
const categoryOptions = computed(() => [{ id: '', label: '推荐' }, ...categories.value])
function categoryIcon(item: { id: string; label: string }) {
  const byId: Record<string, string> = {
    '': '/static/icons/channel-performances.png',
    grooming: '/static/icons/channel-services.png',
    trimming: '/static/icons/channel-activities.png',
    boarding: '/static/icons/channel-care.png',
    'home-service': '/static/icons/channel-logistics.png',
    photography: '/static/icons/channel-creator.png',
    package: '/static/icons/channel-shop.png',
    other: '/static/icons/channel-franchise.png',
  }
  if (item.id in byId) return byId[item.id]
  const text = item.label
  if (/洗护|洗澡|美容/.test(text)) return '/static/icons/channel-services.png'
  if (/修剪|剪毛|指甲/.test(text)) return '/static/icons/channel-activities.png'
  if (/代养|寄养|托管/.test(text)) return '/static/icons/channel-care.png'
  if (/上门|遛|喂/.test(text)) return '/static/icons/channel-logistics.png'
  if (/拍摄|摄影|写真/.test(text)) return '/static/icons/channel-creator.png'
  if (/套餐/.test(text)) return '/static/icons/channel-shop.png'
  return '/static/icons/channel-franchise.png'
}
const categoryError = ref('')
const quickSorts: { id: ServiceSort; label: string }[] = [
  { id: 'recommended', label: '推荐' },
  { id: 'likes-desc', label: '好评' },
  { id: 'distance-asc', label: '离我最近' },
]
const provinces = [{ id: '', label: '全国', cities: [] }, ...serviceRegions]
const regionIds = ref<[number, number]>([0, 0])
const regionDraft = ref<[number, number]>([0, 0])
const cityOptions = (province: typeof provinces[number]) =>
  province.cities.length ? [{ id: province.id, label: '全省' }, ...province.cities] : [{ id: province.id, label: province.label }]
const regionColumns = computed(() => [provinces, cityOptions(provinces[regionDraft.value[0]])])
const region = computed(() => {
  const [first, second] = regionIds.value
  const province = provinces[first]
  return second ? cityOptions(province)[second] : province
})

const id = ref('')
const category = ref('')
const sort = ref<ServiceSort>('recommended')
const searchOpen = ref(false)
const input = ref('')
const query = ref('')
const posts = ref<ServicePost[]>([])
const post = ref<ServicePost>()
const comments = ref<H5Comment[]>([])
const reply = ref('')
const loginDialog = ref(false)
const nextPage = ref(2)
const hasMore = ref(false)
const paging = ref(false)
const phone = computed(() => servicePhone(post.value?.phone || ''))
let scrollToComments = false
let version = 0

onLoad(options => {
  id.value = options?.id || ''
  input.value = query.value = (options?.q || '').slice(0, 60)
  if (query.value) searchOpen.value = true
  scrollToComments = options?.panel === 'comments'
})
onShow(() => {
  if (!id.value) void loadCategories()
})

const publisher = useStorePublisher(() => 'nearby', () => !id.value)

function openPublisher() {
  openPublicationForm(publisher.value, 'nearby', undefined, category.value)
}

async function loadCategories() {
  categoryError.value = ''
  try {
    const result = await api<{ items: ServiceCategory[] }>('/h5/catalog/service-categories')
    categories.value = result.items
  } catch (cause) {
    categoryError.value = message(cause)
  }
}

async function loadList(page: number) {
  const current = ++version
  const position = selectedLocation.value?.coordinates
  if (!position && sortsByDistance(sort.value)) sort.value = 'recommended'
  const filters = {
    page,
    sort: sort.value,
    q: query.value,
    ...(category.value ? { category: category.value } : {}),
    ...(region.value.id ? { region: region.value.id } : {}),
  }
  type Result = { posts: ServicePost[]; hasMore: boolean }
  const params = Object.entries(filters).map(([key, value]) => key + '=' + encodeURIComponent(value)).join('&')
  const result = position && sortsByDistance(sort.value)
    ? await api<Result>(endpoint + '/search', 'POST', {
      ...filters,
      location: {
        latitude: Number(position.latitude.toFixed(3)),
        longitude: Number(position.longitude.toFixed(3)),
      },
    })
    : await api<Result>(endpoint + '?' + params)
  if (current !== version) return
  const seen = new Set(posts.value.map(item => item.id))
  posts.value = page === 1 ? result.posts : [...posts.value, ...result.posts.filter(item => !seen.has(item.id))]
  hasMore.value = result.hasMore
  nextPage.value = page + 1
}

const { loading, error, refresh } = pageLoad(async () => {
  if (!id.value) return loadList(1)
  const [entry, discussion] = await Promise.all([
    api<{ post: ServicePost }>(endpoint + '/' + id.value),
    api<{ comments: H5Comment[] }>(endpoint + '/' + id.value + '/comments'),
  ])
  post.value = entry.post
  comments.value = discussion.comments
  if (scrollToComments) {
    scrollToComments = false
    await nextTick()
    viewComments()
  }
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

function search() {
  query.value = input.value.trim()
  void refresh()
}

function chooseCategory(value: string) {
  if (value === category.value) return
  category.value = value
  void refresh()
}

function chooseSort(value: ServiceSort) {
  if (value === sort.value) return
  if (sortsByDistance(value) && !selectedLocation.value) {
    openMapPicker(location => {
      if (!location) return
      saveBrowseLocation(location)
      sort.value = value
      void refresh()
    })
    return
  }
  sort.value = value
  void refresh()
}

function changeRegionColumn(event: { detail: { column: number; value: number | string } }) {
  const index = Number(event.detail.value)
  if (event.detail.column === 0 && provinces[index]) regionDraft.value = [index, 0]
  if (event.detail.column === 1) regionDraft.value = [regionDraft.value[0], index]
}

function chooseRegion(event: { detail: { value: Array<number | string> } }) {
  const [first, second] = event.detail.value.map(Number)
  const province = provinces[first]
  if (!province) return
  regionIds.value = [first, cityOptions(province)[second] ? second : 0]
  regionDraft.value = [...regionIds.value]
  void refresh()
}

async function more() {
  if (paging.value || loading.value) return
  paging.value = true
  try {
    await loadList(nextPage.value)
  } catch (cause) {
    toast(message(cause))
  } finally {
    paging.value = false
  }
}

function open(item: ServicePost, discussion = false) {
  go('services', { id: item.id, ...(discussion ? { panel: 'comments' } : {}) })
}

function viewComments() {
  uni.pageScrollTo({ selector: '#service-comments', duration: 230 })
}

function call() {
  if (phone.value) uni.makePhoneCall({ phoneNumber: phone.value })
}

const reacting = new Set<string>()
async function like(item: ServicePost) {
  const owner = user.value?.id
  if (!owner) {
    loginDialog.value = true
    return
  }
  if (reacting.has(item.id)) return
  reacting.add(item.id)
  try {
    const result = await api<{ active: boolean; likes: number }>(endpoint + '/' + item.id + '/like', 'PUT', { active: !item.liked })
    if (user.value?.id !== owner) return
    const update = (entry: ServicePost) => (entry.id === item.id ? { ...entry, liked: result.active, likes: result.likes } : entry)
    posts.value = posts.value.map(update)
    if (post.value) post.value = update(post.value)
    if (!id.value && (sort.value === 'likes-desc' || sort.value === 'likes-asc')) void refresh()
  } catch (cause) {
    toast(message(cause))
  } finally {
    reacting.delete(item.id)
  }
}

const { run, busy, error: replyError } = submitAction()
function comment() {
  return run(async () => {
    const result = await api<SubmissionResult & { comment: H5Comment }>(endpoint + '/' + id.value + '/comments', 'POST', { body: reply.value })
    reply.value = ''
    if (showReviewResult(result)) return
    comments.value = [result.comment, ...comments.value]
    if (post.value) post.value = { ...post.value, commentCount: post.value.commentCount + 1 }
  })
}

const canShareDetail = computed(() => !loading.value && !error.value && !loginDialog.value && !!id.value && post.value?.id === id.value)
const canShareTimeline = computed(() => !loginDialog.value && (!id.value || canShareDetail.value))
const share = publicShare(
  'services',
  () => ({
    title: post.value?.title ? `${post.value.provider} · ${post.value.title}` : '宠物养护服务',
    params: { id: post.value?.id },
    imageUrl: post.value?.imageCount ? servicePostImage(post.value.id, 1) : undefined,
  }),
  { timeline: canShareTimeline },
)
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <!-- 列表模式：暖阳奶油生活馆 -->
  <view v-if="!id" class="salon-page" :class="{ 'with-publish': !!publisher }" :style="layout">
    <view class="salon-hero">
      <image class="salon-hero-bg" src="/static/services-hero.jpg" mode="aspectFill" />
      <view class="salon-hero-veil" />

      <view class="salon-nav">
        <button class="salon-back" aria-label="返回" @tap="back">
          <view class="salon-chevron" />
        </button>

        <view v-if="searchOpen" class="salon-search-bar">
          <input
            v-model="input"
            class="salon-search-input"
            confirm-type="search"
            focus
            placeholder="搜索洗护、代养、上门或门店"
            placeholder-style="color: rgba(86, 62, 38, 0.5);"
            @confirm="search"
          />
          <button class="salon-search-cancel" @tap="closeSearch">取消</button>
        </view>
        <view v-else class="salon-nav-actions">
          <button class="salon-search-trigger" aria-label="搜索" @tap="openSearch">
            <view class="salon-loupe" />
            <text class="salon-search-label">{{ query || '搜索' }}</text>
          </button>
        </view>
      </view>

      <view class="salon-hero-copy">
        <text class="salon-eyebrow">✦  甄选实名门店 · 安心托付</text>
        <text class="salon-title">宠物养护服务</text>
        <text class="salon-sub">精致洗护 SPA · 居家代养 · 上门照护 · 萌宠写真</text>
      </view>
    </view>


    <!-- 图文类目横滑导航 + 排序与地区选择 -->
    <view class="salon-controls">
      <scroll-view scroll-x class="salon-tabs-scroll" :show-scrollbar="false">
        <view class="salon-tabs">
          <button
            v-for="item in categoryOptions"
            :key="item.id || 'all'"
            class="salon-tab"
            :class="{ active: category === item.id }"
            hover-class="salon-tab-pressed"
            @tap="chooseCategory(item.id)"
          >
            <view class="salon-tab-icon-wrap">
              <image class="salon-tab-icon" :src="categoryIcon(item)" mode="aspectFit" aria-hidden="true" />
            </view>
            <text class="salon-tab-label">{{ item.label }}</text>
          </button>
        </view>
      </scroll-view>

      <view class="salon-sort-row" aria-label="服务排序与地区">
        <view class="salon-sorts">
          <button
            v-for="item in quickSorts"
            :key="item.id"
            class="salon-sort"
            :class="{ active: sort === item.id }"
            @tap="chooseSort(item.id)"
          >{{ item.label }}</button>
        </view>
        <view class="salon-sort-right">
          <BrowseLocation v-if="sortsByDistance(sort)" @change="refresh" />
          <picker
            id="service-region-filter"
            mode="multiSelector"
            :range="regionColumns"
            range-key="label"
            :value="regionDraft"
            aria-label="按地区筛选"
            @columnchange="changeRegionColumn"
            @change="chooseRegion"
            @cancel="regionDraft = [...regionIds]"
          >
            <view class="salon-region-pill">
              <text class="salon-region-text">{{ region.label }}</text>
              <text class="salon-region-caret">▾</text>
            </view>
          </picker>
        </view>
      </view>
    </view>

    <view class="salon-main">
      <button v-if="categoryError" class="text-button service-filter-retry" @tap="loadCategories">分类读取失败，点此重试</button>
      <LoadState :error="error" :loading="loading" @retry="refresh" />
      <template v-if="!error">
        <view v-if="posts.length" class="salon-feed">
          <ServicePostCard
            v-for="item in posts"
            :key="item.id"
            :post="item"
            @open="open(item)"
            @like="like(item)"
            @comment="open(item, true)"
          />
        </view>
        <view v-if="!loading && !posts.length" class="salon-empty">暂无符合条件的服务项目</view>
        <button v-if="hasMore" class="salon-more" :disabled="loading || paging" @tap="more">加载更多服务</button>
      </template>
    </view>

    <button v-if="publisher" id="service-publish" class="salon-publish" hover-class="salon-publish-pressed" @tap="openPublisher">
      <UiIcon name="plus" :size="15" />
      <text>发布服务帖</text>
    </button>
    <LoginDialog v-if="loginDialog" @close="loginDialog = false" />
  </view>

  <!-- 详情模式 -->
  <view v-else class="screen menu-screen salon-detail-page" :style="layout">
    <BrowseToolbar title="服务详情" />
    <TimelineShare v-if="canShareDetail" />

    <LoadState :error="error" :loading="loading" @retry="refresh" />
    <template v-if="post && !error">
      <ServicePostCard :post="post" detail @like="like(post)" @comment="viewComments" />
      <view class="card service-contact">
        <button v-if="phone" id="call-service" class="primary" @tap="call">联系电话 {{ post.phone }}</button>
        <text v-else class="sub">商家暂未填写联系电话</text>
        <ContentReport kind="catalog" :source-id="post.id" />
      </view>
      <view id="service-comments" class="card">
        <text class="heading">评论 {{ post.commentCount }}</text>
        <template v-if="user">
          <textarea v-model="reply" class="service-reply" maxlength="500" placeholder="写评论…" />
          <text v-if="replyError" class="error">{{ replyError }}</text>
          <button class="small primary" :disabled="busy || !reply.trim()" @tap="comment">发表评论</button>
        </template>
        <text v-else class="sub">登录后发表评论</text>
        <view v-for="item in comments" :key="item.id" class="line">
          <text class="sub">{{ item.author }} · {{ item.createdAt.slice(0, 10) }}</text>
          <text class="body">{{ item.body }}</text>
          <ContentReport kind="serviceComment" :source-id="item.id" />
        </view>
        <text v-if="!comments.length" class="empty">暂无评论</text>
      </view>
      <LoginCard v-if="!user" />
    </template>
    <LoginDialog v-if="loginDialog" @close="loginDialog = false" />
  </view>
</template>

<style scoped>
.salon-page {
  min-height: 100vh;
  padding-bottom: calc(36px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, #faf7f2 0%, #f7f4ee 100%);
  color: #2c2118;
}
.salon-detail-page {
  background: #faf7f2;
}

.salon-page.with-publish {
  padding-bottom: calc(76px + env(safe-area-inset-bottom, 0px));
}
.salon-publish {
  position: fixed;
  z-index: 61;
  bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  margin: 0;
  padding: 8px 20px;
  border: 0;
  border-radius: 999px;
  background: #8a531f;
  color: #fffaf2;
  box-shadow: 0 4px 12px rgba(91, 55, 24, 0.22);
  font-size: 15px;
  font-weight: 650;
}
.salon-publish-pressed { background: #704319; }

.salon-hero {
  position: relative;
  overflow: hidden;
  min-height: calc(var(--tab-start, 44px) + 216px);
  display: flex;
  flex-direction: column;
}
.salon-hero-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.salon-hero-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(66, 46, 28, 0.56) 0%,
    rgba(66, 46, 28, 0.24) 44%,
    rgba(250, 247, 242, 0.28) 78%,
    #faf7f2 100%
  );
}

.salon-nav {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 0 14px;
}
.salon-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 250, 242, 0.42);
  border-radius: 50%;
  background: rgba(54, 37, 22, 0.34);
}
.salon-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #fffaf2;
  border-left: 1.8px solid #fffaf2;
  transform: rotate(45deg);
}
.salon-nav-actions {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.salon-search-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 150px;
  height: 32px;
  margin: 0;
  padding: 0 12px;
  border: 1px solid rgba(255, 250, 242, 0.45);
  border-radius: 999px;
  background: rgba(54, 37, 22, 0.32);
  color: #fffaf2;
  font-size: 12px;
}
.salon-loupe {
  position: relative;
  flex: none;
  width: 10px;
  height: 10px;
  border: 1.5px solid #fffaf2;
  border-radius: 50%;
}
.salon-loupe::after {
  content: '';
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 4px;
  height: 1.5px;
  background: #fffaf2;
  transform: rotate(45deg);
}
.salon-search-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.salon-search-bar {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 10px 0 13px;
  border: 1px solid rgba(255, 250, 242, 0.85);
  border-radius: 999px;
  background: rgba(255, 252, 247, 0.94);
}
.salon-search-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #2c2118;
  font-size: 12px;
}
.salon-search-cancel {
  flex: none;
  min-height: 24px;
  margin: 0;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #9a6529;
  font-size: 12px;
  font-weight: 650;
}

.salon-hero-copy {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 18px 20px 0;
}
.salon-eyebrow {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(255, 250, 242, 0.22);
  color: #fff8ec;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 1.2px;
}
.salon-title {
  margin-top: 7px;
  color: #fffcf7;
  font-size: 25px;
  font-weight: 750;
  letter-spacing: 1.5px;
  text-shadow: 0 4px 16px rgba(48, 30, 14, 0.45);
}
.salon-sub {
  margin-top: 4px;
  color: rgba(255, 248, 238, 0.92);
  font-size: 12px;
  text-shadow: 0 2px 8px rgba(48, 30, 14, 0.42);
}

.salon-controls {
  padding: 2px 0 10px;
}
.salon-tabs-scroll {
  width: 100%;
}
.salon-tabs {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 4px 16px 6px;
}
.salon-tab {
  position: relative;
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  min-width: 58px;
  margin: 0;
  padding: 6px 6px 5px;
  border: 1px solid transparent;
  border-radius: 15px;
  background: transparent;
  color: #7c6b5a;
  line-height: 1.25;
  white-space: nowrap;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}
.salon-tab::after { border: 0; }
.salon-tab-icon-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 1px solid #efe5d6;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 6px 14px -10px rgba(90, 62, 30, 0.24);
  transition: border-color 0.2s ease, background-color 0.2s ease, transform 0.2s ease;
}
.salon-tab-icon {
  display: block;
  width: 34px;
  height: 34px;
}
.salon-tab-label {
  font-size: 11.5px;
  font-weight: 600;
  color: #6b5a49;
}
.salon-tab.active {
  border-color: #ebd3ad;
  background: #fdf4e4;
}
.salon-tab.active .salon-tab-icon-wrap {
  border-color: #d69841;
  background: #fffaf0;
  transform: translateY(-1px);
  box-shadow: 0 8px 16px -10px rgba(176, 114, 34, 0.45);
}
.salon-tab.active .salon-tab-label {
  color: #42280f;
  font-weight: 800;
}
.salon-tab-pressed {
  opacity: 0.8;
  transform: scale(0.96);
}
.salon-region-pill {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 3px 10px;
  border: 1px solid #eadfce;
  border-radius: 999px;
  background: #fffdf9;
  color: #6b5236;
  font-size: 11px;
  font-weight: 650;
}
.salon-region-text {
  max-width: 58px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.salon-region-caret {
  font-size: 10px;
  opacity: 0.7;
}

.salon-sort-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
  padding: 0 16px;
}
.salon-sort-right {
  display: flex;
  align-items: center;
  gap: 6px;
}
.salon-sorts {
  display: flex;
  align-items: center;
  gap: 14px;
}
.salon-sort {
  min-height: 24px;
  margin: 0;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: #938373;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.3;
}
.salon-sort.active {
  color: #a96d24;
  font-weight: 750;
}

.salon-main {
  padding: 0 15px;
}
.salon-feed {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.salon-empty {
  padding: 44px 16px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.72);
  color: #8c7d6e;
  font-size: 13px;
  text-align: center;
}
.salon-more {
  width: 100%;
  min-height: 40px;
  margin-top: 14px;
  border: 1px solid #e8ddcc;
  border-radius: 999px;
  background: #fffdf9;
  color: #7c582c;
  font-size: 13px;
  font-weight: 650;
}

.service-filter-retry { margin-bottom: 9px; }
.service-contact button { width: 100%; }
.service-reply { height: 67px; margin: 8px 0; }
</style>
