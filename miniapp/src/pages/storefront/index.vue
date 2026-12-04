<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide, onLoad, onReachBottom, onShareAppMessage } from '@dcloudio/uni-app'
import { normalizeProductCategory, productCategoryLabel, productCategoryList, type ProductPrimaryCategory } from '../../../../src/h5/catalog'
import type { MerchantStoreProfile, PublicStore, StoreContent, StoreContentKind, StoreProductCategoryGroup } from '../../../../src/h5/types'
import { servicePhone } from '../../../../shared/h5-discovery.mjs'
import { jobCategoryLabel, jobCityLabel, type EmploymentType, type StoreJob } from '../../../../shared/h5-jobs.mjs'
import LoadState from '../../components/LoadState.vue'
import { activityPublisherTypes } from '../../../../shared/institutions.mjs'
import PublisherOverview from '../../components/PublisherOverview.vue'
import StoreDetailsForm from '../../components/StoreDetailsForm.vue'
import StorefrontSettings from '../../components/StorefrontSettings.vue'
import { useStorefrontOwner } from '../../lib/storefront-owner'
import UiIcon from '../../components/UiIcon.vue'
import { activityImage } from '../../lib/activities'
import { educationTaskCover } from '../../lib/education'
import { money } from '../../lib/cart'
import { api, go, message, productCover, publicImage, servicePostImage, storeLogo, toast } from '../../lib/client'
import { listStoreDrafts } from '../../lib/drafts'
import { pageLoad, submitAction } from '../../lib/page'

type StorefrontTab = 'home' | 'business' | 'story' | 'feed' | 'manage'
type JobTab = 'full-time' | 'part-time'
type EnrichedStoreJob = StoreContent & {
  employmentType: EmploymentType
  categoryLabel?: string
}

const id = ref('')
const activeTab = ref<StorefrontTab>('home')
const activeProductCategory = ref('')
const activeSubcategory = ref('')
const productCategoryTree = ref<Record<string, StoreProductCategoryGroup>>({})
const publicStore = ref<PublicStore>()
const { ownedStore, loadOwner, clearOwner } = useStorefrontOwner(id)
const store = computed(() => activeTab.value === 'manage' ? ownedStore.value : publicStore.value)
const editingStore = ref(false)
const draftCount = ref(0)

const entries = ref<StoreContent[]>([])
const nextPage = ref(2)
const hasMore = ref(false)
const paging = ref(false)
const pagingError = ref('')

const jobs = ref<EnrichedStoreJob[]>([])
const jobsLoaded = ref(false)
const jobsModalOpen = ref(false)
const activeJobTab = ref<JobTab>('full-time')

const categoryEditorEntry = ref<StoreContent | null>(null)
const editPrimaryCategory = ref<ProductPrimaryCategory>('food')
const editSubcategory = ref('')
const editSubcategoryOptions = computed(
  () => productCategoryTree.value[editPrimaryCategory.value]?.subcategories ?? [],
)
const editPrimaryLabel = computed(() => productCategoryLabel(editPrimaryCategory.value))

let listVersion = 0
let jobsVersion = 0
let ownerVersion = 0

const kinds = {
  activity: {label:'同城活动',icon:'account-appointments',page:'activity-detail'},
  education: {label:'学习任务',icon:'entry-education',page:'education-task'},
  product: { label: '商品', icon: 'entry-shop', page: 'directory' },
  service: { label: '服务', icon: 'entry-services', page: 'services' },
  job: { label: '招聘', icon: 'entry-jobs', page: 'jobs' },
  post: { label: '动态', icon: 'entry-friends', page: 'feed' },
  story: { label: '创作', icon: 'entry-stories', page: 'stories' },
  catalog: { label: '项目', icon: 'entry-education', page: 'directory' },
}

const isOwner = computed(() => Boolean(ownedStore.value))
const businessFilter = ref<StoreContentKind | ''>('')
const activeKind = computed<StoreContentKind | 'business' | null>(() => {
  if (activeTab.value === 'feed') return 'post'
  if (activeTab.value === 'story') return 'story'
  if (activeTab.value === 'business') return businessFilter.value || 'business'
  return null
})

const navTabs = computed(() => {
  const base: { id: StorefrontTab; label: string; icon: string }[] = [
    { id:'home',label:'首页',icon:'entry-shop' },
    { id:'feed',label:'动态',icon:'entry-friends' },
    { id:'story',label:'创作',icon:'entry-stories' },
  ]
  if (publicStore.value?.qualifications?.length) base.push({id:'business',label:'业务',icon:'entry-services'})
  if (isOwner.value) base.push({ id: 'manage', label: '设置', icon: 'account-settings' })
  return ownedStore.value?.enabled === false ? base.filter(item => item.id === 'manage') : base
})

