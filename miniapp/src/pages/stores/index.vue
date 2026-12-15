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
    const {id} = await api<{id:string}>('/h5/catalog/service-posts','POST',{
      requestKey: requestKey(),
      storeId:storeId.value,category:category.value,title:title.value,description:description.value,
      priceCents:amount ? Math.round(Number(amount)*100) : null,
      images,
    },35000)
    if (owner !== user.value?.id) return
    if (draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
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
  <view class="screen">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <template v-if="selected?.enabled && selected.ready && !error">
        <view class="card">
          <text class="heading">{{ selected.name }}</text>
          <text class="label">分类</text>
          <ChoiceField v-model="category" :options="categories" :disabled="busy" placeholder="选择服务分类" />
          <text class="label">服务名称</text>
          <input id="service-publish-title" v-model="title" :disabled="busy" :always-embed="true" maxlength="120" placeholder="例如宠物洗护" />
          <text class="label">服务详情</text>
          <textarea id="service-publish-description" v-model="description" :disabled="busy" maxlength="5000" placeholder="填写服务内容" />
          <text class="label">价格（元，选填）</text>
          <input v-model="price" :disabled="busy" :always-embed="true" type="digit" maxlength="9" placeholder="填写价格" />
          <PostPhotoPicker v-model="photos" v-model:choosing="choosingPhoto" label="服务配图" :disabled="busy || loading" />
          <text v-if="actionError" class="error">{{ actionError }}</text>
          <view class="actions service-submit-row">
            <button id="save-service-draft" class="service-draft-btn" :disabled="busy || loading || choosingPhoto || !hasServiceDraft" @tap="saveServiceDraft">存草稿</button>
            <button id="publish-service-post" class="primary service-publish-btn" :disabled="busy || loading || choosingPhoto || !category || !title.trim() || !description.trim()" @tap="publish">发布服务帖</button>
          </view>
        </view>
      </template>
      <view v-else-if="!loading && !error" class="card empty-card">请先完善门店所在城市和联系电话</view>
    </template>
  </view>
</template>

<style scoped>
.service-submit-row { flex-wrap: nowrap; gap: 10px; margin-top: 14px; }
.service-draft-btn { flex: 1; min-height: 44px; border-radius: 12px; }
.service-publish-btn { flex: 1.8; min-height: 44px; border-radius: 12px; }
</style>
