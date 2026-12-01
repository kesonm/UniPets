<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { isQualification } from '../../../../shared/institutions.mjs'
import type { BoundStore } from '../../../../src/h5/types'
import { api, user } from '../../lib/client'
import type { PublisherSubject } from '../../lib/institutions'
import { pageLoad } from '../../lib/page'
import PublisherProfileEditor from '../../components/PublisherProfileEditor.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'

const storeId = ref(''), store = ref<BoundStore>()
const subject = computed<PublisherSubject | undefined>(() => store.value && ({
  kind:'store', id:store.value.id, name:store.value.name, store:store.value,
}))
onLoad(options => {
  if (options?.mode === 'profile' && options.storeId) {
    storeId.value = options.storeId
    uni.setNavigationBarTitle({title:'门店主页资料'})
  } else if (isQualification(options?.type || '')) {
    uni.redirectTo({url:'/pages/qualification/index?type='+encodeURIComponent(options!.type)})
  } else uni.switchTab({url:'/pages/account/index'})
})
const { loading, error, refresh } = pageLoad(async () => {
  const owner = user.value?.id
  if (!owner || !storeId.value) return
  const result = await api<{stores:BoundStore[]}>('/h5/catalog/stores/mine')
  if (owner === user.value?.id) store.value = result.stores.find(s => s.id === storeId.value)
}, () => { store.value=undefined })
</script>
<template>
  <view v-if="storeId" class="screen">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <PublisherProfileEditor v-if="subject" :subject="subject" />
      <view v-else-if="!loading && !error" class="card empty-card">当前账号无法管理这家门店</view>
    </template>
  </view>
</template>
