<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage } from '@dcloudio/uni-app'
import type { MerchantStoreProfile, PublicStore, StoreContent, StoreContentKind } from '../../../../src/h5/types'
import { servicePhone } from '../../../../shared/h5-discovery.mjs'
import { jobCityLabel } from '../../../../shared/h5-jobs.mjs'
import ChoiceField from '../../components/ChoiceField.vue'
import LoadState from '../../components/LoadState.vue'
import PublisherOverview from '../../components/PublisherOverview.vue'
import UiIcon from '../../components/UiIcon.vue'
import { money } from '../../lib/cart'
import { api, go, message, productCover, publicImage, servicePostImage, toast } from '../../lib/client'
import { pageLoad, submitAction } from '../../lib/page'
import { useStorefrontOwner } from '../../lib/storefront-owner'
import StoreDetailsForm from '../../components/StoreDetailsForm.vue'
import StorefrontSettings from '../../components/StorefrontSettings.vue'

const id = ref('')
type StorefrontTab = 'product' | 'service' | 'catalog' | 'feed' | 'manage'
const activeTab = ref<StorefrontTab>('product')
const feedKind = ref<StoreContentKind>('post')
const kind = computed(() => activeTab.value === 'feed' ? feedKind.value : activeTab.value)
const publicStore = ref<PublicStore>()
const { ownedStore, loadOwner, clearOwner } = useStorefrontOwner(id)
const isOwner = computed(() => Boolean(ownedStore.value))
const store = computed(() => activeTab.value === 'manage' ? ownedStore.value : publicStore.value)
const editingStore = ref(false)
const { run: runSave, busy: savingStore, error: saveStoreError } = submitAction()
const entries = ref<StoreContent[]>([])
const nextPage = ref(2)
const hasMore = ref(false)
const paging = ref(false)
const pagingError = ref('')
let version = 0

const kinds = {
  product: {label:'商品',icon:'entry-shop',page:'directory'},
  service: {label:'服务',icon:'entry-services',page:'services'},
  job: {label:'招聘',icon:'entry-jobs',page:'jobs'},
  post: {label:'动态',icon:'entry-friends',page:'feed'},
  story: {label:'短剧',icon:'entry-stories',page:'stories'},
  catalog: {label:'项目',icon:'entry-education',page:'directory'},
}
const feedFilters = (['post','story','job'] as const).map(id => ({ id, label: kinds[id].label }))
const navTabs = computed(() => {
  const base: { id: StorefrontTab; label: string; icon: string }[] = [
    { id: 'product', label: '商品', icon: 'entry-shop' },
    { id: 'service', label: '服务', icon: 'entry-services' },
    { id: 'catalog', label: '项目', icon: 'entry-education' },
    { id: 'feed', label: '动态', icon: 'entry-friends' },
  ]
  if (isOwner.value) base.push({ id: 'manage', label: '设置', icon: 'account-settings' })
  return ownedStore.value?.enabled === false ? base.filter(item => item.id === 'manage') : base
})

onLoad(options => {
  id.value = options?.id || ''
  if (options?.tab === 'manage' || options?.tab === 'catalog' || options?.tab === 'service' || options?.tab === 'feed' || options?.tab === 'product') {
    activeTab.value = options.tab
  }
})
onShareAppMessage(() => ({title:store.value?.name || '拼宠宠门店',path:'/pages/storefront/index?id='+encodeURIComponent(id.value)}))

