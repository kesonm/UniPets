<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  applicationStatuses,
  institutionTypes,
  type InstitutionApplication,
} from '../../../../shared/institutions.mjs'
import type { BoundStore } from '../../../../src/h5/types'
import { api, confirm, go, toast, user } from '../../lib/client'
import { institutionsPath } from '../../lib/institutions'
import { pageLoad, submitAction } from '../../lib/page'
import InstitutionApplicationForm from '../../components/InstitutionApplicationForm.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'

const items = ref<InstitutionApplication[]>([])
const stores = ref<BoundStore[]>([])
const editing = ref(false)
const initial = ref<InstitutionApplication>()
const names = computed(() => [...new Set(items.value.map((item) => item.name))])
const { busy, run, error: actionError } = submitAction()
const { loading, error, refresh } = pageLoad(
  async () => {
    if (!user.value) return
    const [applications, owned] = await Promise.all([
      api<{ items: InstitutionApplication[] }>(institutionsPath + '/mine'),
      api<{ stores: BoundStore[] }>('/h5/catalog/stores/mine'),
    ])
    items.value = applications.items
    stores.value = owned.stores
  },
  () => {
    items.value = []
    stores.value = []
    editing.value = false
    initial.value = undefined
  }
)
function start(item?: InstitutionApplication) {
  actionError.value = ''
  initial.value = item
  editing.value = true
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function closeForm() {
  editing.value = false
  initial.value = undefined
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function submitted() {
  closeForm()
  toast('已提交审核')
  void refresh()
}
function withdraw(item: InstitutionApplication) {
  return run(async () => {
    if (
      !(await confirm(
        '撤回' + institutionTypes[item.type],
        item.status === 'approved'
          ? '撤回后，此项资质的发布权限将关闭，相关机构内容也会停止展示。'
          : '确认撤回这次申请？'
      ))
    )
      return
    await api(institutionsPath + '/applications/' + item.id + '/withdraw', 'POST', {})
    await refresh()
  })
}
</script>
<template>
  <view class="screen org-screen" :class="{ 'application-open': editing }">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState v-if="!editing" :error="error" :loading="loading" @retry="refresh" />
      <view v-if="!editing" class="org-actions">
        <button class="primary" @tap="start()">申请机构认证</button>
      </view>
      <InstitutionApplicationForm
        v-if="editing"
        :initial="initial"
        :stores="stores"
        :loading-stores="loading"
        :stores-error="error"
        :known-names="names"
        @retry-stores="refresh"
        @cancel="closeForm"
        @submitted="submitted"
      />
      <template v-else>
        <view v-if="!items.length && !loading && !error" class="card empty-card">还没有机构入驻记录</view>
        <view v-for="item in items" :key="item.id" class="card org-record">
          <view class="spread">
            <text class="heading">{{ item.name }}</text>
            <text class="org-status">{{ applicationStatuses[item.status] }}</text>
          </view>
          <text class="sub">{{ institutionTypes[item.type] }} · {{ item.storeName || '独立机构' }}</text>
          <text v-if="item.reason" class="line">审核说明 · {{ item.reason }}</text>
          <text
            v-if="!item.available && (item.status === 'pending' || item.status === 'approved')"
            class="sub"
          >
            经营地点已变更或暂停，请核对后重新申请。
          </text>
          <view class="actions">
            <template v-if="item.status === 'approved' && item.available">
              <button class="primary" @tap="go('institution-publish', { id: item.id })">发布内容</button>
              <button class="small" @tap="go('institution', { id: item.institutionId })">机构主页</button>
            </template>
            <button
              v-if="item.status === 'pending' || item.status === 'approved'"
              class="text-button"
              :disabled="busy"
              @tap="withdraw(item)"
            >
              撤回{{ item.status === 'approved' ? '认证' : '申请' }}
            </button>
            <button v-else class="small" @tap="start(item)">重新申请</button>
          </view>
        </view>
      </template>
      <text v-if="actionError" class="error" role="status">{{ actionError }}</text>
    </template>
    <FloatingDeskPet v-if="!editing" />
  </view>
</template>
<style scoped>
.org-actions {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 12px;
}
.org-record .heading {
  margin: 0;
}
.org-status {
  flex: none;
  color: var(--gold-ink);
  font-size: 12px;
}
.org-screen.application-open {
  padding: 0;
}
.org-record .actions {
  margin-top: 14px;
}
</style>
