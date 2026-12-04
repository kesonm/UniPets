<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { isQualification, type InstitutionApplication, type QualificationType } from '../../../../shared/institutions.mjs'
import type { BoundStore, MerchantStoreProfile } from '../../../../src/h5/types'
import { api, go, toast, user } from '../../lib/client'
import { institutionsPath } from '../../lib/institutions'
import { currentQualification } from '../../lib/qualifications'
import { storePublicationOptions, openPublicationForm } from '../../lib/qualification-home'
import { pageLoad, submitAction } from '../../lib/page'
import InstitutionApplicationForm from '../../components/InstitutionApplicationForm.vue'
import QualificationList from '../../components/QualificationList.vue'
import StoreDetailsForm from '../../components/StoreDetailsForm.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'

const mode = ref('open'), store = ref<BoundStore>(), records = ref<InstitutionApplication[]>([])
const selected = ref<QualificationType>(), ready = ref(false)
const actions = computed(() => storePublicationOptions(records.value))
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
}, () => {store.value=undefined; records.value=[]; ready.value=false; selected.value=undefined})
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
function basePost(page:string) { if (store.value?.enabled) go(page,{storeId:store.value.id,mode:'write'}) }
function back() { uni.navigateBack({fail:()=>uni.switchTab({url:'/pages/account/index'})}) }
</script>
<template>
  <view class="screen">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading && !ready" :error="error" @retry="refresh" />
      <template v-if="ready && !error">
        <StoreDetailsForm v-if="!store" :busy="busy" :error="actionError" @save="create" @cancel="back" />
        <template v-else-if="mode==='qualifications'">
          <InstitutionApplicationForm v-if="selected" :key="selected" :store="store" :selected-type="selected"
            :initial="currentQualification(records,selected)" @cancel="selected=undefined" @submitted="submitted" />
          <QualificationList v-else :store="store" :records="records" :busy="busy" @apply="selected=$event" @withdraw="withdraw" />
        </template>
        <template v-else-if="mode==='publish' && store.enabled">
          <view class="card actions"><text class="heading">门店日常</text>
            <button @tap="basePost('feed')">社交动态</button><button @tap="basePost('story-article')">图文创作</button><button @tap="basePost('story-video')">视频创作</button>
          </view>
          <view v-if="actions.length" class="card actions"><text class="heading">经营业务</text>
            <button v-for="option in actions" :key="option.key" @tap="openPublicationForm(option.grant,option.action)">{{ option.label }}</button>
          </view>
        </template>
        <text v-if="store && actionError" class="error">{{ actionError }}</text>
      </template>
    </template>
  </view>
</template>
<style scoped>
.actions { display:flex; flex-wrap:wrap; gap:10px; padding:16px; }
.actions .heading { width:100%; }
.actions button { margin:0; padding:7px 12px; background:var(--accent-wash); color:var(--accent-ink); border-radius:12px; }
</style>
