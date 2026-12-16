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
const pendingProfile = ref<MerchantStoreProfile>()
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
}, () => {publisher.value=undefined; store.value=undefined; pendingProfile.value=undefined; records.value=[]; ready.value=false; selected.value=undefined})
function captureProfile(profile:MerchantStoreProfile) {
  pendingProfile.value = profile
  uni.setNavigationBarTitle({ title: '选择首申资质' })
}
function withdraw(grant:InstitutionApplication) {
  uni.showModal({title:grant.status==='approved'?'撤回这项认证？':'撤回这次申请？',content:'撤回后可以重新申请。',success:r=>{
    if (r.confirm) void run(async()=>{await api(institutionsPath+'/applications/'+grant.id+'/withdraw','POST'); await refresh()})
  }})
}
async function submitted(_id:string, createdStoreId?:string) {
  selected.value=undefined
  if (createdStoreId) {
    pendingProfile.value=undefined
    toast('门店与首项资质已提交审核')
    enter(createdStoreId)
    return
  }
  toast('已提交审核')
  await refresh()
}
function back() { uni.navigateBack({fail:()=>uni.switchTab({url:'/pages/account/index'})}) }
</script>
<template>
  <view :class="mode === 'publish' ? 'publish-hub' : 'screen'">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading && !ready" :error="error" @retry="refresh" />
      <template v-if="ready && !error">
        <StorePublishMenu v-if="publisher" inline :publisher="publisher" />
        <template v-else-if="!store && mode!=='publish'">
          <StoreDetailsForm v-if="!pendingProfile" :busy="busy" :error="actionError" @save="captureProfile" @cancel="back" />
          <InstitutionApplicationForm
            v-else-if="selected"
            :key="selected"
            :store-profile="pendingProfile"
            :selected-type="selected"
            @cancel="selected=undefined"
            @submitted="submitted"
          />
          <view v-else class="first-qual-wrap">
            <view class="card first-qual-banner">
              <text class="first-qual-title">第 2 步：选择至少 1 项首申资质</text>
              <text class="first-qual-sub">门店「{{ pendingProfile.name }}」需伴随任意一项资质同步申请，开通后可随时在资质管理中补充其他资质。</text>
              <button class="text-button" @tap="pendingProfile=undefined">← 返回修改门店资料</button>
            </view>
            <QualificationList
              :store="{ id: '', publicId: '', name: pendingProfile.name, address: pendingProfile.address, phone: pendingProfile.phone, enabled: true, ready: true, cityCode: pendingProfile.cityCode ?? null, location: pendingProfile.location, logoVersion: null }"
              :records="[]"
              :busy="busy"
              @apply="selected=$event"
              @withdraw="withdraw"
            />
          </view>
        </template>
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
.first-qual-wrap { display: flex; flex-direction: column; gap: 12px; }
.first-qual-banner { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; }
.first-qual-title { font-size: 16px; font-weight: 700; color: #1f332a; }
.first-qual-sub { font-size: 13px; color: #5f6f66; line-height: 1.5; }
</style>
