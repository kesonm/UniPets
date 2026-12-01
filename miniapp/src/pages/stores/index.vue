<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { type ServiceCategory } from '../../../../shared/h5-discovery.mjs'
import type { BoundStore } from '../../../../src/h5/types'
import { api, toast, user } from '../../lib/client'
import { pageLoad, submitAction } from '../../lib/page'
import { postPhotoLimitMb, readPhoto } from '../../lib/photo'
import ChoiceField from '../../components/ChoiceField.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import PostPhotoPicker from '../../components/PostPhotoPicker.vue'

const stores = ref<BoundStore[]>([])
const endpoint = '/h5/catalog/stores'
const storeId = ref('')
const selected = computed(() => stores.value.find(store => store.id === storeId.value))
const categories = ref<ServiceCategory[]>([])
const category = ref('')
const title = ref('')
const description = ref('')
const price = ref('')
const photos = ref<string[]>([])
const choosingPhoto = ref(false)
const {run,busy,error:actionError} = submitAction()
let revision = 0
const {loading,error,refresh} = pageLoad(async () => {
  const current = ++revision
  const owner = user.value?.id
  if (!owner || !storeId.value) return
  const {stores:owned} = await api<{stores:BoundStore[]}>(endpoint+'/mine')
  if (current !== revision || owner !== user.value?.id) return
  stores.value = owned
  if (storeId.value && selected.value?.ready && selected.value.enabled) {
    const result = await api<{items:ServiceCategory[]}>('/h5/catalog/service-categories')
    if (current !== revision) return
    categories.value = result.items
    if (!categories.value.some(item => item.id === category.value)) category.value = categories.value[0]?.id ?? ''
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
})

onLoad(options => {
  storeId.value = options?.storeId ?? ''
  if (!storeId.value) {
    uni.redirectTo({url:'/pages/qualification/index?type=petStore'})
    return
  }
  if (storeId.value) uni.setNavigationBarTitle({title:'发布服务帖'})
})

function publish() {
  if (choosingPhoto.value) return
  return run(async () => {
    const owner = user.value?.id
    const amount = price.value.trim()
    if (amount && (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > 100000)) {
      throw new Error('请填写正确的服务价格')
    }
    const images = await Promise.all(photos.value.map(path => readPhoto(path, postPhotoLimitMb)))
    if (!owner || user.value?.id !== owner) return
    const {id} = await api<{id:string}>('/h5/catalog/service-posts','POST',{
      storeId:storeId.value,category:category.value,title:title.value,description:description.value,
      priceCents:amount ? Math.round(Number(amount)*100) : null,
      images,
    },35000)
    toast('服务帖已发布')
    uni.redirectTo({url:'/pages/services/index?id='+id})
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
          <ChoiceField v-model="category" :options="categories" placeholder="选择服务分类" />
          <text class="label">服务名称</text>
          <input id="service-publish-title" v-model="title" :always-embed="true" maxlength="120" placeholder="例如宠物洗护" />
          <text class="label">服务详情</text>
          <textarea id="service-publish-description" v-model="description" maxlength="5000" placeholder="填写服务内容" />
          <text class="label">价格（元，选填）</text>
          <input v-model="price" :always-embed="true" type="digit" maxlength="9" placeholder="填写价格" />
          <PostPhotoPicker v-model="photos" v-model:choosing="choosingPhoto" label="服务配图" :disabled="busy || loading" />
          <text v-if="actionError" class="error">{{ actionError }}</text>
          <view class="actions">
            <button id="publish-service-post" class="primary" :disabled="busy || loading || choosingPhoto || !category || !title.trim() || !description.trim()" @tap="publish">发布服务帖</button>
          </view>
        </view>
      </template>
      <view v-else-if="!loading && !error" class="card empty-card">请先取得服务机构资质并完善经营资料</view>
    </template>
  </view>
</template>