const businessKinds = computed(() => {
  const grants=publicStore.value?.qualifications || []
  const values:StoreContentKind[]=[]
  if (grants.includes('petStore')) values.push('product')
  if (grants.includes('serviceAgency')) values.push('service')
  if (grants.some(type=>type!=='petStore')) values.push('catalog')
  if (grants.some(type => activityPublisherTypes.has(type))) values.push('activity')
  if (grants.some(type=>type==='petSchool' || type==='training')) values.push('education')
  if (grants.length) values.push('job')
  return values
})
const longTermJobs = computed(() => jobs.value.filter(job => job.employmentType === 'full-time'))
const partTimeJobs = computed(() => jobs.value.filter(job => job.employmentType === 'part-time'))
const visibleJobs = computed(() => (activeJobTab.value === 'full-time' ? longTermJobs.value : partTimeJobs.value))

const primaryFilterOptions = [
  { id: '', label: '全部' },
  ...productCategoryList.map(item => ({ id: item.id, label: item.label })),
]

const subcategoryFilterOptions = computed(() => {
  if (!activeProductCategory.value) return []
  const group = productCategoryTree.value[activeProductCategory.value]
  if (!group) return []
  const subs = group.subcategories || []
  if (!subs.length) return []
  const list: { id: string; label: string }[] = [
    { id: '', label: '全部' },
    ...subs.map(sub => ({ id: sub, label: sub })),
  ]
  if (isOwner.value && group.hasUncategorized) {
    list.push({ id: '__uncategorized__', label: '未分小类' })
  }
  return list
})

function selectPrimaryCategory(catId: string) {
  if (activeProductCategory.value === catId) return
  activeProductCategory.value = catId
  activeSubcategory.value = ''
}

function entryTag(entry: StoreContent) {
  if (entry.kind === 'product') {
    if (entry.storeCategory) return entry.storeCategory
    const primary = productCategoryLabel(entry.category)
    if (isOwner.value && activeProductCategory.value && subcategoryFilterOptions.value.length) {
      return '未分小类'
    }
    return primary
  }
  return kinds[entry.kind].label
}

onLoad(options => {
  id.value = options?.id || ''
  const tab = options?.tab
  if (tab === 'product' || tab === 'service' || tab === 'catalog') {
    businessFilter.value = tab
    activeTab.value = 'business'
  } else if (tab === 'manage' || tab === 'business' || tab === 'feed' || tab === 'story') {
    activeTab.value = tab
  }
})
onHide(() => {
  jobsModalOpen.value = false
  categoryEditorEntry.value = null
})
onShareAppMessage(() => ({
  title: store.value?.name || '拼宠宠门店',
  path: '/pages/storefront/index?id=' + encodeURIComponent(id.value),
}))

async function loadOwnerStatus(required: boolean) {
  const version = ++ownerVersion
  const match = await loadOwner(required)
  if (version !== ownerVersion) return
  draftCount.value = 0
  if (!match) return
  try {
    const drafts = await listStoreDrafts(match.id)
    if (version === ownerVersion && ownedStore.value?.id === match.id) draftCount.value = drafts.counts.all
  } catch {
    // Draft counts are optional when opening settings.
  }
}

async function loadStoreJobs() {
  if (!id.value) return
  const current = ++jobsVersion
  try {
    const result = await api<{ store: PublicStore; items: StoreContent[] }>(
      '/h5/catalog/storefront/' + encodeURIComponent(id.value) + '?page=1&kind=job',
    )
    if (current !== jobsVersion) return
    const enriched = await Promise.all(
      result.items.map(async (item): Promise<EnrichedStoreJob> => {
        if (item.employmentType === 'full-time' || item.employmentType === 'part-time') {
          return { ...item, employmentType: item.employmentType }
        }
        try {
          const detail = await api<{ job: StoreJob }>('/h5/jobs/' + encodeURIComponent(item.id))
          return {
            ...item,
            employmentType: detail.job.employmentType,
            categoryLabel: jobCategoryLabel(detail.job),
          }
        } catch {
          return { ...item, employmentType: 'full-time' }
        }
      }),
    )
    if (current !== jobsVersion) return
    jobs.value = enriched
    jobsLoaded.value = true
    if (!longTermJobs.value.length && partTimeJobs.value.length) activeJobTab.value = 'part-time'
  } catch {
    if (current === jobsVersion) {
      jobs.value = []
      jobsLoaded.value = true
    }
  }
}

