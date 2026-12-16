<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { type ServiceCategory } from '../../../../shared/h5-discovery.mjs'
import { requireStorePublisher } from '../../lib/stores'
import { usePublicationKey } from '../../lib/publication-key'
import type { BoundStore } from '../../../../src/h5/types'
import { api, toast, user } from '../../lib/client'
import { deleteStoreDraft, getStoreDraft, restoreDraftImages, saveStoreDraft } from '../../lib/drafts'
import { pageLoad, submitAction } from '../../lib/page'
import { postPhotoLimitMb, readPhoto } from '../../lib/photo'
import ChoiceField from '../../components/ChoiceField.vue'
import UiIcon from '../../components/UiIcon.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import PostPhotoPicker from '../../components/PostPhotoPicker.vue'

const stores = ref<BoundStore[]>([])
const endpoint = '/h5/catalog/stores'
const storeId = ref('')
const draftId = ref('')
const draftHydrated = ref(false)
const selected = computed(() => stores.value.find(store => store.id === storeId.value))
const categories = ref<ServiceCategory[]>([])
const category = ref('')
const title = ref('')
const description = ref('')
const price = ref('')
const photos = ref<string[]>([])
const requestKey = usePublicationKey(() => [
  storeId.value, category.value, title.value, description.value, price.value, photos.value,
])
const choosingPhoto = ref(false)
const hasServiceDraft = computed(() => Boolean(title.value.trim() || description.value.trim() || price.value.trim() || photos.value.length))
const {run,busy,error:actionError} = submitAction()
let revision = 0
let initialCategory = ''
const {loading,error,refresh} = pageLoad(async () => {
  const current = ++revision
  const owner = user.value?.id
  if (!owner || !storeId.value) return
  await requireStorePublisher('nearby', storeId.value)
  if (current !== revision || owner !== user.value?.id) return
  if (draftHydrated.value && selected.value) return
  const {stores:owned} = await api<{stores:BoundStore[]}>(endpoint+'/mine')
  if (current !== revision || owner !== user.value?.id) return
  stores.value = owned
  if (storeId.value && selected.value?.ready && selected.value.enabled) {
    const result = await api<{items:ServiceCategory[]}>('/h5/catalog/service-categories')
    if (current !== revision) return
    categories.value = result.items
    if (draftId.value && !draftHydrated.value) {
      const draft = await getStoreDraft(draftId.value)
      if (current !== revision) return
      if (draft.storeId !== storeId.value || draft.kind !== 'service') throw new Error('服务草稿与当前门店不匹配')
      const p = draft.payload
      if (typeof p.category === 'string' && categories.value.some(item => item.id === p.category)) category.value = p.category
      if (typeof p.title === 'string') title.value = p.title
      if (typeof p.description === 'string') description.value = p.description
      if (typeof p.price === 'string') price.value = p.price
      if (draft.imageCount > 0) {
        photos.value = await restoreDraftImages(draft.id, draft.imageCount)
      }
    }
    if (!draftId.value && !category.value) category.value = initialCategory
    if (!categories.value.some(item => item.id === category.value)) category.value = categories.value[0]?.id ?? ''
    draftHydrated.value = true
  }
}, () => {
  revision++
  stores.value = []
  categories.value = []
  category.value = ''
  title.value = ''
  description.value = ''
  price.value = ''
  photos.value = []
  draftHydrated.value = false
})

onLoad(options => {
  storeId.value = options?.storeId ?? ''
  if (!storeId.value) {
    uni.redirectTo({url:'/pages/institution-hub/index'})
    return
  }
  draftId.value = options?.draftId ?? ''
  initialCategory = options?.category ?? ''
  if (storeId.value) uni.setNavigationBarTitle({title: draftId.value ? '编辑服务草稿' : '发布服务帖'})
})

function saveServiceDraft() {
  if (loading.value || error.value || choosingPhoto.value || !storeId.value) return
  if (!hasServiceDraft.value) {
    toast('请先填写部分服务信息再存草稿')
    return
  }
  return run(async () => {
    const saved = await saveStoreDraft({
      draftId: draftId.value || undefined,
      storeId: storeId.value,
      kind: 'service',
      title: title.value || '未命名服务帖',
      excerpt: [
        price.value.trim() ? `¥${price.value.trim()}` : '',
        description.value.trim(),
      ].filter(Boolean).join(' · '),
      payload: {
        category: category.value,
        title: title.value,
        description: description.value,
        price: price.value,
      },
      photoPaths: photos.value,
    })
    draftId.value = saved.id
    toast('已保存到草稿箱')
  })
}

