<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref, watch } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { jobCityLabel } from '../../../../shared/h5-jobs.mjs'
import { servicePhone } from '../../../../shared/h5-discovery.mjs'
import {
  storeSections,
  storeSectionGroups,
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
const visibleGroups = computed(() =>
  storeSectionGroups
    .map((g) => ({ ...g, sections: g.sections.filter((k) => available.value.includes(k)) }))
    .filter((g) => g.sections.length),
)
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
function openPanel(value: Panel) {
  go('storefront', {
    id: id.value,
    tab: ['published', 'edit', 'display'].includes(value) ? 'manage' : 'home',
    panel: value,
  })
}
function search() {
  query.value = input.value.trim().slice(0, 80)
  if (!query.value) input.value = ''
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
  <view class="storefront">
    <LoadState :error="error" :loading="loading && !loaded" @retry="refresh" />

    <LoadState v-if="owner && permissionError" :error="permissionError" @retry="refresh" />
    <TimelineShare v-if="store && !error && loaded && tab !== 'manage'" />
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
      <template v-else-if="tab === 'home' && overview">
        <view class="identity">
          <view class="identity-line">
            <image
              v-if="store.logoVersion"
              class="logo"
              :src="storeLogo(store.id, store.logoVersion)"
              mode="aspectFill"
            />
            <view v-else class="logo fallback"><UiIcon name="entry-shop" :size="28" /></view>
            <view class="identity-copy"
              ><text class="store-title">{{ store.name }}</text
              ><text v-if="city" class="muted">{{ city }}</text></view
            >
          </view>
          <view class="trust"
            ><text class="status">营业中</text>
            <button v-if="grants.length" class="qual" @tap="openPanel('qualifications')">
              {{ grants.length }} 项资质已认证 ›
            </button>
          </view>
          <view class="contact">
            <button id="store-visit-info" class="address" @tap="openPanel('info')">
              <UiIcon name="location" :size="14" />
              <text>{{ store.address || city || store.name }}</text>
              <text class="info-link">到店信息</text><UiIcon name="right" :size="10" />
            </button>
          </view>
        </view>
        <StoreReviews :store-id="id" :owner="owner" />
        <view v-if="quick.length" class="block shortcut-block">
          <view class="section-head"><text class="heading">常用业务</text></view>
          <view class="quick-grid">
            <button v-for="key in quick" :key="key" :id="'quick-' + key" @tap="drill(key)">
              <view class="icon-pad" :class="'tone-' + key"><UiIcon :name="storeSections[key].icon" :size="21" /></view>
              <text>{{ key === 'goods' ? '选购商品' : storeSections[key].label }}</text>
            </button>
            <button id="quick-all" @tap="switchTab('business')">
              <view class="icon-pad"><view class="all-icon"><view/><view/><view/><view/></view></view>
              <text>全部业务</text>
            </button>
          </view>
        </view>
        <view v-if="overview.featured" class="section"
          ><view class="section-head"><text class="heading">本店推荐</text></view
          ><StorePublicationCard :item="overview.featured" featured
        /></view>
        <view v-if="overview.recent" class="section"
          ><view class="section-head"
            ><text class="heading">最近动态</text
            ><button @tap="switchTab('content')">全部内容 ›</button></view
          ><StorePublicationCard :item="overview.recent"
        /></view>
        <button
          v-if="!quick.length && !overview.recent && !overview.featured"
          class="block first-content"
          @tap="canCreateContent ? openPublish('content') : switchTab('content')"
        >
          {{ canCreateContent ? '发布第一条门店内容' : '查看门店内容' }} ›
        </button>
      </template>
      <template
        v-if="
          (tab === 'business' || tab === 'content' || panel === 'published') &&
          overview &&
          (panel !== 'published' || owner)
        "
      >
        <view class="search">
          <UiIcon name="search" :size="15" /><input
            v-model="input"
            :always-embed="true"
            maxlength="80"
            :placeholder="
              panel === 'published'
                ? '搜索已发布内容'
                : section
                  ? '在本栏目搜索'
                  : tab === 'content'
                    ? '搜索动态或创作'
                    : '搜索本店业务'
            "
            confirm-type="search"
            @confirm="search"
          />
          <button v-if="input || query" class="clear" @tap="clearSearch">清除</button
          ><button id="store-search-submit" @tap="search">搜索</button>
        </view>
        <template v-if="tab === 'business' && !section && !query && !legacyKind">
          <view v-for="group in visibleGroups" :key="group.label" class="section">
            <view class="section-head"
              ><text class="heading">{{ group.label }}</text></view
            >
            <view class="directory"
              ><button v-for="key in group.sections" :key="key" :id="'business-' + key" @tap="drill(key)">
                <view class="icon-pad" :class="'tone-' + key"
                  ><UiIcon :name="storeSections[key].icon" :size="18"
                /></view>
                <view class="directory-copy"
                  ><text>{{ storeSections[key].label }}</text
                  ><text class="count">{{ counts[key] ? counts[key] + ' 条' : '待发布' }}</text></view
                >
                <UiIcon name="right" :size="9" /></button
            ></view>
          </view>
          <view v-if="!visibleGroups.length" class="block muted">暂无已发布业务</view>
        </template>
        <StorePublications
          id="store-list"
          v-else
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
  box-sizing: border-box;
  min-height: 100vh;
  padding: 12px 14px calc(86px + env(safe-area-inset-bottom));
  background: var(--page, #f5f7f1);
  color: var(--ink);
}
.identity,
.block,
.directory button {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 16px;
}
.identity {
  padding: 16px 14px 0;
  background: linear-gradient(125deg, #edf4e3 0%, #fff 85%);
}
.block {
  padding: 14px;
}
.identity-line,
.trust,
.contact,
.address,
.section-head,
.search,
.dock,
.directory button {
  display: flex;
  align-items: center;
}
.identity-line {
  gap: 12px;
}
.identity-copy,
.address text,
.directory-copy {
  min-width: 0;
  flex: 1;
}
.logo {
  flex: none;
  width: 54px;
  height: 54px;
  border-radius: 15px;
}
.fallback,
.icon-pad {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-soft);
}
.store-title {
  display: block;
  color: var(--ink);
  font-size: 21px;
  line-height: 1.35;
  font-weight: 750;
  overflow-wrap: anywhere;
}
.muted,
.count {
  display: block;
  color: var(--muted);
  font-size: 12px;
}
.identity-copy .muted {
  margin-top: 4px;
}
.trust {
  gap: 8px;
  margin: 12px 0;
}
.status,
.qual {
  padding: 3px 8px;
  border-radius: 12px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 11px;
  line-height: 1.5;
}
.qual,
.contact button,
.section-head button,
.info-row,
.quick-grid button,
.search button,
.dock button {
  margin: 0;
  border: 0;
}
.qual {
  background: white;
}
.contact {
  gap: 7px;
  min-height: 47px;
  border-top: 1px solid var(--border);
}
.contact button,
.section-head button,
.search button {
  padding: 6px 4px;
  line-height: 1.5;
  background: transparent;
  color: var(--accent-ink);
  font-size: 12px;
  white-space: nowrap;
}
.contact .address {
  flex: 1;
  gap: 5px;
  text-align: left;
  white-space: normal;
  color: var(--ink);
  font-weight: 450;
}
.address text {
  overflow-wrap: anywhere;
}
.address .info-link {
  flex: none;
  color: var(--accent-ink);
  font-weight: 650;
}
.all-icon {
  display: grid;
  grid-template-columns: repeat(2, 6px);
  grid-template-rows: repeat(2, 6px);
  gap: 3px;
}
.all-icon view {
  border: 1.5px solid var(--accent-ink);
  border-radius: 2px;
}
.section,
.shortcut-block,
.first-content {
  margin-top: 15px;
}
.section-head {
  justify-content: space-between;
  min-height: 26px;
  margin-bottom: 7px;
}
.heading {
  font-weight: 750;
  font-size: 16px;
}
.quick-grid {
  display: flex;
  gap: 6px;
}
.quick-grid button {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 7px;
  flex: 1;
  min-width: 0;
  background: transparent;
  padding: 6px 0;
  font-size: 13px;
  white-space: nowrap;
}
.icon-pad {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: #edf3e7;
}
.tone-goods,
.tone-activity {
  background: #fbf0df;
}
.tone-medical,
.tone-services {
  background: #e4f1e9;
}
.tone-education,
.tone-jobs {
  background: #ebe9f4;
}
.tone-charity,
.tone-immortality {
  background: #f7e9e8;
}
.directory {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.directory button {
  width: 100%;
  margin: 0;
  text-align: left;
  gap: 7px;
  padding: 10px;
  min-height: 62px;
  font-size: 14px;
  line-height: 1.45;
}
.directory-copy text {
  display: block;
  white-space: nowrap;
}
.directory .count {
  font-size: 11px;
  font-weight: 400;
}
.directory .icon-pad {
  width: 30px;
  height: 30px;
}
.info-row {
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
.search {
  gap: 7px;
  padding: 3px 6px 3px 12px;
  margin-bottom: 12px;
  border: 1px solid var(--border);
  border-radius: 22px;
  background: white;
}
.search input {
  border: 0;
  border-radius: 0;
  padding: 0;
  background: transparent;
  min-width: 0;
  flex: 1;
  height: 36px;
  font-size: 14px;
}
.search button {
  border-radius: 18px;
  background: var(--accent-wash);
  padding: 6px 12px;
}
.search .clear {
  background: transparent;
  color: var(--muted);
  padding: 6px 3px;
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
  .storefront {
    padding-left: 10px;
    padding-right: 10px;
  }
  .directory button {
    padding: 8px;
    gap: 5px;
  }
  .directory .icon-pad {
    width: 25px;
    height: 27px;
  }
}
</style>
