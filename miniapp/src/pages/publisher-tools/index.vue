<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { institutionTypes, isQualification, type InstitutionApplication, type QualificationType } from '../../../../shared/institutions.mjs'
import type { BoundStore } from '../../../../src/h5/types'
import { api, confirm, go, toast, user } from '../../lib/client'
import { institutionsPath, type PublisherSubject } from '../../lib/institutions'
import { pageLoad, submitAction } from '../../lib/page'
import InstitutionApplicationForm from '../../components/InstitutionApplicationForm.vue'
import QualificationList from '../../components/QualificationList.vue'
import PublicationMenu from '../../components/PublicationMenu.vue'
import PublisherProfileEditor from '../../components/PublisherProfileEditor.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'

const titles = { publish: '发布内容', apply: '资质管理', profile: '主页资料' } as const
const tab = ref<keyof typeof titles>('publish')
const storeId = ref('')
const store = ref<BoundStore>()
const records = ref<InstitutionApplication[]>([])
const requestedType = ref<QualificationType>()
const loadedOwner = ref('')
const subject = computed<PublisherSubject | undefined>(() => store.value && ({
  kind: 'store', id: store.value.id, name: store.value.name, phone: store.value.phone || '', store: store.value,
}))
const approved = computed(() => records.value.filter(a => a.status === 'approved' && a.available))
const applicationType = computed(() => {
  const type = requestedType.value
  if (!type || !store.value?.enabled) return
  if (!records.value.some(a => a.type === type && (a.status === 'pending' || a.status === 'approved'))) return type
})
const initial = computed(() => records.value.find(a => a.type === applicationType.value))
const publishing = computed(() => !!store.value && tab.value === 'publish')

onLoad(options => {
  if (!options?.storeId) {
    uni.redirectTo({ url: '/pages/stores/index' })
    return
  }
  storeId.value = options.storeId
  if (options.mode === 'apply' || options.mode === 'profile') tab.value = options.mode
  uni.setNavigationBarTitle({ title: titles[tab.value] })
  if (tab.value === 'apply' && typeof options.type === 'string' && isQualification(options.type)) {
    requestedType.value = options.type
  }
})

const { busy, run, error: actionError } = submitAction()
let generation = 0
const { loading, error, refresh } = pageLoad(async () => {
  const n = ++generation, owner = user.value?.id
  if (!owner || !storeId.value) return
  const [workspace, mine] = await Promise.all([
    api<{ items: InstitutionApplication[] }>(institutionsPath + '/workspace'),
    api<{ stores: BoundStore[] }>('/h5/catalog/stores/mine'),
  ])
  if (n !== generation || owner !== user.value?.id) return
  store.value = mine.stores.find(item => item.id === storeId.value)
  records.value = workspace.items.filter(a => a.storeId === storeId.value)
  loadedOwner.value = owner
  if (!applicationType.value) requestedType.value = undefined
}, () => {
  generation++
  loadedOwner.value = ''
  store.value = undefined
  records.value = []
})

function openQualifications(type?: QualificationType) {
  if (store.value) go('publisher-tools', { mode: 'apply', storeId: store.value.id, ...(type ? { type } : {}) })
}
function closeForm() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else requestedType.value = undefined
}
function submitted() {
  toast('已提交资质审核')
  if (getCurrentPages().length === 1) void refresh()
  closeForm()
}
function withdraw(a: InstitutionApplication) {
  return run(async () => {
    if (!(await confirm('撤回' + institutionTypes[a.type], a.status === 'approved'
      ? '撤回后会关闭此项资质的发布权限并停止展示对应的认证内容。' : '确认撤回这次申请？'))) return
    await api(institutionsPath + '/applications/' + a.id + '/withdraw', 'POST', {})
    await refresh()
  })
}
</script>
<template>
  <view class="screen workspace" :class="{ wizard: applicationType, publishing }">
    <LoginCard v-if="!user" />
    <InstitutionApplicationForm
      v-else-if="applicationType && store"
      :key="store.id + applicationType"
      :initial="initial"
      :selected-type="applicationType"
      :store="store"
      @cancel="closeForm"
      @submitted="submitted"
    />
    <template v-else-if="storeId">
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <template v-if="!loading && !error && loadedOwner === user?.id">
        <view v-if="!store || !subject" class="card empty-card">当前账号无法管理这家门店</view>
        <QualificationList v-else-if="tab === 'apply'" :store="store" :records="records" :busy="busy"
          @apply="openQualifications" @withdraw="withdraw" />
        <PublicationMenu v-else-if="tab === 'publish'" :subject="subject" :grants="approved" @qualify="openQualifications()" />
        <template v-else>
          <PublisherProfileEditor :subject="subject" />
          <button class="small" @tap="go('storefront', { id: store.id })">查看公开主页</button>
        </template>
        <text v-if="actionError" class="error">{{ actionError }}</text>
      </template>
    </template>
    <FloatingDeskPet v-if="store && !applicationType && !publishing" />
  </view>
</template>
<style scoped>
.workspace.wizard { padding: 0; }
.workspace.publishing {
  padding-top: 8px;
  padding-bottom: calc(20px + env(safe-area-inset-bottom, 0px));
}
</style>
