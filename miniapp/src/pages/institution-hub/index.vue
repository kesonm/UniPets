<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { isQualification, type InstitutionApplication, type QualificationType } from '../../../../shared/institutions.mjs'
import type { BoundStore, MerchantStoreProfile } from '../../../../src/h5/types'
import { api, toast, user } from '../../lib/client'
import { institutionsPath } from '../../lib/institutions'
import { loadStorePermissions } from '../../lib/stores'
import { storePublicationOptions, type StorePublisher } from '../../lib/qualification-home'
import { currentQualification } from '../../lib/qualifications'
import StorePublishMenu from '../../components/StorePublishMenu.vue'
import { pageLoad, submitAction } from '../../lib/page'
import InstitutionApplicationForm from '../../components/InstitutionApplicationForm.vue'
import QualificationList from '../../components/QualificationList.vue'
import StoreDetailsForm from '../../components/StoreDetailsForm.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'

const publisher = ref<StorePublisher>()
const mode = ref('open'), store = ref<BoundStore>(), records = ref<InstitutionApplication[]>([])
const selected = ref<QualificationType>(), ready = ref(false)
const {busy,error:actionError,run} = submitAction()
onLoad(o => {
  mode.value = o?.mode || 'open'
  if (isQualification(o?.type || '')) selected.value = o!.type as QualificationType
  uni.setNavigationBarTitle({title: mode.value==='qualifications' ? '资质管理' : mode.value==='publish' ? '发布内容' : '申请门店'})
})
function enter(id:string, disabled=false) {
  uni.redirectTo({url:'/pages/storefront/index?id='+encodeURIComponent(id)+(disabled?'&tab=manage':'')})
}
const {loading,error,refresh} = pageLoad(async () => {
  const owner = user.value?.id
  if (!owner) return
  if (mode.value === 'publish') {
    publisher.value = undefined
    const current = await loadStorePermissions()
    if (owner !== user.value?.id) return
    if (!current || !storePublicationOptions(current).length) throw new Error('当前门店暂无可发布的内容')
    publisher.value = current
    ready.value = true
    return
  }
  const {stores} = await api<{stores:BoundStore[]}>('/h5/catalog/stores/mine')
  if (owner!==user.value?.id) return
  store.value = stores[0]
  if (store.value && mode.value==='open') { enter(store.value.id,!store.value.enabled); return }
  if (store.value) {
    const {items} = await api<{items:InstitutionApplication[]}>(institutionsPath+'/workspace')
    if (owner!==user.value?.id) return
    records.value = items.filter(g=>g.storeId===store.value?.id)
    const existing = selected.value && currentQualification(records.value,selected.value)
    if (existing?.status==='pending' || existing?.status==='approved') selected.value=undefined
  }
  ready.value=true
}, () => {publisher.value=undefined; store.value=undefined; records.value=[]; ready.value=false; selected.value=undefined})
function create(profile:MerchantStoreProfile) {
  const owner=user.value?.id
  return run(async()=>{
    const result=await api<{id:string}>('/h5/catalog/stores/mine','POST',{...profile})
    if (owner===user.value?.id) enter(result.id)
  })
}
function withdraw(grant:InstitutionApplication) {
  uni.showModal({title:grant.status==='approved'?'撤回这项认证？':'撤回这次申请？',content:'撤回后可以重新申请。',success:r=>{
    if (r.confirm) void run(async()=>{await api(institutionsPath+'/applications/'+grant.id+'/withdraw','POST'); await refresh()})
  }})
}
async function submitted() { selected.value=undefined; toast('已提交审核'); await refresh() }
function back() { uni.navigateBack({fail:()=>uni.switchTab({url:'/pages/account/index'})}) }
</script>
<template>
  <view :class="mode === 'publish' ? 'publish-hub' : 'screen'">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading && !ready" :error="error" @retry="refresh" />
      <template v-if="ready && !error">
        <StorePublishMenu v-if="publisher" inline :publisher="publisher" />
        <StoreDetailsForm v-else-if="!store && mode!=='publish'" :busy="busy" :error="actionError" @save="create" @cancel="back" />
        <template v-else-if="store && mode==='qualifications'">
          <InstitutionApplicationForm v-if="selected" :key="selected" :store="store" :selected-type="selected"
            :initial="currentQualification(records,selected)" @cancel="selected=undefined" @submitted="submitted" />
          <QualificationList v-else :store="store" :records="records" :busy="busy" @apply="selected=$event" @withdraw="withdraw" />
        </template>
        <text v-if="store && actionError" class="error">{{ actionError }}</text>
      </template>
    </template>
    <FloatingDeskPet v-if="mode !== 'publish'" />
  </view>
</template>
<style scoped>
.publish-hub { padding: 12px 12px calc(16px + env(safe-area-inset-bottom, 0px)) }
</style>
