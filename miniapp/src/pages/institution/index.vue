<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage } from '@dcloudio/uni-app'
import { institutionTypes, type InstitutionType } from '../../../../shared/institutions.mjs'
import type { Listing } from '../../../../src/h5/business'
import { api, go, message } from '../../lib/client'
import { institutionsPath } from '../../lib/institutions'
import { pageLoad } from '../../lib/page'
import DirectoryListing from '../../components/DirectoryListing.vue'
import LoadState from '../../components/LoadState.vue'
import PublisherOverview from '../../components/PublisherOverview.vue'
import UiIcon from '../../components/UiIcon.vue'

type Qualification = {
  id?: string
  type: InstitutionType
  storeId: string | null
  storeName: string | null
  address: string | null
  phone: string
}
const id = ref(''),
  profile = ref<{ name: string; homeStoreId?:string|null; phone?:string; qualifications: Qualification[] }>(),
  items = ref<Listing[]>([])
const more = ref(false),
  paging = ref(false),
  pagingError = ref(''),
  next = ref(2)
let version = 0
const labels = computed(() =>
  [...new Set(profile.value?.qualifications.map((q) => institutionTypes[q.type]))].join(' · ')
)
const locations = computed(() => [
  ...new Map(profile.value?.qualifications.map((q) => [q.storeId || q.phone, q])).values(),
])
onLoad((o) => {
  id.value = o?.id || ''
})
onShareAppMessage(() => ({
  title: profile.value?.name || '机构主页',
  path: '/pages/institution/index?id=' + encodeURIComponent(id.value),
}))
function publications(page: number) {
  return api<{ listings: Listing[]; hasMore: boolean }>(
    '/h5/catalog?institutionId=' + encodeURIComponent(id.value) + '&page=' + page
  )
}
const { loading, error, refresh } = pageLoad(async () => {
  const request = ++version
  profile.value = undefined
  items.value = []
  more.value = false
  paging.value = false
  pagingError.value = ''
  const [result, first] = await Promise.all([
    api<{ institution: { name: string; homeStoreId?:string|null; phone?:string; qualifications: Qualification[] } }>(
      institutionsPath + '/' + encodeURIComponent(id.value)
    ),
    publications(1),
  ])
  if (request !== version) return
  const grants = result.institution.qualifications
  if (grants.length === 1 && grants[0].id) {
    uni.redirectTo({url:'/pages/qualification/index?id='+encodeURIComponent(grants[0].id)})
    return
  }
  if (result.institution.homeStoreId) {
    uni.redirectTo({url:'/pages/storefront/index?id='+encodeURIComponent(result.institution.homeStoreId)})
    return
  }
  profile.value = result.institution
  items.value = first.listings
  more.value = first.hasMore
  next.value = 2
})
async function loadMore() {
  if (!more.value || paging.value || loading.value) return
  const request = version
  paging.value = true
  pagingError.value = ''
  try {
    const result = await publications(next.value)
    if (request !== version) return
    const seen = new Set(items.value.map((i) => i.id))
    items.value.push(...result.listings.filter((i) => !seen.has(i.id)))
    next.value++
    more.value = result.hasMore
  } catch (cause) {
    if (request === version) pagingError.value = message(cause)
  } finally {
    if (request === version) paging.value = false
  }
}
onReachBottom(loadMore)
function contact(phone: string) {
  uni.makePhoneCall({ phoneNumber: phone })
}
</script>
<template>
  <view class="screen institution-page">
    <LoadState :error="error" :loading="loading" @retry="refresh" />
    <template v-if="profile && !error">
      <view class="card institution-profile">
        <view class="profile-symbol"><UiIcon name="entry-services" :size="28" /></view>
        <view>
          <text class="heading">{{ profile.name }}</text>
          <text class="sub">{{ labels }} · 已认证</text>
        </view>
      </view>
      <PublisherOverview v-if="profile.qualifications.some(q=>!q.storeId)" kind="org" :id="id"/>
      <view v-for="site in locations" :key="site.storeId || site.phone" class="card site-row">
        <view>
          <button v-if="site.storeId" class="text-button" @tap="go('storefront', { id: site.storeId })">
            {{ site.storeName }} ›
          </button>
          <text v-else class="label">机构联系</text>
          <text class="sub">{{ site.address || profile.phone || site.phone }}</text>
        </view>
        <button class="small" @tap="contact(site.storeId ? site.phone : profile.phone || site.phone)">联系机构</button>
      </view>
      <text class="heading publication-heading">全部发布</text>
      <view v-if="items.length" class="browse-grid">
        <DirectoryListing v-for="item in items" :key="item.id" :listing="item" />
      </view>
      <view v-else class="card empty-card">机构还没有发布内容</view>
      <button v-if="more" class="more-button text-button" :disabled="paging" @tap="loadMore">
        {{ paging ? '正在加载…' : pagingError ? '加载失败，点击重试' : '查看更多' }}
      </button>
    </template>
  </view>
</template>
<style scoped>
.institution-profile,
.site-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.site-row {
  justify-content: space-between;
}
.site-row .small {
  flex: none;
}
.profile-symbol {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  background: var(--accent-soft);
  border-radius: 14px;
}
.publication-heading {
  margin: 18px 0 10px;
}
.more-button {
  width: 100%;
  margin: 10px 0;
}
</style>
