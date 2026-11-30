<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  applicationStatuses,
  institutionTypes,
  type InstitutionApplication,
  type InstitutionType,
} from '../../../../shared/institutions.mjs'
import type { BoundStore } from '../../../../src/h5/types'
import { api, confirm, go, toast, user } from '../../lib/client'
import { institutionsPath } from '../../lib/institutions'
import { pageLoad, submitAction } from '../../lib/page'
import { postPhotoLimitMb, readPhoto } from '../../lib/photo'
import ChoiceField from '../../components/ChoiceField.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import PostPhotoPicker from '../../components/PostPhotoPicker.vue'

const items = ref<InstitutionApplication[]>([])
const stores = ref<BoundStore[]>([])
const editing = ref(false)
const name = ref(''),
  type = ref<InstitutionType>('merchant'),
  storeId = ref('')
const phone = ref(''),
  reference = ref(''),
  notes = ref('')
const proofs = ref<string[]>([]),
  choosing = ref(false)
const requiredSite = computed(() => type.value === 'merchant' || type.value === 'hospital')
const typeOptions = Object.entries(institutionTypes).map(([id, label]) => ({ id, label }))
const referenceLabel = computed(
  () =>
    ({
      hospital: '动物诊疗许可证编号',
      charity: '慈善组织登记编号',
      school: '登记或办学证照编号',
      rescue: '登记或合作机构编号',
      merchant: '统一社会信用代码',
    })[type.value]
)
const siteOptions = computed(() => [
  ...(requiredSite.value ? [] : [{ id: '', label: '机构独立入驻' }]),
  ...stores.value.filter((s) => s.enabled).map((s) => ({ id: s.id, label: s.name })),
])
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
    proofs.value = []
  }
)
function start(item?: InstitutionApplication) {
  name.value = item?.name || ''
  type.value = item?.type || 'merchant'
  storeId.value = item?.storeId || ''
  phone.value = item?.phone || ''
  reference.value = item?.reference || ''
  notes.value = item?.notes || ''
  proofs.value = []
  actionError.value = ''
  editing.value = true
}
function cancelForm() {
  editing.value = false
  actionError.value = ''
  proofs.value = []
}
function selectSite(id: string) {
  storeId.value = id
  const store = stores.value.find((s) => s.id === id)
  if (store) {
    if (!phone.value) phone.value = store.phone
    if (!name.value) name.value = store.name
  }
}
function submit() {
  return run(async () => {
    const images = await Promise.all(proofs.value.map((path) => readPhoto(path, postPhotoLimitMb)))
    await api(
      institutionsPath + '/applications',
      'POST',
      {
        name: name.value,
        type: type.value,
        storeId: storeId.value || null,
        phone: phone.value,
        reference: reference.value,
        notes: notes.value,
        proofs: images,
      },
      45000
    )
    editing.value = false
    proofs.value = []
    toast('已提交审核')
    await refresh()
  })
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
  <view class="screen org-screen">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :error="error" :loading="loading" @retry="refresh" />
      <view v-if="!editing" class="org-actions">
        <button class="primary" @tap="start()">申请机构认证</button>
      </view>
      <view v-if="editing" class="card org-form">
        <text class="label">机构类型</text>
        <ChoiceField
          :model-value="type"
          :options="typeOptions"
          @update:model-value="type = $event as InstitutionType"
        />
        <text class="label">经营或服务地点</text>
        <ChoiceField
          :model-value="storeId"
          :options="siteOptions"
          placeholder="选择已绑定的门店"
          @update:model-value="selectSite"
        />
        <text v-if="requiredSite && !siteOptions.length" class="sub">
          请先在「我的门店」使用绑定码添加经营地点。
        </text>
        <text class="label">机构全称</text>
        <input v-model="name" :always-embed="true" maxlength="120" placeholder="与证明材料一致的名称" />
        <view v-if="names.length" class="actions">
          <button v-for="n in names" :key="n" class="text-button" @tap="name = n">{{ n }}</button>
        </view>
        <text class="label">机构对外联系电话</text>
        <input v-model="phone" :always-embed="true" maxlength="40" placeholder="用于机构主页和公开咨询" />
        <text class="label">
          {{ referenceLabel }}{{ type === 'hospital' || type === 'charity' ? '' : '（选填）' }}
        </text>
        <input v-model="reference" :always-embed="true" maxlength="120" placeholder="按证照填写" />
        <PostPhotoPicker
          v-model="proofs"
          v-model:choosing="choosing"
          label="主体及业务资质材料"
          required
          :disabled="busy"
        />
        <text class="sub">
          {{
            type === 'hospital'
              ? '请上传与所选门店地址一致的动物诊疗许可证。'
              : '可上传登记证照、团队合作证明或经办授权。'
          }}材料仅供后台审核。
        </text>
        <text class="label">申请说明（选填）</text>
        <textarea v-model="notes" maxlength="800" placeholder="补充业务范围或证照核验方式" />
        <view class="actions">
          <button class="small" :disabled="busy" @tap="cancelForm">取消</button>
          <button
            class="primary"
            :loading="busy"
            :disabled="
              busy ||
              choosing ||
              name.trim().length < 2 ||
              !phone.trim() ||
              !proofs.length ||
              (requiredSite && !storeId) ||
              ((type === 'hospital' || type === 'charity') && !reference.trim())
            "
            @tap="submit"
          >
            提交审核
          </button>
        </view>
      </view>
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
.org-form .label {
  margin-top: 14px;
}
.org-form .actions,
.org-record .actions {
  margin-top: 14px;
}
</style>