async function fetchPage(page: number) {
  if (!id.value) throw new Error('门店不存在')
  const current = ++listVersion
  const targetKind = activeKind.value
  const scope = targetKind ? '&kind=' + encodeURIComponent(targetKind) : ''
  const categoryQuery =
    targetKind === 'product' && activeProductCategory.value
      ? '&category=' + encodeURIComponent(activeProductCategory.value)
      : ''
  const subcategoryQuery =
    targetKind === 'product' && activeProductCategory.value && activeSubcategory.value
      ? '&subcategory=' + encodeURIComponent(activeSubcategory.value)
      : ''
  const result = await api<{
    store: PublicStore
    items: StoreContent[]
    hasMore: boolean
    productCategoryTree?: Record<string, StoreProductCategoryGroup>
  }>(
    '/h5/catalog/storefront/' + encodeURIComponent(id.value) + '?page=' + page + scope + categoryQuery + subcategoryQuery,
  )
  if (current !== listVersion) return
  if (result.store.id!==id.value) {
    uni.redirectTo({url:'/pages/storefront/index?id='+encodeURIComponent(result.store.id)})
    return
  }
  publicStore.value = result.store
  if (result.productCategoryTree !== undefined) {
    productCategoryTree.value = result.productCategoryTree
    const group = activeProductCategory.value ? result.productCategoryTree[activeProductCategory.value] : undefined
    if (
      activeSubcategory.value &&
      activeSubcategory.value !== '__uncategorized__' &&
      !group?.subcategories.includes(activeSubcategory.value)
    ) {
      activeSubcategory.value = ''
    }
  }
  if (activeTab.value === 'manage') return
  const seen = new Set(entries.value.map(entry => entry.kind + ':' + entry.id))
  entries.value = page === 1
    ? result.items
    : [...entries.value, ...result.items.filter(entry => !seen.has(entry.kind + ':' + entry.id))]
  nextPage.value = page + 1
  hasMore.value = result.hasMore
}

const { loading, error, refresh } = pageLoad(
  async () => {
    if (editingStore.value && store.value) return
    if (activeTab.value === 'manage') {
      await loadOwnerStatus(true)
      if (ownedStore.value?.enabled) await Promise.all([loadStoreJobs(),fetchPage(1)])
    } else {
      await Promise.all([fetchPage(1), loadOwnerStatus(false), loadStoreJobs()])
    }
  },
  () => {
    ownerVersion++
    clearOwner()
    draftCount.value = 0
    editingStore.value = false
    if (activeSubcategory.value === '__uncategorized__') activeSubcategory.value = ''
  },
)

watch([activeTab, businessFilter, activeProductCategory, activeSubcategory], ([nextTab]) => {
  if (nextTab === 'manage') {
    editingStore.value = false
    return
  }
  entries.value = []
  hasMore.value = false
  pagingError.value = ''
  if (!publicStore.value) {
    if (isOwner.value) void refresh()
    return
  }
  void fetchPage(1).catch(cause => { pagingError.value = message(cause) })
})

onReachBottom(() => {
  if (activeTab.value !== 'manage') void more()
})

