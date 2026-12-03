<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import type { Listing } from '../../../src/h5/business'
import type { StoreContent } from '../../../src/h5/types'
import type { StoreJob } from '../../../shared/h5-jobs.mjs'
import { educationTaskCover, formatTuition, listEducationTasks, type EducationTask } from '../lib/education'
import { money } from '../lib/cart'
import { activityImage, formatActivityFee, formatActivityRange, listActivities, type OfflineActivity } from '../lib/activities'
import { api, go, message, productCover, publicImage } from '../lib/client'
import type { HomeSection, RetailFormat } from '../lib/qualification-home'
import DirectoryListing from './DirectoryListing.vue'
import JobCard from './JobCard.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ id: string; storeId: string | null; section: HomeSection; revision: number }>()
const pages: Record<RetailFormat, string> = {product: 'directory', post: 'feed', story: 'stories'}
type Entry =
  | { kind: 'listing'; item: Listing }
  | { kind: 'retail'; item: StoreContent }
  | { kind: 'activity'; item: OfflineActivity }
  | { kind: 'task'; item: EducationTask }
  | { kind: 'job'; item: StoreJob }
const entries = ref<Entry[]>([]), loading = ref(false), error = ref(''), more = ref(false)
let page = 1, sequence = 0

async function fetchPage(number: number): Promise<{ entries: Entry[]; hasMore: boolean }> {
  if (props.section.id === 'offlineActivity') {
    const result = await listActivities({ qualificationId: props.id, page: number })
    return { entries: result.activities.map(item => ({ kind: 'activity', item })), hasMore: result.hasMore }
  }
  if (props.section.id === 'job') {
    const result = await api<{items: StoreJob[]; hasMore: boolean}>('/h5/jobs?qualificationId=' + encodeURIComponent(props.id) + '&page=' + number)
    return { entries: result.items.map(item => ({ kind: 'job', item })), hasMore: result.hasMore }
  }
  if (props.section.retail && props.storeId) {
    const result = await api<{items: StoreContent[]; hasMore: boolean}>(
      '/h5/catalog/storefront/' + encodeURIComponent(props.storeId) + '?kind=' + props.section.retail + '&page=' + number)
    return {entries: result.items.map(item => ({kind: 'retail', item})), hasMore: result.hasMore}
  }
  const catalog = api<{listings: Listing[]; hasMore: boolean}>(
    '/h5/catalog?qualificationId=' + encodeURIComponent(props.id) + '&' + props.section.catalogFilter + '&page=' + number)
  const [result, lessons] = await Promise.all([catalog, props.section.actions.includes('eduTask')
    ? listEducationTasks({ qualificationId: props.id, page: number }) : undefined])
  const items: Entry[] = result.listings.map(item => ({kind: 'listing', item}))
  if (lessons) {
    items.unshift(...lessons.tasks.map(item => ({kind: 'task' as const, item})))
  }
  return {entries: items, hasMore: result.hasMore || !!lessons?.hasMore}
}
async function load(reset = false) {
  if (!reset && (loading.value || (page > 1 && !more.value))) return
  const request = ++sequence
  if (reset) { entries.value = []; page = 1; more.value = false }
  loading.value = true; error.value = ''
  try {
    const result = await fetchPage(page)
    if (request !== sequence) return
    const seen = new Set(entries.value.map(entry => entry.kind + entry.item.id))
    entries.value.push(...result.entries.filter(entry => !seen.has(entry.kind + entry.item.id)))
    more.value = result.hasMore
    page++
  } catch (cause) { if (request === sequence) error.value = message(cause) }
  finally { if (request === sequence) loading.value = false }
}
watch(() => [props.id, props.storeId, props.section.id, props.revision], () => load(true), {immediate: true})
onBeforeUnmount(() => { sequence++ })
defineExpose({ loadMore: () => { if (more.value && !error.value) void load() } })

function cover(item: StoreContent) {
  if (item.kind === 'product') return productCover(item.id)
  const paths = {post: 'posts/' + item.id + '/image', story: 'stories/' + item.id + '/cover'}
  if (item.kind === 'post' || item.kind === 'story') return publicImage('/h5/' + paths[item.kind])
  return ''
}
function open(item: StoreContent) {
  const kind = props.section.retail
  if (kind) go(pages[kind], {id: item.id, ...(kind === 'product' && {module: 'shop'})})
}
</script>
<template>
  <view v-if="entries.length" class="browse-grid">
    <template v-for="entry in entries" :key="entry.kind + entry.item.id">
      <DirectoryListing v-if="entry.kind === 'listing'" :listing="entry.item" />
      <JobCard v-else-if="entry.kind === 'job'" :job="entry.item" />
      <button v-else-if="entry.kind === 'task'" class="browse-card retail-item" @tap="go('education-task', { id: entry.item.id })">
        <image v-if="entry.item.hasCover" class="browse-card-cover" :src="educationTaskCover(entry.item.id)" mode="aspectFill" lazy-load />
        <view v-else class="browse-card-cover fallback"><UiIcon name="entry-education" :size="26" /></view>
        <view class="browse-card-copy"><text class="browse-card-title">{{ entry.item.title }}</text>
          <text class="browse-card-meta">学习任务 · {{ entry.item.stepCount }} 项 · {{ formatTuition(entry.item.priceCents) }}</text>
        </view>
      </button>
      <button v-else-if="entry.kind === 'activity'" class="browse-card retail-item" @tap="go('activity-detail', { id: entry.item.id })">
        <image v-if="entry.item.imageCount" class="browse-card-cover" :src="activityImage(entry.item.id, 1)" mode="aspectFill" lazy-load />
        <view v-else class="browse-card-cover fallback"><UiIcon name="account-appointments" :size="26" /></view>
        <view class="browse-card-copy">
          <text class="browse-card-title">{{ entry.item.title }}</text>
          <text class="browse-card-meta">
            {{ formatActivityFee(entry.item.priceCents) }} · {{ formatActivityRange(entry.item.startsAt, entry.item.endsAt) }}
          </text>
        </view>
      </button>
      <button v-else class="browse-card retail-item" @tap="open(entry.item)">
        <image v-if="entry.item.hasCover" class="browse-card-cover" :src="cover(entry.item)" mode="aspectFill" lazy-load />
        <view v-else class="browse-card-cover fallback"><UiIcon :name="section.icon" :size="26" /></view>
        <view class="browse-card-copy"><text class="browse-card-title">{{ entry.item.title }}</text>
          <text class="browse-card-meta">{{ entry.item.priceCents != null ? money(entry.item.priceCents) : entry.item.excerpt }}</text></view>
      </button>
    </template>
  </view>
  <text v-if="loading" class="empty">正在加载…</text>
  <button v-else-if="error" class="text-button more" @tap="load()">{{ error }} · 重试</button>
  <view v-else-if="!entries.length" class="empty-section">
    <view class="empty-icon"><UiIcon :name="section.icon" :size="23" /></view>
    <text>暂无已发布的{{ section.label }}</text>
  </view>
  <button v-else-if="more" class="text-button more" @tap="load()">查看更多</button>
</template>
<style scoped>
.retail-item { display:block; padding:0; text-align:left; }
.fallback,.empty-section,.empty-icon { display:flex; align-items:center; justify-content:center; }
.empty-section { flex-direction:column; gap:10px; min-height:148px; border:1px solid var(--border); border-radius:16px; background:var(--paper); color:var(--muted); font-size:13px; }
.empty-icon { width:42px; height:42px; border-radius:50%; background:var(--canvas); }
.more { margin:12px auto; }
</style>