async function fetchPage(page: number) {
  if (!id.value) throw new Error('门店不存在')
  const current = ++version
  const scope = kind.value ? '&kind='+encodeURIComponent(kind.value) : ''
  const result = await api<{store:PublicStore;items:StoreContent[];hasMore:boolean}>(
    '/h5/catalog/storefront/'+encodeURIComponent(id.value)+'?page='+page+scope,
  )
  if (current !== version) return
  publicStore.value = result.store
  const seen = new Set(entries.value.map(entry => entry.kind+':'+entry.id))
  entries.value = page === 1 ? result.items : [...entries.value,...result.items.filter(entry => !seen.has(entry.kind+':'+entry.id))]
  nextPage.value = page + 1
  hasMore.value = result.hasMore
}
const { loading, error, refresh } = pageLoad(async () => {
  if (editingStore.value && ownedStore.value) return
  if (activeTab.value === 'manage') await loadOwner(true)
  else await Promise.all([fetchPage(1), loadOwner(false)])
}, () => {
  clearOwner()
  editingStore.value = false
})

function setFeedKind(value: string) {
  if (value === 'post' || value === 'story' || value === 'job') feedKind.value = value
}
function selectTab(tab: StorefrontTab) {
  if (tab === 'manage' && !isOwner.value) return
  activeTab.value = tab
}
watch(kind, () => {
  version++
  entries.value = []
  pagingError.value = ''
  hasMore.value = false
  if (activeTab.value !== 'manage' && (publicStore.value || isOwner.value)) void refresh()
})
onReachBottom(() => { if (activeTab.value !== 'manage') void more() })

async function more() {
  if (!hasMore.value || loading.value || paging.value) return
  paging.value = true
  pagingError.value = ''
  try {
    await fetchPage(nextPage.value)
  } catch (cause) {
    pagingError.value = message(cause)
  } finally {
    paging.value = false
  }
}

function cover(entry: StoreContent) {
  if (entry.kind === 'product') return productCover(entry.id)
  if (entry.kind === 'service') return servicePostImage(entry.id)
  const paths: Partial<Record<StoreContentKind,string>> = {job:'jobs',post:'posts',story:'stories'}
  const suffix = entry.kind === 'job' ? '/images/1' : entry.kind === 'post' ? '/image' : '/cover'
  return paths[entry.kind] ? publicImage('/h5/'+paths[entry.kind]+'/'+entry.id+suffix) : ''
}
function open(entry: StoreContent) {
  const module = entry.kind === 'product' ? 'shop' : entry.module
  go(kinds[entry.kind].page,{id:entry.id,...(module ? {module} : {})})
}
function excerpt(value: string) {
  return value.replace(/\s+/g,' ').trim()
}
function call() {
  const phoneNumber = servicePhone(store.value?.phone || '')
  if (phoneNumber) uni.makePhoneCall({phoneNumber})
}
function saveStoreProfile(profile: MerchantStoreProfile) {
  const target = ownedStore.value
  if (!target) return
  return runSave(async () => {
    await api('/h5/catalog/stores/mine/' + target.id, 'PUT', { ...profile })
    editingStore.value = false
    await refresh()
    toast('门店资料已保存')
  })
}
</script>