async function more() {
  if (!hasMore.value || loading.value || paging.value || activeTab.value === 'manage') return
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

function selectTab(tab: StorefrontTab) {
  if (tab === 'manage' && !isOwner.value) return
  activeTab.value = tab
}

function openJobsModal(preferred?: JobTab) {
  if (preferred) activeJobTab.value = preferred
  else if (!longTermJobs.value.length && partTimeJobs.value.length) activeJobTab.value = 'part-time'
  else activeJobTab.value = 'full-time'
  jobsModalOpen.value = true
}

function cover(entry: StoreContent) {
  if (entry.kind==='activity') return activityImage(entry.id)
  if (entry.kind==='education') return educationTaskCover(entry.id)
  if (entry.kind === 'product') return productCover(entry.id)
  if (entry.kind === 'service') return servicePostImage(entry.id)
  const paths: Partial<Record<StoreContentKind, string>> = { job: 'jobs', post: 'posts', story: 'stories' }
  const suffix = entry.kind === 'job' ? '/images/1' : entry.kind === 'post' ? '/image' : '/cover'
  return paths[entry.kind] ? publicImage('/h5/' + paths[entry.kind] + '/' + entry.id + suffix) : ''
}

function open(entry: StoreContent) {
  const module = entry.kind === 'product' ? 'shop' : entry.module
  go(kinds[entry.kind].page, { id: entry.id, ...(module ? { module } : {}) })
}

function excerpt(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}

function copyStoreId() { if (store.value?.publicId) uni.setClipboardData({data:store.value.publicId}) }
function call() {
  const phoneNumber = servicePhone(store.value?.phone || '')
  if (phoneNumber) uni.makePhoneCall({ phoneNumber })
}

function openStoreMap() {
  const current = store.value
  if (!current) return
  const coords = current.location ?? ownedStore.value?.location ?? null
  const args: Record<string, string> = {
    id: current.id,
    name: current.name,
    address: current.address,
  }
  if (current.cityCode) args.cityCode = current.cityCode
  if (coords) {
    args.lat = String(coords.latitude)
    args.lng = String(coords.longitude)
  }
  go('store-map', args)
}

const { run: runSave, busy: savingStore, error: saveStoreError } = submitAction()
const { run: runCatSave, busy: savingCategory, error: saveCategoryError } = submitAction()

function openCategoryEditor(entry: StoreContent) {
  if (!isOwner.value || entry.kind !== 'product') return
  saveCategoryError.value = ''
  categoryEditorEntry.value = entry
  editPrimaryCategory.value = normalizeProductCategory(entry.category, entry.module ?? undefined)
  editSubcategory.value = entry.storeCategory || ''
}

function closeCategoryEditor() {
  if (savingCategory.value) return
  categoryEditorEntry.value = null
  saveCategoryError.value = ''
}

function saveProductCategory() {
  const target = categoryEditorEntry.value
  if (!target) return
  return runCatSave(async () => {
    await api(`/h5/catalog/store-products/${encodeURIComponent(target.id)}/category`, 'PUT', {
      category: editPrimaryCategory.value,
      storeCategory: editSubcategory.value.trim() || null,
    })
    categoryEditorEntry.value = null
    toast('商品分类已更新')
    await fetchPage(1)
  })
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
  <view class="storefront-page">
    <view v-if="store && !editingStore" class="storefront-hero">
      <view class="storefront-hero-main">
        <view class="storefront-logo">
          <image v-if="store.logoVersion" class="storefront-logo-img" :src="storeLogo(store.id, store.logoVersion)" mode="aspectFill" />
          <UiIcon v-else name="entry-shop" :size="28" />
        </view>
        <view class="storefront-hero-copy">
          <view class="storefront-title-row">
            <text class="storefront-name">{{ store.name }}</text>
            <text v-if="isOwner && ownedStore" :class="['storefront-state', { paused: !ownedStore.enabled }]">
              {{ ownedStore.enabled ? '营业中' : '已停用' }}
            </text>
          </view>
          <text v-if="store.cityCode" class="storefront-city">{{ jobCityLabel(store.cityCode) }}</text>
        </view>
        <button v-if="store.publicId" class="text-button store-number" @tap="copyStoreId">{{ store.publicId }}</button>
        <button v-if="servicePhone(store.phone)" class="storefront-call-btn" @tap="call">联系门店</button>
      </view>

      <view
        v-if="(store.cityCode || store.address || store.location || ownedStore?.location) || (activeTab !== 'manage' && (longTermJobs.length > 0 || partTimeJobs.length > 0))"
        class="storefront-info-panel"
      >
        <button
          v-if="store.cityCode || store.address || store.location || ownedStore?.location"
          id="storefront-open-map"
          class="storefront-panel-row"
          @tap="openStoreMap"
        >
          <view class="panel-row-icon loc"><UiIcon name="location" :size="14" /></view>
          <text class="panel-address-text">
            {{ [jobCityLabel(store.cityCode), store.address].filter(Boolean).join(' · ') || '查看门店位置' }}
          </text>
          <view class="panel-nav-pill">
            <text>导航</text><UiIcon name="right" :size="10" />
          </view>
        </button>

        <view
          v-if="activeTab !== 'manage' && (longTermJobs.length > 0 || partTimeJobs.length > 0)"
          class="storefront-panel-row"
          @tap="openJobsModal()"
        >
          <view class="panel-row-icon jobs"><UiIcon name="entry-jobs" :size="14" /></view>
          <text class="panel-jobs-title">门店招聘</text>
          <view class="storefront-recruit-pills">
            <text class="recruit-chip" @tap.stop="openJobsModal('full-time')">长期 {{ longTermJobs.length }}</text>
            <text class="recruit-chip" @tap.stop="openJobsModal('part-time')">兼职 {{ partTimeJobs.length }}</text>
          </view>
          <UiIcon name="right" :size="12" />
        </view>
      </view>
    </view>

    <view class="storefront-body">
      <PublisherOverview v-if="activeTab === 'home' && publicStore" kind="store" :id="publicStore.id" />
      <LoadState :loading="loading && !store" :error="error" @retry="refresh" />

      <template v-if="store && (!error || editingStore)">
        <template v-if="activeTab === 'manage' && isOwner && ownedStore">
          <StoreDetailsForm
            v-if="editingStore"
            :store="ownedStore"
            :busy="savingStore"
            :error="saveStoreError"
            @cancel="editingStore = false"
            @save="saveStoreProfile"
          />
          <template v-else>
            <view v-if="ownedStore.enabled && !ownedStore.ready" class="manage-alert">
              <text>请完善门店地区和联系电话</text>
              <button class="text-button manage-alert-btn" @tap="editingStore = true">去完善</button>
            </view>

            <StorefrontSettings
              :store="ownedStore"
              :draft-count="draftCount"
              :can-recruit="!!publicStore?.qualifications?.length"
              :job-summary="jobsLoaded ? `当前在招 长期 ${longTermJobs.length} · 兼职 ${partTimeJobs.length}` : undefined"
              edit-label="门店资料与 Logo"
              @edit="editingStore = true"
            />
          </template>
        </template>

        <template v-else>
          <view v-if="activeKind === 'product'" class="product-filters-block">
            <scroll-view class="product-category-scroll" scroll-x :show-scrollbar="false">
              <view class="product-category-row" role="tablist" aria-label="商品大类筛选">
                <button
                  v-for="cat in primaryFilterOptions"
                  :key="cat.id || 'all'"
                  :id="'storefront-cat-' + (cat.id || 'all')"
                  :class="['product-cat-pill', { active: activeProductCategory === cat.id }]"
                  :aria-pressed="activeProductCategory === cat.id"
                  @tap="selectPrimaryCategory(cat.id)"
                >
                  {{ cat.label }}
                </button>
              </view>
            </scroll-view>

            <scroll-view
              v-if="subcategoryFilterOptions.length"
              class="product-subcat-scroll"
              scroll-x
              :show-scrollbar="false"
            >
              <view class="product-subcat-row" role="tablist" aria-label="店铺子分类筛选">
                <button
                  v-for="sub in subcategoryFilterOptions"
                  :key="sub.id || 'all'"
                  :id="'storefront-subcat-' + (sub.id || 'all')"
                  :class="[
                    'product-subcat-pill',
                    { active: activeSubcategory === sub.id, uncat: sub.id === '__uncategorized__' },
                  ]"
                  :aria-pressed="activeSubcategory === sub.id"
                  @tap="activeSubcategory = sub.id"
                >
                  {{ sub.label }}
                </button>
              </view>
            </scroll-view>
          </view>

          <view v-if="activeTab==='business'" class="storefront-subtabs-wrap">
            <scroll-view scroll-x><view class="product-category-row">
              <button class="product-cat-pill" :class="{active:!businessFilter}" @tap="businessFilter=''">全部</button>
              <button v-for="k in businessKinds" :key="k" class="product-cat-pill" :class="{active:businessFilter===k}" @tap="businessFilter=k">{{ kinds[k].label }}</button>
            </view></scroll-view>
          </view>

          <view v-if="entries.length" class="browse-grid">
            <view
              v-for="entry in entries"
              :key="entry.kind + ':' + entry.id"
              class="browse-card storefront-card"
              @tap="open(entry)"
            >
              <image v-if="entry.hasCover" class="browse-card-cover" :src="cover(entry)" mode="aspectFill" lazy-load />
              <view v-else class="browse-card-cover storefront-placeholder" :class="'storefront-' + entry.kind">
                <UiIcon :name="kinds[entry.kind].icon" :size="29" />
              </view>
              <view class="browse-card-copy">
                <text class="browse-card-title">{{ entry.title }}</text>
                <text v-if="entry.excerpt" class="browse-card-meta">{{ excerpt(entry.excerpt) }}</text>
                <view class="storefront-card-foot">
                  <view
                    v-if="entry.kind === 'product' && isOwner"
                    :id="'edit-cat-' + entry.id"
                    :class="[
                      'storefront-kind-tag editable',
                      { uncategorized: !entry.storeCategory && Boolean(activeProductCategory && subcategoryFilterOptions.length) },
                    ]"
                    @tap.stop="openCategoryEditor(entry)"
                  >
                    <text class="kind-tag-text">{{ entryTag(entry) }}</text>
                    <text class="kind-tag-caret">▾</text>
                  </view>
                  <text v-else class="storefront-kind-tag">
                    {{ entryTag(entry) }}
                  </text>
                  <text v-if="entry.priceCents !== null" class="storefront-price">{{ money(entry.priceCents) }}</text>
                </view>
              </view>
            </view>
          </view>
          <view v-else class="card empty-card storefront-empty">
            <UiIcon :name="activeTab === 'story' ? 'entry-stories' : activeTab === 'business' ? 'entry-services' : 'entry-friends'" :size="26" />
            <text>{{ activeTab === 'feed' ? '暂无门店动态' : activeTab === 'story' ? '暂无门店创作' : '暂无已发布内容' }}</text>
          </view>
          <text v-if="pagingError" class="error">{{ pagingError }}</text>
          <button v-if="hasMore" class="text-button storefront-more" :disabled="paging" :loading="paging" @tap="more">
            加载更多
          </button>
        </template>
      </template>
    </view>

    <view v-if="categoryEditorEntry" class="modal-scrim" @tap="closeCategoryEditor" @touchmove.stop.prevent>
      <view class="modal-panel cat-edit-modal" role="dialog" aria-label="修改商品分类" @tap.stop>
        <view class="cat-edit-head">
          <view class="cat-edit-title-wrap">
            <text class="heading">设置商品分类</text>
            <text class="cat-edit-product">{{ categoryEditorEntry.title }}</text>
          </view>
          <button class="text-button" :disabled="savingCategory" @tap="closeCategoryEditor">关闭</button>
        </view>

        <text class="cat-edit-label">一级大类（固定 6 类）</text>
        <view class="cat-edit-grid">
          <button
            v-for="cat in productCategoryList"
            :key="cat.id"
            :class="['cat-edit-chip', { active: editPrimaryCategory === cat.id }]"
            :disabled="savingCategory"
            @tap="editPrimaryCategory = cat.id"
          >
            {{ cat.label }}
          </button>
        </view>

        <view class="cat-edit-sub-head">
          <text class="cat-edit-label">店铺子分类（选填）</text>
          <button
            v-if="editSubcategory.trim()"
            class="cat-clear-btn"
            :disabled="savingCategory"
            @tap="editSubcategory = ''"
          >
            清除子分类
          </button>
        </view>
        <input
          id="inline-edit-subcategory"
          v-model="editSubcategory"
          class="cat-edit-input"
          :always-embed="true"
          maxlength="24"
          :placeholder="`在「${editPrimaryLabel}」下新建或选择子分类`"
          :disabled="savingCategory"
        />
        <view v-if="editSubcategoryOptions.length" class="cat-edit-existing">
          <text class="cat-edit-existing-label">已有子分类：</text>
          <button
            v-for="sub in editSubcategoryOptions"
            :key="sub"
            :class="['cat-sub-chip', { active: editSubcategory.trim() === sub }]"
            :disabled="savingCategory"
            @tap="editSubcategory = sub"
          >
            {{ sub }}
          </button>
        </view>

        <text v-if="saveCategoryError" class="error">{{ saveCategoryError }}</text>

        <view class="cat-edit-actions">
          <button class="cat-cancel-btn" :disabled="savingCategory" @tap="closeCategoryEditor">取消</button>
          <button
            id="save-inline-product-category"
            class="primary cat-save-btn"
            :loading="savingCategory"
            :disabled="savingCategory"
            @tap="saveProductCategory"
          >
            保存分类
          </button>
        </view>
      </view>
    </view>

    <view v-if="jobsModalOpen" class="modal-scrim" @tap="jobsModalOpen = false" @touchmove.stop.prevent>
      <view class="modal-panel jobs-modal" role="dialog" aria-label="门店招聘" @tap.stop>
        <view class="spread jobs-modal-head">
          <text class="heading">门店招聘</text>
          <button class="text-button" @tap="jobsModalOpen = false">关闭</button>
        </view>
        <view class="jobs-subtabs" role="tablist" aria-label="招聘类型">
          <button
            id="storefront-jobs-longterm"
            :class="['subtab-btn', { active: activeJobTab === 'full-time' }]"
            :aria-pressed="activeJobTab === 'full-time'"
            @tap="activeJobTab = 'full-time'"
          >
            长期（{{ longTermJobs.length }}）
          </button>
          <button
            id="storefront-jobs-parttime"
            :class="['subtab-btn', { active: activeJobTab === 'part-time' }]"
            :aria-pressed="activeJobTab === 'part-time'"
            @tap="activeJobTab = 'part-time'"
          >
            兼职（{{ partTimeJobs.length }}）
          </button>
        </view>
        <scroll-view scroll-y class="jobs-modal-list">
          <button
            v-for="job in visibleJobs"
            :key="job.id"
            class="job-item-card"
            @tap="jobsModalOpen = false; go('jobs', { id: job.id })"
          >
            <image v-if="job.hasCover" class="job-item-cover" :src="cover(job)" mode="aspectFill" />
            <view class="grow">
              <view class="spread job-item-top">
                <text class="job-item-title">{{ job.title }}</text>
                <text v-if="job.excerpt" class="job-item-salary">{{ job.excerpt }}</text>
              </view>
              <view class="job-item-tags">
                <text class="job-type-tag">{{ job.employmentType === 'full-time' ? '长期' : '兼职' }}</text>
                <text v-if="job.categoryLabel" class="job-cat-tag">{{ job.categoryLabel }}</text>
              </view>
            </view>
            <UiIcon name="right" :size="12" />
          </button>
          <view v-if="!visibleJobs.length" class="jobs-modal-empty">
            暂无{{ activeJobTab === 'full-time' ? '长期' : '兼职' }}招聘岗位
          </view>
        </scroll-view>
        <button
          v-if="isOwner && ownedStore"
          class="primary jobs-manage-btn"
          @tap="jobsModalOpen = false; go('store-jobs', { storeId: ownedStore.id })"
        >
          发布 / 管理招聘岗位
        </button>
      </view>
    </view>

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
.storefront-page {
  max-width: 500px;
  min-height: 100vh;
  margin: auto;
  padding-bottom: calc(82px + env(safe-area-inset-bottom, 0px));
  background: linear-gradient(180deg, var(--accent-header) 0, var(--accent-soft) 96px, var(--canvas) 208px);
}
.storefront-hero { padding: 8px 14px 4px; }
.storefront-hero-main {
  display: flex;
  align-items: center;
  gap: 12px;
}
.storefront-logo {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 58px;
  height: 58px;
  overflow: hidden;
  border: 2.5px solid var(--accent-edge);
  border-radius: 16px;
  background: var(--accent-soft);
  box-shadow: 0 6px 16px rgba(38, 51, 36, 0.14);
}
.storefront-logo-img { display: block; width: 100%; height: 100%; }
.storefront-hero-copy { flex: 1; min-width: 0; }
.storefront-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.storefront-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink);
  font-size: 19px;
  font-weight: 850;
  line-height: 1.25;
}
.storefront-state {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.78);
  color: #2d6630;
  font-size: 10px;
  font-weight: 750;
}
.storefront-state.paused { color: #74695c; }
.storefront-city {
  display: block;
  margin-top: 4px;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
}
.storefront-call-btn {
  flex: none;
  min-height: 32px;
  padding: 5px 11px;
  border: 1px solid rgba(53, 78, 44, 0.22);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.86);
  color: var(--ink);
  font-size: 12px;
  font-weight: 750;
  white-space: nowrap;
}

