<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref, watch } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { jobCityLabel } from '../../../../shared/h5-jobs.mjs'
import { servicePhone } from '../../../../shared/h5-discovery.mjs'
import {
  storeSections,
  storeSectionsOrder,
  type StoreChannel,
  type StoreSection,
} from '../../../../shared/storefront.mjs'
import { storePublicationOptions, type StorePublisher } from '../../lib/qualification-home'
import type { MerchantStoreProfile, StoreContent, StoreOverview } from '../../../../src/h5/types'
import { api, go, storeLogo, toast } from '../../lib/client'
import { listStoreDrafts } from '../../lib/drafts'
import { loadStorePermissions } from '../../lib/stores'
import { pageLoad, submitAction } from '../../lib/page'
import { channelIcons } from '../../lib/publication-channels'
import { isStoreSection } from '../../lib/store-publication'
import { useStorefrontOwner } from '../../lib/storefront-owner'
import UiIcon from '../../components/UiIcon.vue'
import LoadState from '../../components/LoadState.vue'
import StoreReviews from '../../components/StoreReviews.vue'
import StoreDetailsForm from '../../components/StoreDetailsForm.vue'
import StorefrontSettings from '../../components/StorefrontSettings.vue'
import StoreHomeDisplay from '../../components/StoreHomeDisplay.vue'
import StorePublications from '../../components/StorePublications.vue'
import StorePublicationCard from '../../components/StorePublicationCard.vue'
import StoreBusinessNav from '../../components/StoreBusinessNav.vue'
import StorePublishMenu from '../../components/StorePublishMenu.vue'
import PublisherOverview from '../../components/PublisherOverview.vue'

type Tab = 'home' | 'business' | 'content' | 'manage'
type Panel = '' | 'info' | 'qualifications' | 'display' | 'published' | 'edit'
const id = ref(''),
  tab = ref<Tab>('home'),
  panel = ref<Panel>(''),
  section = ref<StoreSection>()
const initialType = ref(''),
  legacyKind = ref(''),
  query = ref(''),
  input = ref('')
const overview = ref<StoreOverview>(),
  drafts = ref(0),
  loaded = ref(false),
  refreshKey = ref(0)
const { ownedStore, loadOwner, clearOwner } = useStorefrontOwner(id)
const store = computed(() => overview.value?.store || ownedStore.value)
const owner = computed(() => !!ownedStore.value)
const grants = computed(() => overview.value?.store.qualifications || [])
const publisher = ref<StorePublisher>()
const permissionError = ref('')
const options = computed(() => storePublicationOptions(publisher.value))
const permitted = computed(() => storeSectionsOrder.filter(section => options.value.some(item => item.section === section)))
const canCreateContent = computed(() => options.value.some(item => item.section === 'content'))
const counts = computed(() => {
  const values: Partial<Record<StoreChannel, number>> = {}
  for (const f of overview.value?.facets || []) values[f.section] = (values[f.section] || 0) + Number(f.count)
  return values
})
const available = computed(() =>
  storeSectionsOrder.filter((k) => counts.value[k] || (owner.value && permitted.value.includes(k))),
)
const home = computed(() => tab.value === 'home' && !panel.value)
const business = computed(() => tab.value === 'business' && !panel.value)
const businessCount = computed(() => storeSectionsOrder.reduce((n, key) => n + (counts.value[key] || 0), 0))
const showArrivals = computed(() => {
  const featured = overview.value?.featured
  return businessCount.value > (featured && isStoreSection(featured.section) ? 1 : 0)
})
const showList = computed(() => business.value || tab.value === 'content' || (panel.value === 'published' && owner.value))
const logoFailed = ref(false)
watch(() => [store.value?.id, store.value?.logoVersion], () => { logoFailed.value = false })
const quick = computed(() => {
  if (!owner.value) return overview.value?.quickSections || []
  return [
    ...new Set([
      ...(overview.value?.configuredSections || []),
      ...(overview.value?.quickSections || []),
      ...available.value,
    ]),
  ]
    .filter((k) => available.value.includes(k))
    .slice(0, 3)
})
const city = computed(() =>
  [store.value?.cityCode ? jobCityLabel(store.value.cityCode) : '', overview.value?.store.districtName]
    .filter(Boolean)
    .join(' · '),
)
const tabs = computed(() => {
  const items: { id: Tab; label: string; icon: string }[] = [
    { id: 'home', label: '首页', icon: 'entry-shop' },
  ]
  if (available.value.length) items.push({ id: 'business', label: '业务', icon: 'entry-services' })
  items.push({ id: 'content', label: '内容', icon: 'entry-friends' })
  if (owner.value) items.push({ id: 'manage', label: '设置', icon: 'account-settings' })
  return ownedStore.value?.enabled === false ? items.filter((i) => i.id === 'manage') : items
})
const list = ref<InstanceType<typeof StorePublications>>(),
  menu = ref<InstanceType<typeof StorePublishMenu>>()
