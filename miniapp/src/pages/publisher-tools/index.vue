<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import {
  institutionTypes,
  institutionPermissions,
  institutionContent,
  isQualification,
  qualifications,
  type InstitutionApplication,
  type QualificationType,
  type ContentType,
} from '../../../../shared/institutions.mjs'
import type { BoundStore } from '../../../../src/h5/types'
import projectPages from '../../pages.json'
import { api, confirm, go, toast, user } from '../../lib/client'
import { institutionsPath, type PublisherSubject } from '../../lib/institutions'
import { pageLoad, submitAction } from '../../lib/page'
import InstitutionApplicationForm from '../../components/InstitutionApplicationForm.vue'
import QualificationList from '../../components/QualificationList.vue'
import PublisherProfileEditor from '../../components/PublisherProfileEditor.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'

const tabs = [
  { id: 'publish', name: '发布内容' },
  { id: 'apply', name: '资质管理' },
  { id: 'profile', name: '主页资料' },
] as const
type WorkspaceTab = (typeof tabs)[number]['id']
const tab = ref<WorkspaceTab>('publish')
const loadedOwner = ref('')
const items = ref<InstitutionApplication[]>([]),
  stores = ref<BoundStore[]>([])
const selected = ref('')
let linkedSubject = ''
const requestedType = ref<QualificationType>()
const independentForm = ref(false)
const subjects = computed(() => {
  const result: PublisherSubject[] = stores.value.map((store) => ({
    kind: 'store',
    id: store.id,
    name: store.name,
    phone: store.phone || '',
    store,
  }))
  const seen = new Set<string>()
  for (const a of items.value)
    if (!a.storeId && !seen.has(a.institutionId)) {
      seen.add(a.institutionId)
      result.push({ kind: 'org', id: a.institutionId, name: a.subjectName || a.name, phone: a.phone })
    }
  return result
})
const subject = computed(() => subjects.value.find((s) => s.kind + ':' + s.id === selected.value))
const organizations = computed(() => subjects.value.filter(s => s.kind === 'org'))
const records = computed(() =>
  items.value.filter((a) =>
    subject.value?.kind === 'store'
      ? a.storeId === subject.value.id
      : subject.value?.kind === 'org' && !a.storeId && a.institutionId === subject.value.id
  )
)
const approved = computed(() =>
  records.value.filter((a) => a.status === 'approved' && a.available)
)
const occupied = computed(() =>
  records.value
    .filter((a) => a.status === 'approved' || a.status === 'pending')
    .map((a) => a.type)
)
const applicationType = computed(() => {
  const type = requestedType.value
  const current = subject.value
  if (!type || !current || current.store?.enabled === false || occupied.value.includes(type)) return
  if (current.kind === 'store' || !qualifications[type].site) return type
})
const initial = computed(() => records.value.find(record => record.type === applicationType.value))
const editing = computed(() => independentForm.value || !!applicationType.value)
const advancedProducts = projectPages.pages.some((p) => p.path === 'pages/store-product/index')
onLoad((o) => {
  if (o?.storeId) linkedSubject = 'store:' + o.storeId
  else if (o?.orgId) linkedSubject = 'org:' + o.orgId
  selected.value = linkedSubject
  const task = tabs.find(item => item.id === o?.mode) ?? (o?.storeId ? tabs[0] : undefined)
  if (task) {
    tab.value = task.id
    uni.setNavigationBarTitle({ title: task.name })
  }
  if (tab.value === 'apply' && linkedSubject && typeof o?.type === 'string' && isQualification(o.type)) {
    requestedType.value = o.type
  }
})
const { busy, run, error: actionError } = submitAction()
let generation = 0
const { loading, error, refresh } = pageLoad(
  async () => {
    const n = ++generation,
      owner = user.value?.id
    if (!owner) return
    const [a, s] = await Promise.all([
      api<{ items: InstitutionApplication[] }>(institutionsPath + '/workspace'),
      api<{ stores: BoundStore[] }>('/h5/catalog/stores/mine'),
    ])
    if (n !== generation || owner !== user.value?.id) return
    items.value = a.items
    stores.value = s.stores
    loadedOwner.value = owner
    if (requestedType.value && !applicationType.value) requestedType.value = undefined
  },
  () => {
    generation++
    loadedOwner.value = ''
    items.value = []
    stores.value = []
    selected.value = linkedSubject
    independentForm.value = false
  }
)
function chooseSubject() {
  selected.value = ''
}
function select(s: PublisherSubject) {
  selected.value = s.kind + ':' + s.id
  actionError.value = ''
}
function openQualifications(kind: PublisherSubject['kind'], id: string, type?: QualificationType) {
  go('publisher-tools', { mode: 'apply', [kind === 'store' ? 'storeId' : 'orgId']: id, ...(type ? { type } : {}) })
}
function selectTab(next: WorkspaceTab) {
  if (next === 'apply' && subject.value) openQualifications(subject.value.kind, subject.value.id)
  else tab.value = next
}
function openStoreQualifications(type: QualificationType) {
  const store = stores.value[0]
  if (store) openQualifications('store', store.id, type)
  else go('stores')
}
function startApplication(type: QualificationType) {
  if (subject.value) openQualifications(subject.value.kind, subject.value.id, type)
}
function closeForm() {
  if (requestedType.value && getCurrentPages().length > 1) {
    uni.navigateBack()
    return true
  }
  requestedType.value = undefined
  independentForm.value = false
  return false
}
async function submitted(id: string) {
  toast('已提交资质审核')
  if (closeForm()) return
  await refresh()
  const record = items.value.find((item) => item.id === id)
  if (record) {
    const kind = record.storeId ? 'store' : 'org'
    const subjectId = record.storeId ?? record.institutionId
    if (tab.value !== 'apply' || selected.value !== kind + ':' + subjectId) {
      if (tab.value !== 'apply') selected.value = kind + ':' + subjectId
      openQualifications(kind, subjectId)
    }
  }
}
function publish(a: InstitutionApplication, kind: ContentType) {
  if (kind === 'goods' && advancedProducts && a.storeId) return go('store-product', { storeId: a.storeId })
  go('institution-publish', { id: a.id, type: kind })
}
function openHome(s: PublisherSubject) {
  go(s.kind === 'store' ? 'storefront' : 'institution', { id: s.id })
}
function withdraw(a: InstitutionApplication) {
  return run(async () => {
    if (
      !(await confirm(
        '撤回' + institutionTypes[a.type],
        a.status === 'approved'
          ? '撤回后会关闭此项资质的发布权限并停止展示对应的认证内容。'
          : '确认撤回这次申请？'
      ))
    )
      return
    await api(institutionsPath + '/applications/' + a.id + '/withdraw', 'POST', {})
    await refresh()
  })
}
</script>
<template>
  <view class="screen workspace" :class="{ wizard: editing }">
    <LoginCard v-if="!user" />
    <InstitutionApplicationForm
      v-else-if="editing"
      :key="applicationType ? selected + applicationType : 'independent'"
      :initial="initial"
      :selected-type="applicationType"
      :store="applicationType ? subject?.store : undefined"
      :subject="applicationType && subject?.kind === 'org' ? subject : undefined"
      :occupied="applicationType ? occupied : []"
      @cancel="closeForm"
      @submitted="submitted"
    />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <template v-if="!loading && !error && loadedOwner === user?.id">
        <view v-if="!subject && selected" class="card empty-card">当前账号无法管理此主体</view>
        <view v-else-if="!subject" class="card subject-list">
          <button v-for="s in organizations" :key="s.kind + s.id" class="subject-row" @tap="select(s)">
            <text>{{ s.name }}</text
            ><text class="sub">管理 ›</text>
          </button>
          <text v-if="!organizations.length" class="sub">暂无独立机构</text>
          <button id="apply-independent" class="small" @tap="independentForm = true">申请独立机构资质</button>
          <button v-if="!stores.length" class="text-button" @tap="go('stores')">绑定实体门店</button>
        </view>
        <QualificationList
          v-else-if="tab === 'apply'"
          :records="records"
          :store="subject.store"
          :has-bound-store="stores.length > 0"
          :busy="busy"
          @apply="startApplication"
          @withdraw="withdraw"
          @open-store="openStoreQualifications"
        />
        <template v-else>
          <view v-if="subject.kind === 'org' || tab === 'publish'" class="subject-head">
            <view
              ><text class="sub">发布主体</text><text class="heading">{{ subject.name }}</text></view
            >
            <button v-if="subject.kind === 'org'" class="small" @tap="chooseSubject">机构列表</button>
          </view>
          <view v-if="subject.kind === 'org'" class="workspace-tabs"
            ><button
              v-for="t in tabs"
              :key="t.id"
              :id="'tab-' + t.id"
              :class="{ current: tab === t.id }"
              @tap="selectTab(t.id)"
            >
              {{ t.name }}
            </button></view
          >
          <template v-if="tab === 'publish'">
            <view v-if="!approved.length" class="card no-grant">
              <text>该主体尚无可用的发布资质</text
              ><button class="small" @tap="selectTab('apply')">查看或申请资质</button>
            </view>
            <view v-for="a in approved" :key="a.id" class="card grant">
              <text class="heading">{{ institutionTypes[a.type] }}</text>
              <view class="kind-list">
                <button
                  v-if="a.type === 'serviceAgency' && a.storeId"
                  class="small"
                  @tap="go('stores', { storeId: a.storeId })"
                >
                  发布周边服务
                </button>
                <button
                  v-for="k in institutionPermissions[a.type]"
                  :key="k"
                  class="small"
                  :id="'publish-' + k"
                  @tap="publish(a, k)"
                >
                  {{ institutionContent[k].label }}
                </button>
              </view>
            </view>
            <view v-if="approved.length && subject.kind === 'store'" class="card grant"
              ><text class="heading">门店日常</text
              ><view class="kind-list">
                <button class="small" @tap="go('feed', { mode: 'write', storeId: subject.id })">
                  门店动态
                </button>
                <button class="small" @tap="go('store-jobs', { mode: 'write', storeId: subject.id })">
                  提交招聘
                </button>
                <button class="small" @tap="go('stories', { mode: 'write', storeId: subject.id })">
                  宠物创作
                </button>
              </view></view
            >
          </template>
          <template v-if="tab === 'profile'"
            ><PublisherProfileEditor :subject="subject" /><button
              class="small"
              v-if="subject.kind === 'store' || approved.length"
              @tap="openHome(subject)"
            >
              查看公开主页
            </button></template
          >
        </template>
        <text v-if="actionError" class="error">{{ actionError }}</text>
      </template>
    </template>
    <FloatingDeskPet v-if="!editing" />
  </view>
</template>
<style scoped>
.workspace.wizard {
  padding: 0;
}
.subject-head,
.subject-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.subject-head {
  padding: 10px 3px 16px;
}
.subject-head .heading,
.subject-head .sub {
  display: block;
}
.subject-row {
  width: 100%;
  padding: 14px 0;
  border: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
  background: white;
  text-align: left;
}
.subject-list,
.grant,
.no-grant {
  display: grid;
  gap: 12px;
}
.subject-list .small,
.grant .small,
.grant .text-button {
  justify-self: start;
}
.workspace-tabs {
  display: flex;
  gap: 8px;
  margin: 0 0 16px;
}
.workspace-tabs button {
  flex: 1;
  border: 0;
  border-radius: 20px;
  background: #fff;
}
.workspace-tabs .current {
  background: #ffe05c;
  font-weight: 700;
}
.kind-list {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.grant {
  margin-top: 12px;
}
.workspace .heading {
  margin: 0;
}
</style>