function publish() {
  if (loading.value || error.value || choosingPhoto.value) return
  return run(async () => {
    const owner = user.value?.id
    const amount = price.value.trim()
    if (amount && (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > 100000)) {
      throw new Error('请填写正确的服务价格')
    }
    const images = await Promise.all(photos.value.map(path => readPhoto(path, postPhotoLimitMb)))
    if (!owner || user.value?.id !== owner) return
    const {id,reviewStatus} = await api<{id:string;reviewStatus?:string}>('/h5/catalog/service-posts','POST',{
      requestKey: requestKey(),
      storeId:storeId.value,category:category.value,title:title.value,description:description.value,
      priceCents:amount ? Math.round(Number(amount)*100) : null,
      images,
    },35000)
    if (owner !== user.value?.id) return
    if (draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
    if (reviewStatus && reviewStatus!=='approved') {
      uni.redirectTo({url:'/pages/my-content/index?tab=reviews'})
      return
    }
    toast('服务帖已发布')
    const showDetail = () => uni.redirectTo({ url: '/pages/services/index?id=' + encodeURIComponent(id) })
    const pages = getCurrentPages<{ options?: { id?: string } }>()
    const previous = pages[pages.length - 2]
    if (previous?.route === 'pages/services/index' && !previous.options?.id) {
      uni.navigateBack({ fail: showDetail })
    } else {
      showDetail()
    }
  })
}
</script>

<template>
  <view class="pub-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <template v-if="selected?.enabled && selected.ready && !error">
        <view class="pub-byline">
          <UiIcon name="entry-shop" :size="17" />
          <text class="pub-name">{{ selected.name }}</text>
          <text class="pub-note">{{ draftId ? '编辑草稿' : '门店服务' }}</text>
        </view>
        <view class="pub-section">
          <PostPhotoPicker v-model="photos" v-model:choosing="choosingPhoto" label="服务配图"
            appearance="publish" :disabled="busy || loading" />
        </view>
        <view class="pub-section">
          <view class="pub-head"><text class="pub-title">服务内容</text><text class="pub-note">必填</text></view>
          <input id="service-publish-title" v-model="title" class="pub-input"
            aria-label="服务名称" :disabled="busy" :always-embed="true" maxlength="120" placeholder="服务名称，如猫咪全身洗护" />
          <view class="pub-detail">
            <textarea id="service-publish-description" v-model="description" class="pub-area"
              aria-label="服务详情" :disabled="busy" maxlength="5000" :cursor-spacing="90"
              placeholder="介绍服务项目、预计时长、适用宠物和预约须知" />
            <text class="pub-count">{{ description.length }} / 5000</text>
          </view>
        </view>
        <view class="pub-section">
          <view class="pub-head"><text class="pub-title">服务分类</text></view>
          <view v-if="categories.length <= 8" class="pub-tags" :class="{ 'service-categories': categories.length > 4 }">
            <button v-for="item in categories" :key="item.id" class="pub-chip"
              :class="{ selected: category === item.id }" :disabled="busy"
              @tap="category = item.id">{{ item.label }}</button>
          </view>
          <ChoiceField v-else v-model="category" appearance="publish" :options="categories" :disabled="busy" placeholder="选择服务分类" />
          <text v-if="!loading && !categories.length" class="pub-note">还没有可用的服务分类</text>
          <view class="price-row pub-row">
            <text>服务价格</text>
            <view class="price-field pub-row">
              <text>¥</text>
              <input v-model="price" class="pub-input pub-col" :disabled="busy" :always-embed="true"
                :cursor-spacing="90" type="digit" maxlength="9" aria-label="服务价格（元）" placeholder="选填" />
            </view>
          </view>
        </view>
        <view class="pub-footer">
          <text v-if="actionError" class="pub-error">{{ actionError }}</text>
          <button id="save-service-draft" class="pub-secondary"
            :disabled="busy || loading || choosingPhoto || !hasServiceDraft" @tap="saveServiceDraft">存草稿</button>
          <button id="publish-service-post" class="pub-primary"
            :disabled="busy || loading || choosingPhoto || !category || !title.trim() || !description.trim()" @tap="publish">发布服务帖</button>
        </view>
      </template>
      <view v-else-if="!loading && !error" class="card empty-card">请先完善门店所在城市和联系电话</view>
    </template>
  </view>
</template>

<style scoped>
.service-categories { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)) }
.service-categories .pub-chip { width: 100%; padding: 7px 3px }
.price-row { margin-top: 18px; justify-content: space-between; font-weight: 650 }
.price-field { width: 48%; background: var(--pub-fill); border-radius: 12px; padding-left: 12px }
.price-field input { text-align: right; padding-left: 0 }
</style>