.storefront-info-panel {
  margin-top: 13px;
  overflow: hidden;
  border: 1px solid rgba(53, 78, 44, 0.16);
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: 0 3px 12px rgba(38, 51, 36, 0.05);
}
.storefront-panel-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 9px 12px;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.storefront-panel-row + .storefront-panel-row {
  border-top: 1px solid var(--border);
}
.panel-row-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 8px;
}
.panel-row-icon.loc { background: var(--accent-soft); }
.panel-row-icon.jobs { background: #f0e8ff; }
.panel-address-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink);
  font-size: 13px;
  font-weight: 650;
}
.panel-nav-pill {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 11px;
  font-weight: 750;
}
.panel-jobs-title { flex: none; color: var(--ink); font-size: 13px; font-weight: 750; }
.storefront-recruit-pills {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.recruit-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
}

.storefront-body { padding: 10px 14px 16px; }

.product-filters-block {
  margin-bottom: 10px;
}
.product-category-scroll {
  width: 100%;
  white-space: nowrap;
}
.product-category-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
}
.product-cat-pill {
  min-height: 32px;
  padding: 0 13px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #5c5548;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 30px;
}
.product-cat-pill.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.product-subcat-scroll {
  width: 100%;
  margin-top: 7px;
  white-space: nowrap;
}
.product-subcat-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 1px 0;
}
.product-subcat-pill {
  min-height: 27px;
  padding: 0 11px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: #6b6252;
  font-size: 11.5px;
  font-weight: 650;
  line-height: 25px;
}
.product-subcat-pill.active {
  border-color: var(--accent-strong);
  background: var(--accent-soft);
  color: var(--ink);
  font-weight: 800;
}
.product-subcat-pill.uncat:not(.active) {
  border-style: dashed;
  color: #8b7b60;
}

