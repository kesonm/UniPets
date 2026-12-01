<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StoreContent } from '../../../src/h5/types'
import { api, go, message, productCover, publicImage } from '../lib/client'
import { money } from '../lib/cart'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ storeId:string }>()
const formats = {
  product: {label:'商品', page:'directory', icon:'entry-shop'},
  post: {label:'动态', page:'feed', icon:'entry-friends'},
  job: {label:'招聘', page:'jobs', icon:'entry-jobs'},
  story: {label:'创作', page:'stories', icon:'entry-stories'},
} as const
type Format = keyof typeof formats
const kind = ref<Format>('product'), items = ref<StoreContent[]>([])
const more = ref(false), loading = ref(false), error = ref(''), page = ref(1)
const format = computed(() => formats[kind.value])
let version = 0
async function load(append = false) {
  if (append && (loading.value || !more.value)) return
  const request = ++version
  if (!append) { items.value=[]; page.value=1; more.value=false }
  error.value=''; loading.value=true
  try {
    const response = await api<{items:StoreContent[];hasMore:boolean}>('/h5/catalog/storefront/'+encodeURIComponent(props.storeId)+'?kind='+kind.value+'&page='+page.value)
    if (request !== version) return
    const seen = new Set(items.value.map(i=>i.id))
    items.value.push(...response.items.filter(i=>!seen.has(i.id))); more.value=response.hasMore; page.value++
  } catch (cause) { if (request===version) error.value=message(cause) }
  finally { if(request===version) loading.value=false }
}
watch(()=>[props.storeId,kind.value],()=>load(),{immediate:true})
function cover(item:StoreContent) {
  if (kind.value==='product') return productCover(item.id)
  const paths={post:'posts/'+item.id+'/image',job:'jobs/'+item.id+'/images/1',story:'stories/'+item.id+'/cover'}
  return publicImage('/h5/'+paths[kind.value])
}
function open(item:StoreContent) {
  go(format.value.page,{id:item.id,...(kind.value==='product'?{module:'shop'}:{})})
}
</script>
<template>
  <view class="formats">
    <button v-for="(value,key) in formats" :key="key" class="format" :class="{active:kind===key}" @tap="kind=key">{{ value.label }}</button>
  </view>
  <view v-if="items.length" class="browse-grid"><button v-for="item in items" :key="item.id" class="browse-card retail-item" @tap="open(item)">
    <image v-if="item.hasCover" class="browse-card-cover" :src="cover(item)" mode="aspectFill" lazy-load />
    <view v-else class="browse-card-cover fallback"><UiIcon :name="format.icon" :size="26" /></view>
    <view class="browse-card-copy"><text class="browse-card-title">{{ item.title }}</text><text class="browse-card-meta">{{ item.priceCents != null ? money(item.priceCents) : item.excerpt }}</text></view>
  </button></view>
  <text v-if="loading" class="empty">正在加载…</text>
  <button v-else-if="error" class="small" @tap="load(items.length>0)">加载失败，点击重试</button>
  <view v-else-if="!items.length" class="card empty-card">暂无已发布的{{ format.label }}</view>
  <button v-else-if="more" class="text-button" @tap="load(true)">查看更多</button>
</template>
<style scoped>
.formats { display:flex; gap:6px; margin:10px 0; }
.format { padding:5px 13px; min-height:34px; border:0; border-radius:18px; background:transparent; font-size:13px; }
.format.active { background:#ffedb3; font-weight:700; }
.retail-item { display:block; padding:0; text-align:left; }
.fallback { display:flex; align-items:center; justify-content:center; }
</style>
