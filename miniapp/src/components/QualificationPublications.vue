<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import type { Listing } from '../../../src/h5/business'
import type { StoreContent } from '../../../src/h5/types'
import { money } from '../lib/cart'
import { activityImage, formatActivityFee, formatActivityRange, listActivities, type OfflineActivity } from '../lib/activities'
import { api, go, message, productCover, publicImage } from '../lib/client'
import type { HomeSection, RetailFormat } from '../lib/qualification-home'
import DirectoryListing from './DirectoryListing.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ id: string; storeId: string | null; section: HomeSection; revision: number }>()
const pages: Record<RetailFormat, string> = {product: 'directory', post: 'feed', job: 'jobs', story: 'stories'}
type Entry =
  | { id: string; listing: Listing; retail?: undefined; activity?: undefined }
  | { id: string; retail: StoreContent; listing?: undefined; activity?: undefined }
  | { id: string; activity: OfflineActivity; listing?: undefined; retail?: undefined }
const entries = ref<Entry[]>([]), loading = ref(false), error = ref(''), more = ref(false)
let page = 1, sequence = 0

async function fetchPage(number: number): Promise<{ entries: Entry[]; hasMore: boolean }> {
  if (props.section.id === 'offlineActivity') {
    if (number > 1) return { entries: [], hasMore: false }
    const result = await listActivities({ qualificationId: props.id })
    return { entries: result.activities.map(activity => ({ id: activity.id, activity })), hasMore: false }
  }
  if (props.section.retail && props.storeId) {
    const result = await api<{items: StoreContent[]; hasMore: boolean}>(
      '/h5/catalog/storefront/' + encodeURIComponent(props.storeId) + '?kind=' + props.section.retail + '&page=' + number)
    return {entries: result.items.map(retail => ({id: retail.id, retail})), hasMore: result.hasMore}
  }
  const result = await api<{listings: Listing[]; hasMore: boolean}>(
    '/h5/catalog?qualificationId=' + encodeURIComponent(props.id) + '&' + props.section.catalogFilter + '&page=' + number)
  return {entries: result.listings.map(listing => ({id: listing.id, listing})), hasMore: result.hasMore}
}
async function load(reset = false) {
  if (!reset && (loading.value || (page > 1 && !more.value))) return
  const request = ++sequence
  if (reset) { entries.value = []; page = 1; more.value = false }
  loading.value = true; error.value = ''
  try {
    const result = await fetchPage(page)
    if (request !== sequence) return
    const seen = new Set(entries.value.map(entry => entry.id))
    entries.value.push(...result.entries.filter(entry => !seen.has(entry.id)))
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
  const paths = {post: 'posts/' + item.id + '/image', job: 'jobs/' + item.id + '/images/1', story: 'stories/' + item.id + '/cover'}
  if (item.kind === 'post' || item.kind === 'job' || item.kind === 'story') return publicImage('/h5/' + paths[item.kind])
  return ''
}
function open(item: StoreContent) {
  const kind = props.section.retail
  if (kind) go(pages[kind], {id: item.id, ...(kind === 'product' && {module: 'shop'})})
}
</script>
<template>
  <view v-if="entries.length" class="browse-grid">
    <template v-for="entry in entries" :key="entry.id">
      <DirectoryListing v-if="entry.listing" :listing="entry.listing" />
      <button v-else-if="entry.activity" class="browse-card retail-item" @tap="go('activity-detail', { id: entry.activity.id })">
        <image v-if="entry.activity.imageCount" class="browse-card-cover" :src="activityImage(entry.activity.id, 1)" mode="aspectFill" lazy-load />
        <view v-else class="browse-card-cover fallback"><UiIcon name="account-appointments" :size="26" /></view>
        <view class="browse-card-copy">
          <text class="browse-card-title">{{ entry.activity.title }}</text>
          <text class="browse-card-meta">
            {{ formatActivityFee(entry.activity.priceCents) }} · {{ formatActivityRange(entry.activity.startsAt, entry.activity.endsAt) }}
          </text>
        </view>
      </button>
      <button v-else-if="entry.retail" class="browse-card retail-item" @tap="open(entry.retail)">
        <image v-if="entry.retail.hasCover" class="browse-card-cover" :src="cover(entry.retail)" mode="aspectFill" lazy-load />
        <view v-else class="browse-card-cover fallback"><UiIcon :name="section.icon" :size="26" /></view>
        <view class="browse-card-copy"><text class="browse-card-title">{{ entry.retail.title }}</text>
          <text class="browse-card-meta">{{ entry.retail.priceCents != null ? money(entry.retail.priceCents) : entry.retail.excerpt }}</text></view>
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