.storefront-subtabs-wrap { margin-bottom: 10px; }
.storefront-subtabs,
.jobs-subtabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--paper);
}
.jobs-subtabs { display: flex; width: 100%; margin: 10px 0; }
.jobs-subtabs .subtab-btn { flex: 1; }
.subtab-btn {
  min-height: 30px;
  padding: 4px 16px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
}
.subtab-btn.active {
  background: var(--accent);
  color: var(--ink);
}

.storefront-card {
  display: block;
  width: 100%;
  padding: 0;
  border-radius: 15px;
  text-align: left;
  box-shadow: 0 2px 10px rgba(38, 51, 36, 0.04);
}
.storefront-service { background: #eaf4e8; }
.storefront-job { background: #f0eafb; }
.storefront-post { background: #feeaf1; }
.storefront-story { background: #e9effb; }
.storefront-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-top: 4px; }
.storefront-kind-tag {
  color: var(--muted);
  font-size: 11px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.storefront-kind-tag.editable {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 68%;
  padding: 2px 7px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-weight: 650;
}
.storefront-kind-tag.uncategorized {
  border-color: var(--accent-edge);
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-weight: 700;
}
.kind-tag-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kind-tag-caret {
  flex: none;
  font-size: 10px;
  opacity: 0.75;
}

.cat-edit-modal {
  max-width: 390px;
  padding: 16px;
  border-radius: 20px;
}
.cat-edit-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.cat-edit-title-wrap {
  flex: 1;
  min-width: 0;
}
.cat-edit-title-wrap .heading {
  margin: 0;
  font-size: 17px;
}
.cat-edit-product {
  display: block;
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
  font-size: 12px;
}
.cat-edit-label {
  display: block;
  margin-bottom: 7px;
  color: #4f483d;
  font-size: 12.5px;
  font-weight: 750;
}
.cat-edit-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 14px;
}
.cat-edit-chip {
  min-height: 36px;
  padding: 4px 6px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--accent-wash);
  color: #4c463b;
  font-size: 12.5px;
  font-weight: 700;
}
.cat-edit-chip.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.cat-edit-sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cat-clear-btn {
  min-height: 22px;
  margin-bottom: 7px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 700;
}
.cat-edit-input {
  width: 100%;
  min-height: 40px;
  padding: 8px 11px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: var(--accent-wash);
  color: var(--ink);
  font-size: 13.5px;
}
.cat-edit-existing {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.cat-edit-existing-label {
  color: var(--muted);
  font-size: 11.5px;
}
.cat-sub-chip {
  min-height: 26px;
  padding: 2px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 700;
}
.cat-sub-chip.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.cat-edit-actions {
  display: flex;
  gap: 10px;
  margin-top: 16px;
}
.cat-cancel-btn {
  flex: 1;
  min-height: 42px;
  border-radius: 12px;
}
.cat-save-btn {
  flex: 1.6;
  min-height: 42px;
  border-radius: 12px;
}
.storefront-price { color: #b44c1d; white-space: nowrap; font-size: 14px; font-weight: 800; }
.storefront-empty { min-height: 156px; border-radius: 16px; }
.storefront-more { display: flex; margin: 10px auto 0; }

.manage-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
  padding: 10px 12px;
  border: 1px solid var(--accent-edge);
  border-radius: 14px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 12px;
}
.manage-alert-btn { flex: none; font-size: 12px; font-weight: 750; }

.manage-publish-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px 4px;
}
.manage-grid-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 4px 2px;
  border: 0;
  border-radius: 12px;
  background: transparent;
}
.manage-grid-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
}
.manage-grid-label { color: var(--ink); font-size: 12px; font-weight: 650; white-space: nowrap; }