<template>
  <view class="screen storefront">
    <view v-if="store && !editingStore" class="storefront-header">
      <view class="storefront-icon"><UiIcon name="entry-shop" :size="25" /></view>
      <view class="grow">
        <text class="storefront-name">{{ store.name }}</text>
        <text v-if="store.cityCode || store.address" class="sub">{{ [jobCityLabel(store.cityCode),store.address].filter(Boolean).join(' · ') }}</text>
      </view>
      <button v-if="servicePhone(store.phone)" class="small storefront-contact" @tap="call">联系门店</button>
    </view>
    <PublisherOverview v-if="store && activeTab !== 'manage'" kind="store" :id="id"/>
    <view v-if="store && activeTab === 'feed'" class="browse-filters storefront-filters">
      <ChoiceField :model-value="feedKind" :options="feedFilters" appearance="filter" @update:model-value="setFeedKind" />
    </view>
    <LoadState :loading="loading && !store" :error="error" @retry="refresh" />
    <template v-if="activeTab === 'manage' && ownedStore && !error">
      <StoreDetailsForm v-if="editingStore" :store="ownedStore" :busy="savingStore" :error="saveStoreError"
        @cancel="editingStore = false" @save="saveStoreProfile" />
      <StorefrontSettings v-else :store="ownedStore" @edit="editingStore = true" />
    </template>
    <template v-if="activeTab !== 'manage' && !loading && !error && store">
      <view v-if="entries.length" class="browse-grid">
        <button v-for="entry in entries" :key="entry.kind+':'+entry.id" class="browse-card storefront-card" @tap="open(entry)">
          <image v-if="entry.hasCover" class="browse-card-cover" :src="cover(entry)" mode="aspectFill" lazy-load />
          <view v-else class="browse-card-cover storefront-placeholder" :class="'storefront-'+entry.kind">
            <UiIcon :name="kinds[entry.kind].icon" :size="29" />
          </view>
          <view class="browse-card-copy">
            <text class="browse-card-title">{{ entry.title }}</text>
            <text v-if="entry.excerpt" class="browse-card-meta">{{ excerpt(entry.excerpt) }}</text>
            <view class="storefront-card-foot">
              <text>{{ kinds[entry.kind].label }}</text>
              <text v-if="entry.priceCents !== null" class="storefront-price">{{ money(entry.priceCents) }}</text>
            </view>
          </view>
        </button>
      </view>
      <view v-else class="card empty-card">暂无已发布内容</view>
      <text v-if="pagingError" class="error">{{ pagingError }}</text>
      <button v-if="hasMore" class="text-button storefront-more" :disabled="paging" :loading="paging" @tap="more">加载更多</button>
    </template>
    <view v-if="store && !editingStore" class="storefront-tabbar" role="tablist" aria-label="门店导航">
      <button
        v-for="item in navTabs"
        :id="'storefront-tab-' + item.id"
        :key="item.id"
        :class="['storefront-tab', { active: activeTab === item.id }]"
        :aria-pressed="activeTab === item.id"
        @tap="selectTab(item.id)"
      >
        <view class="storefront-tab-icon">
          <UiIcon :name="item.icon" :size="19" />
        </view>
        <text>{{ item.label }}</text>
      </button>
    </view>
  </view>
</template>

<style scoped>
.storefront { padding-bottom: calc(82px + env(safe-area-inset-bottom, 0px)); }
.storefront-tabbar {
  position: fixed;
  z-index: 30;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  max-width: 500px;
  margin: auto;
  padding: 4px 6px env(safe-area-inset-bottom, 0px);
  min-height: calc(62px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--border);
  background: #fff;
  box-shadow: 0 -4px 16px rgba(38, 51, 36, 0.05);
}
.storefront-tab {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px 0 5px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 11px;
  font-weight: 650;
  line-height: 16px;
}
.storefront-tab-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 30px;
  border-radius: 14px;
}
.storefront-tab.active { color: var(--ink); font-weight: 850; }
.storefront-tab.active .storefront-tab-icon { background: var(--accent); }
.storefront-header { display:flex; align-items:center; gap:10px; padding:5px 0 16px; border-bottom:1px solid var(--border); }
.storefront-icon { display:grid; place-items:center; flex:none; width:45px; height:45px; border-radius:13px; background:var(--accent-soft); }
.storefront-name { display:block; overflow-wrap:anywhere; font-size:19px; font-weight:800; }
.storefront-header .sub { margin-top:4px; overflow-wrap:anywhere; }
.storefront-contact { flex:none; padding:4px 8px; font-size:12px; }
.storefront-filters { margin:4px 0 8px; }
.storefront-card { display:block; width:100%; padding:0; text-align:left; }
.storefront-service { background:#eaf4e8; }
.storefront-job { background:#f0eafb; }
.storefront-post { background:#feeaf1; }
.storefront-story { background:#e9effb; }
.storefront-card-foot { display:flex; align-items:baseline; justify-content:space-between; gap:4px; color:var(--muted); font-size:11px; }
.storefront-price { color:#a94b20; white-space:nowrap; font-size:13px; font-weight:750; }
.storefront-more { display:flex; margin:8px auto 0; }
</style>
