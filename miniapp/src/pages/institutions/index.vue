<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import {
  applicationStatuses,
  institutionTypes,
  institutionPermissions,
  institutionContent,
  isQualification,
  legacySplits,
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
import PublisherProfileEditor from '../../components/PublisherProfileEditor.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'

const tabs = [
  { id: 'publish', name: '发布内容' },
  { id: 'apply', name: '资质管理' },
  { id: 'profile', name: '主页资料' },
] as const
const tab = ref<(typeof tabs)[number]['id']>('publish')
const items = ref<InstitutionApplication[]>([]),
  stores = ref<BoundStore[]>([])
const selected = ref(''),
  editing = ref(false),
  independent = ref(false),
  initial = ref<InstitutionApplication>()
const splitting = ref(''),
  splitTypes = ref<QualificationType[]>([])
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
const records = computed(() =>
  items.value.filter((a) =>
    subject.value?.kind === 'store'
      ? a.storeId === subject.value.id
      : subject.value?.kind === 'org' && !a.storeId && a.institutionId === subject.value.id
  )
)
const approved = computed(() =>
  records.value.filter((a) => isQualification(a.type) && a.status === 'approved' && a.available)
)
const occupied = computed(() =>
  records.value
    .filter((a) => a.status === 'approved' || a.status === 'pending')
    .map((a) => a.type)
    .filter(isQualification)
)
const advancedProducts = projectPages.pages.some((p) => p.path === 'pages/store-product/index')
onLoad((o) => {
  if (o?.storeId) selected.value = 'store:' + o.storeId
  else if (o?.orgId) selected.value = 'org:' + o.orgId
  if (o?.mode === 'apply' || o?.mode === 'profile') tab.value = o.mode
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
    if (!selected.value && subjects.value.length === 1) select(subjects.value[0])
  },
  () => {
    generation++
    items.value = []
    stores.value = []
    selected.value = ''
    closeForm()
    splitting.value = ''
  }
)
function chooseSubject() {
  selected.value = ''
  splitting.value = ''
}
function chooseSplit(id: string) {
  splitting.value = id
  splitTypes.value = []
}
function select(s: PublisherSubject) {
  selected.value = s.kind + ':' + s.id
  splitting.value = ''
  actionError.value = ''
}
function start(item?: InstitutionApplication, standalone = false) {
  initial.value = item
  independent.value = standalone
  editing.value = true
  actionError.value = ''
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function closeForm() {
  editing.value = false
  initial.value = undefined
  independent.value = false
}
async function submitted(id: string) {
  closeForm()
  tab.value = 'apply'
  await refresh()
  const record = items.value.find((item) => item.id === id)
  if (record) selected.value = record.storeId ? 'store:' + record.storeId : 'org:' + record.institutionId
  toast('已提交资质审核')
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
function toggle(type: QualificationType) {
  splitTypes.value = splitTypes.value.includes(type)
    ? splitTypes.value.filter((i) => i !== type)
    : [...splitTypes.value, type]
}
function split(a: InstitutionApplication) {
  return run(async () => {
    await api(institutionsPath + '/applications/' + a.id + '/split', 'POST', { types: splitTypes.value })
    splitting.value = ''
    await refresh()
    toast('已分别提交审核')
  })
}
</script>
<template>
  <view class="screen workspace" :class="{ wizard: editing }">
    <LoginCard v-if="!user" />
    <InstitutionApplicationForm
      v-else-if="editing"
      :key="selected + String(independent)"
      :initial="initial"
      :store="independent ? undefined : subject?.store"
      :subject="!independent && subject?.kind === 'org' ? subject : undefined"
      :occupied="independent ? [] : occupied"
      @cancel="closeForm"
      @submitted="submitted"
    />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <template v-if="!loading && !error">
        <view v-if="!subject" class="card subject-list">
          <text class="heading">选择发布主体</text>
          <button v-for="s in subjects" :key="s.kind + s.id" class="subject-row" @tap="select(s)">
            <text>{{ s.name }}</text
            ><text class="sub">{{ s.kind === 'store' ? '门店' : '独立机构' }} ›</text>
          </button>
          <button class="small" @tap="start(undefined, true)">申请独立机构资质</button>
          <button v-if="!stores.length" class="text-button" @tap="go('stores')">绑定实体门店</button>
        </view>
        <template v-else>
          <view class="subject-head">
            <view
              ><text class="sub">当前发布主体</text><text class="heading">{{ subject.name }}</text></view
            >
            <button
              v-if="subjects.length > 1"
              class="small"
              @tap="chooseSubject"
            >
              切换主体
            </button>
          </view>
          <view class="workspace-tabs"
            ><button
              v-for="t in tabs"
              :key="t.id"
              :id="'tab-' + t.id"
              :class="{ current: tab === t.id }"
              @tap="tab = t.id"
            >
              {{ t.name }}
            </button></view
          >
          <template v-if="tab === 'publish'">
            <view v-if="!approved.length" class="card no-grant">
              <text>该主体尚无可用的发布资质</text
              ><button class="small" @tap="tab = 'apply'">查看或申请资质</button>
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
          <template v-if="tab === 'apply'">
            <button
              id="apply-qualification"
              class="primary"
              :disabled="subject.store && !subject.store.enabled"
              @tap="start()"
            >
              申请新资质
            </button>
            <view v-for="a in records" :key="a.id" class="card grant org-record">
              <view class="spread"
                ><text class="heading">{{ institutionTypes[a.type] }}</text
                ><text class="sub">{{
                  !isQualification(a.type) && a.status === 'pending'
                    ? '待选择拆分资质'
                    : applicationStatuses[a.status]
                }}</text></view
              >
              <text v-if="!a.available" class="sub">经营地点已变更或暂停</text>
              <text v-if="a.reason" class="sub">{{ a.reason }}</text>
              <template
                v-if="
                  !isQualification(a.type) &&
                  (a.status === 'pending' ||
                    a.status === 'approved' ||
                    (a.status === 'withdrawn' && records.some((row) => row.sourceId === a.id)))
                "
              >
                <button
                  v-if="splitting !== a.id"
                  class="small"
                  @tap="chooseSplit(a.id)"
                >
                  复用材料申请独立资质
                </button>
                <view v-else class="kind-list">
                  <button
                    v-for="t in legacySplits[a.type]"
                    :key="t"
                    :disabled="occupied.includes(t)"
                    :class="splitTypes.includes(t) ? 'primary' : 'small'"
                    @tap="toggle(t)"
                  >
                    {{ institutionTypes[t] }}
                  </button>
                  <button class="small" :disabled="busy || !splitTypes.length" @tap="split(a)">
                    提交所选资质
                  </button>
                </view>
              </template>
              <button
                v-if="a.status === 'pending' || a.status === 'approved'"
                class="text-button"
                :disabled="busy"
                @tap="withdraw(a)"
              >
                撤回{{ a.status === 'approved' ? '认证' : '申请' }}
              </button>
              <button
                v-else-if="isQualification(a.type) && !occupied.includes(a.type)"
                class="small"
                @tap="start(a)"
              >
                重新申请
              </button>
            </view>
            <button class="text-button" @tap="start(undefined, true)">为独立机构申请资质</button>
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