.gold { background: var(--accent-soft); }
.cyan { background: #d9f2f2; }
.violet { background: #ece2ff; }
.pink { background: #ffe3ee; }
.blue { background: #e2eeff; }

.jobs-modal { max-width: 390px; padding: 16px; border-radius: 18px; }
.jobs-modal-head .heading { margin: 0; }
.jobs-modal-list { max-height: 52vh; }
.job-item-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin-bottom: 8px;
  padding: 10px 11px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--paper);
  text-align: left;
}
.job-item-cover { flex: none; width: 52px; height: 52px; border-radius: 9px; background: var(--canvas); }
.job-item-top { gap: 8px; }
.job-item-title { flex: 1; min-width: 0; color: var(--ink); font-size: 14px; font-weight: 750; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.job-item-salary { flex: none; color: #b44c1d; font-size: 13px; font-weight: 750; }
.job-item-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 5px; }
.job-type-tag { padding: 1px 7px; border-radius: 999px; background: var(--accent-soft); color: var(--ink); font-size: 10px; font-weight: 750; }
.job-cat-tag { padding: 1px 7px; border-radius: 999px; background: var(--accent-wash); color: var(--muted); font-size: 10px; font-weight: 650; }
.jobs-modal-empty { padding: 28px 0; text-align: center; color: var(--muted); font-size: 13px; }
.jobs-manage-btn { width: 100%; margin-top: 10px; border-radius: 22px; }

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
</style>