const { busy, error: actionError, run } = submitAction()
const panelTitles: Record<Panel, string> = {
  '': '',
  info: '到店信息',
  qualifications: '已认证资质',
  display: '首页展示',
  published: '已发布内容',
  edit: '编辑门店资料',
}
const title = computed(
  () =>
    panelTitles[panel.value] ||
    (tab.value === 'business' && section.value
      ? storeSections[section.value].label
      : tab.value === 'manage'
        ? '门店设置'
        : tab.value === 'business'
          ? '门店业务'
          : tab.value === 'content'
            ? '门店内容'
            : '门店主页'),
)
watch(title, (value) => uni.setNavigationBarTitle({ title: value }), { immediate: true })
onLoad((o) => {
  id.value = o?.id || ''
  const target = o?.tab
  if (target === 'manage' || target === 'content' || target === 'business') tab.value = target
  if (target === 'feed' || target === 'story') {
    tab.value = 'content'
    if (target === 'feed') initialType.value = 'social'
    else legacyKind.value = 'story'
  }
  if (target === 'product' || target === 'service' || target === 'job') {
    tab.value = 'business'
    section.value = target === 'product' ? 'goods' : target === 'service' ? 'services' : 'jobs'
  }
  if (target === 'catalog') {
    tab.value = 'business'
    legacyKind.value = 'catalog'
  }
  if (isStoreSection(o?.section)) {
    tab.value = 'business'
    section.value = o.section
  }
  if (o?.panel && Object.prototype.hasOwnProperty.call(panelTitles, o.panel)) panel.value = o.panel as Panel
  if (['edit', 'published', 'display'].includes(panel.value)) tab.value = 'manage'
  if (o?.subtype) initialType.value = o.subtype
  if (o?.q) {
    let term = o.q
    try { term = decodeURIComponent(term) } catch { /* Keep literal percent signs in search terms. */ }
    query.value = term.trim().slice(0, 80)
    input.value = query.value
  }
})
let version = 0
async function readOverview() {
  if (!id.value) throw new Error('缺少门店信息')
  return api<StoreOverview>('/h5/catalog/storefront/' + encodeURIComponent(id.value) + '/overview')
}
const { loading, error, refresh } = pageLoad(
  async () => {
    const current = ++version
    publisher.value = undefined
    permissionError.value = ''
    if (tab.value === 'manage') {
      await loadOwner(false)
      if (current !== version) return
      if (ownedStore.value?.enabled === false) {
        overview.value = undefined
        loaded.value = true
        return
      }
    }
    const result = await readOverview()
    if (current !== version) return
    id.value = result.store.id
    overview.value = result
    if (!ownedStore.value || tab.value !== 'manage') await loadOwner(tab.value === 'manage')
    if (current !== version) return
    if (ownedStore.value?.enabled) {
      try {
        const permissions = await loadStorePermissions()
        if (current !== version) return
        if (permissions?.storeId === id.value) publisher.value = permissions
      } catch {
        if (current !== version) return
        permissionError.value = '暂时无法加载门店发布权限'
      }
    }
    if (owner.value && tab.value === 'manage') {
      const count = await listStoreDrafts(id.value)
        .then((r) => r.counts.all)
        .catch(() => 0)
      if (current !== version) return
      drafts.value = count
    }
    if (loaded.value) refreshKey.value++
    loaded.value = true
  },
  () => {
    version++
    clearOwner()
    drafts.value = 0
    publisher.value = undefined
    permissionError.value = ''
    overview.value = undefined
    loaded.value = false
    actionError.value = ''
  },
)
function clearSearch() {
  query.value = ''
  input.value = ''
}
watch(input, (value) => {
  if (!value) query.value = ''
})
function switchTab(next: Tab) {
  tab.value = next
  panel.value = ''
  section.value = undefined
  initialType.value = ''
  legacyKind.value = ''
  clearSearch()
  actionError.value = ''
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  if (next === 'manage') void refresh()
}
function drill(group: StoreSection) {
  go('storefront', { id: id.value, tab: 'business', section: group })
}
function selectSection(next?: StoreSection) {
  section.value = next
  initialType.value = ''
  legacyKind.value = ''
  actionError.value = ''
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function openPanel(value: Panel) {
  go('storefront', {
    id: id.value,
    tab: ['published', 'edit', 'display'].includes(value) ? 'manage' : 'home',
    panel: value,
  })
}
function search() {
  const term = input.value.trim().slice(0, 80)
  if (home.value) {
    switchTab('business')
  } else if (business.value) {
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  }
  input.value = query.value = term
}
function openMap() {
  const s = store.value
  if (!s) return
  go('store-map', {
    id: s.id,
    name: s.name,
    address: s.address,
    ...(s.cityCode && { cityCode: s.cityCode }),
    ...(s.location && { lat: String(s.location.latitude), lng: String(s.location.longitude) }),
  })
}
function callStore() {
  const phone = servicePhone(store.value?.phone || '')
  if (phone) uni.makePhoneCall({ phoneNumber: phone })
}
function copyId() {
  if (store.value?.publicId) uni.setClipboardData({ data: store.value.publicId })
}
function openPublish(group?: StoreChannel, type = '') {
  if (publisher.value && publisher.value.storeId === ownedStore.value?.id) menu.value?.start(group, type)
}
function recommend(item: StoreContent | null) {
  const target = ownedStore.value
  if (!target) return
  void run(async () => {
    await api('/h5/catalog/storefront/' + target.id + '/display', 'PUT', {
      featured: item ? { kind: item.kind, id: item.id } : null,
    })
    toast(item ? '已设为首页推荐' : '已恢复自动推荐')
    await refresh()
  })
}
function saveStore(profile: MerchantStoreProfile) {
  const target = ownedStore.value
  if (!target) return
  void run(async () => {
    await api('/h5/catalog/stores/mine/' + target.id, 'PUT', { ...profile })
    toast('门店资料已保存')
    uni.navigateBack({
      fail: () => {
        panel.value = ''
        void refresh()
      },
    })
  })
}
function cancelEdit() {
  uni.navigateBack({ fail: () => switchTab('manage') })
}
onReachBottom(() => list.value?.loadMore())

const share = publicShare('storefront', () => ({title:store.value?.name || '门店主页',params:{id:store.value?.id,tab:tab.value,section:tab.value==='business' ? section.value : undefined}}), { visible: () => tab.value!=='manage' })
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="storefront" :class="{ 'shop-home': home }">
    <LoadState :error="error" :loading="loading && !loaded" @retry="refresh" />

    <LoadState v-if="owner && permissionError" :error="permissionError" @retry="refresh" />
    <template v-if="store && !error && loaded">
      <template v-if="panel === 'info'">
        <view class="block"
          ><text class="store-title">{{ store.name }}</text
          ><text class="muted">{{ city }}</text>
          <button v-if="store.publicId" class="info-row" @tap="copyId">
            <text>门店 ID</text><text>{{ store.publicId }} · 复制</text>
          </button>
          <button v-if="store.address || store.location" id="storefront-open-map" class="info-row" @tap="openMap">
            <text>{{ store.address || '门店位置' }}</text
            ><text>导航 ›</text>
          </button>
          <button v-if="servicePhone(store.phone)" class="info-row" @tap="callStore">
            <text>{{ store.phone }}</text
            ><text>拨打电话 ›</text>
          </button>
        </view>
      </template>
      <template v-else-if="panel === 'qualifications'">
        <PublisherOverview kind="store" :id="store.id" />
      </template>
      <template v-else-if="tab === 'manage' && ownedStore">
        <StoreDetailsForm
          v-if="panel === 'edit'"
          :store="ownedStore"
          :busy="busy"
          :error="actionError"
          @save="saveStore"
          @cancel="cancelEdit"
        />
        <StoreHomeDisplay
          id="store-display-settings"
          v-else-if="panel === 'display' && overview && publisher"
          :overview="overview"
          :allowed="permitted"
          @saved="refresh"
          @choose="openPanel('published')"
          @unpin="recommend(null)"
        />
        <StorefrontSettings
          id="store-settings"
          v-else-if="panel !== 'published' && panel !== 'display'"
          :store="ownedStore"
          :draft-count="drafts"
          :can-recruit="permitted.includes('jobs')"
          :can-publish="!!options.length"
          edit-label="门店名称、Logo 与位置"
          @edit="openPanel('edit')"
          @published="openPanel('published')"
          @display="openPanel('display')"
        />
      </template>
      <view v-else-if="home && overview" class="shop-head">
        <view class="identity-line">
          <image
            v-if="store.logoVersion && !logoFailed"
            class="logo" :src="storeLogo(store.id, store.logoVersion)" mode="aspectFill"
            @error="logoFailed = true"
          />
          <view v-else class="logo fallback"><UiIcon name="channel-shop" :size="34" /></view>
          <view class="identity-copy">
            <text class="store-title">{{ store.name }}</text>
            <view class="trust">
              <view class="status"><view class="dot" />营业中</view>
              <button v-if="grants.length" class="qual" @tap="openPanel('qualifications')">
                {{ grants.length }} 项资质已认证 <UiIcon name="right" :size="10" />
              </button>
            </view>
          </view>
          <button v-if="servicePhone(store.phone)" class="call" @tap="callStore">联系门店</button>
        </view>
        <button id="store-visit-info" class="address" @tap="openPanel('info')">
          <UiIcon name="location" :size="14" />
          <text>{{ store.address || city || '到店信息' }}</text>
          <UiIcon name="right" :size="11" />
        </button>
      </view>

      <view v-if="overview && (showList || (home && businessCount))" :class="{ 'catalog-bar': business }">
        <view class="search">
          <UiIcon name="search" :size="15" />
          <input
            v-model="input"
            :always-embed="true"
            maxlength="80"
            :placeholder="panel === 'published' ? '搜索已发布内容'
              : tab === 'content' ? '搜索动态或创作'
              : section ? '搜索' + storeSections[section].label : '搜索店内商品、服务和其他业务'"
            confirm-type="search"
            @confirm="search"
          />
          <button v-if="input || query" class="clear" aria-label="清除搜索" @tap="clearSearch">×</button>
          <button id="store-search-submit" @tap="search">{{ home ? '搜本店' : '搜索' }}</button>
        </view>
        <StoreBusinessNav
          v-if="business && available.length"
          :sections="available" :selected="section" :counts="counts"
          @select="selectSection"
        />
      </view>

      <template v-if="home && overview">
        <view v-if="quick.length" class="quick-grid">
          <button v-for="key in quick" :key="key" :id="'quick-' + key" @tap="drill(key)">
            <UiIcon :name="channelIcons[key]" :size="37" />
            <text>{{ storeSections[key].label }}</text>
          </button>
          <button id="quick-all" @tap="switchTab('business')">
            <view class="all-icon"><view/><view/><view/><view/></view>
            <text>全部业务</text>
          </button>
        </view>
        <view v-if="overview.featured" class="spotlight">
          <StorePublicationCard :item="overview.featured" featured />
        </view>
        <view v-if="showArrivals" class="section">
          <view class="section-head">
            <text class="heading">店铺上新</text>
            <button @tap="switchTab('business')">查看全部 <UiIcon name="right" :size="11" /></button>
          </view>
          <StorePublications
            :store-id="store.id" :facets="overview.facets" :featured="overview.featured"
            :refresh-key="refreshKey" preview storefront-grid
          />
        </view>
        <view v-if="overview.recent" class="section">
          <view class="section-head">
            <text class="heading">门店动态</text>
            <button @tap="switchTab('content')">全部内容 <UiIcon name="right" :size="11" /></button>
          </view>
          <StorePublicationCard :item="overview.recent" />
        </view>
        <button
          v-if="!quick.length && !overview.recent && !overview.featured"
          class="block first-content"
          @tap="canCreateContent ? openPublish('content') : switchTab('content')"
        >
          {{ canCreateContent ? '发布第一条门店内容' : '查看门店内容' }} ›
        </button>
        <StoreReviews :store-id="id" :owner="owner" />
      </template>
      <template v-if="showList && overview">
        <StorePublications
          id="store-list"
          :storefront-grid="business"
          :total="section ? counts[section] || 0 : businessCount"
          ref="list"
          :store-id="store.id"
          :facets="overview.facets"
          :group="tab === 'content' ? 'content' : section"
          :query="query"
          :owner="owner"
          :legacy-kind="legacyKind"
          :initial-type="initialType"
          :refresh-key="refreshKey"
          :manage="panel === 'published'"
          :pinned="overview.pinned"
          :featured="overview.featured"
          :busy="busy"
          :publication-options="options"
          @publish="openPublish(tab === 'content' ? 'content' : section, $event)"
          @recommend="recommend"
          @changed="refresh"
        />
      </template>
      <text v-if="actionError && panel !== 'edit'" class="error">{{ actionError }}</text>
      <StorePublishMenu v-if="publisher" id="publish-menu" ref="menu" :publisher="publisher" />
      <view class="dock"
        ><button
          v-for="item in tabs"
          :key="item.id"
          :id="'storefront-tab-' + item.id"
          :class="{ current: tab === item.id }"
          @tap="switchTab(item.id)"
        >
          <UiIcon :name="item.icon" :size="19" /><text>{{ item.label }}</text>
        </button></view
      >
    </template>
  </view>
</template>

<style scoped>
.storefront {
  --gutter: 14px;
  min-height: 100vh;
  padding: 12px var(--gutter) calc(86px + env(safe-area-inset-bottom));
  background: var(--canvas);
  color: var(--ink);
}
.shop-home {
  background: linear-gradient(180deg, var(--accent-header), #dceacb 145px, var(--canvas) 305px);
}
.block {
  padding: 14px;
  border-radius: 16px;
  background: #fff;
  border: 1px solid var(--border);
}
.identity-line, .trust, .status, .qual, .address, .quick-grid, .section-head,
.section-head button, .search, .dock, .fallback {
  display: flex;
  align-items: center;
}
.identity-line { gap: 11px }
.identity-copy { min-width: 0; flex: 1 }
.logo {
  display: block;
  flex: none;
  width: 55px;
  height: 55px;
  border: 2px solid white;
  border-radius: 16px;
  box-shadow: 0 3px 8px rgba(38, 61, 29, .08);
  background: white;
}
.fallback { display: flex; justify-content: center }
.store-title {
  display: block;
  font-size: 20px;
  font-weight: 800;
  line-height: 1.3;
  color: #1e341b;
  overflow-wrap: anywhere;
}
.identity-copy .store-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.muted { display: block; font-size: 12px; color: var(--muted) }
.trust {
  gap: 8px;
  margin-top: 3px;
  color: #365632;
  font-size: 11px;
  flex-wrap: wrap;
}
.status { gap: 4px; white-space: nowrap }
.dot { width: 6px; height: 6px; background: #3b824d; border-radius: 50% }
.shop-head button, .section-head button, .quick-grid button, .search button, .dock button {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  line-height: 1.4;
  white-space: nowrap;
  border-radius: 0;
}
.shop-head .qual {
  gap: 2px;
  padding: 3px 0 3px 8px;
  border-left: 1px solid rgba(63, 93, 41, .22);
  font-size: 11px;
  color: #365632;
  font-weight: 600;
}
.shop-head .call {
  flex: none;
  padding: 9px 14px;
  border-radius: 22px;
  color: white;
  background: #335b34;
  font-size: 12px;
}
.shop-head .address {
  max-width: 100%;
  padding: 11px 0 12px;
  gap: 5px;
  text-align: left;
  font-size: 12px;
  font-weight: 500;
  color: #405438;
}
.address text { overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
.quick-grid {
  padding: 10px 4px;
  background: #fff;
  border-radius: 18px;
  box-shadow: 0 3px 12px rgba(56, 80, 38, .035);
}
.quick-grid button {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 5px;
  flex: 1;
  padding: 3px 0;
  min-width: 0;
  font-weight: 600;
  font-size: 12px;
}
.all-icon {
  width: 37px;
  height: 37px;
  display: grid;
  place-content: center;
  grid-template-columns: repeat(2, 11px);
  grid-template-rows: repeat(2, 11px);
  gap: 3px;
}
.all-icon view {
  border-radius: 4px;
  background: linear-gradient(135deg, #b3cf90, #639155);
}
.all-icon view:last-child { border-radius: 50%; background: linear-gradient(135deg, #ffdd8b, #e89f4f) }
.spotlight { margin-top: 12px }
.section, .first-content { margin-top: 17px }
.section-head {
  justify-content: space-between;
  margin: 0 2px 9px;
}
.heading {
  margin: 0;
  font-weight: 750;
  font-size: 17px;
}
.section-head button {
  gap: 4px;
  font-weight: 500;
  color: var(--muted);
  font-size: 12px;
  padding: 5px 0 5px 10px;
}
.info-row {
  margin: 0;
  border: 0;
  justify-content: space-between;
  gap: 12px;
  display: flex;
  align-items: center;
  width: 100%;
  padding: 14px 0;
  background: transparent;
  border-top: 1px solid var(--border);
  border-radius: 0;
  font-size: 14px;
  text-align: left;
}
.info-row text:last-child {
  color: var(--accent-ink);
  white-space: nowrap;
}
.block > .muted {
  margin: 5px 0 12px;
}
.catalog-bar {
  position: sticky;
  top: 0;
  z-index: 15;
  margin: -12px calc(0px - var(--gutter)) 0;
  padding: 8px var(--gutter) 0;
  background: linear-gradient(var(--accent-header) 0, #ebf2e1 55px, var(--canvas) 94px);
}
.search {
  gap: 7px;
  padding: 3px 4px 3px 13px;
  margin-bottom: 12px;
  border-radius: 24px;
  background: #fff;
}
.catalog-bar .search { margin-bottom: 4px }
.search input {
  border: 0;
  border-radius: 0;
  padding: 0;
  background: transparent;
  min-width: 0;
  min-height: 34px;
  flex: 1;
  height: 34px;
  line-height: 20px;
  font-size: 13px;
}
.search button {
  border-radius: 18px;
  background: #385d33;
  color: #fff;
  font-size: 13px;
  padding: 7px 15px;
}
.search .clear {
  background: transparent;
  color: var(--muted);
  font-size: 20px;
  font-weight: 400;
  padding: 0 4px;
}
.dock {
  position: fixed;
  z-index: 45;
  left: 0;
  right: 0;
  bottom: 0;
  justify-content: space-evenly;
  padding: 6px 10px calc(6px + env(safe-area-inset-bottom));
  background: #fff;
  border-top: 1px solid var(--border);
}
.dock button {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  white-space: nowrap;
  min-height: 43px;
  border-radius: 12px;
  background: transparent;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.4;
  padding: 4px;
}
.dock .current {
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-weight: 750;
}
.first-content {
  width: 100%;
  text-align: left;
  color: var(--accent-ink);
}
@media (max-width: 345px) {
  .storefront { --gutter: 10px }
  .shop-head .call { padding: 8px 10px }
  .identity-line { gap: 8px }
  .identity-copy .store-title { font-size: 18px }
  .trust { gap: 5px }
  .quick-grid button { font-size: 11px }
}
</style>
