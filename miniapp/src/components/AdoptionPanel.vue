<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { adoptionStatuses, type AdoptionDetail, type AdoptionStatus } from '../../../shared/institutions.mjs'
import { postPetTypeLabels, servicePhone } from '../../../shared/h5-discovery.mjs'
import { api, confirm, message, toast, user } from '../lib/client'
import { institutionsPath } from '../lib/institutions'
import { submitAction } from '../lib/page'
import LoginCard from './LoginCard.vue'
import LoadState from './LoadState.vue'

const props = defineProps<{ id: string; updated?: number }>()
const detail = ref<AdoptionDetail>()
const loading = ref(false), error = ref(''), phone = ref(''), note = ref(''), form = ref(false)
const page = ref(1)
const endpoint = computed(() => institutionsPath + '/items/' + encodeURIComponent(props.id) + '/adoption')
const { run, busy, error: actionError } = submitAction()
let sequence = 0
async function load(nextPage = 1) {
  const current = ++sequence
  const owner = user.value?.id
  error.value = ''
  loading.value = true
  try {
    const data = await api<AdoptionDetail>(endpoint.value + '?page=' + nextPage)
    if (current !== sequence || user.value?.id !== owner) return
    detail.value = data
    page.value = nextPage
  } catch (cause) {
    if (current === sequence) error.value = message(cause)
  } finally {
    if (current === sequence) loading.value = false
  }
}
watch([() => props.id, () => user.value?.id], () => {
  detail.value = undefined
  phone.value = note.value = actionError.value = ''
  form.value = false
  void load()
}, { immediate: true })
watch(() => props.updated, () => { void load(page.value) })

function call(phone: string) {
  uni.makePhoneCall({phoneNumber: servicePhone(phone)})
}
function apply() {
  return run(async () => {
    if (!servicePhone(phone.value) || !note.value.trim()) throw new Error('请填写有效联系电话和领养意向')
    try {
      await api(endpoint.value + '/apply', 'POST', { phone: phone.value, note: note.value })
    } catch (cause) {
      await load()
      throw cause
    }
    form.value = false
    phone.value = note.value = ''
    await load()
    toast('领养申请已提交')
  })
}
function change(status: AdoptionStatus, applicantId?: string) {
  const current = detail.value
  if (!current?.isOwner) return
  return run(async () => {
    const text = status === 'open' ? '重新接受新的领养申请？' : status === 'adopted' ? '确认宠物已经完成交接？' : '进入对接后会暂停接收新申请。'
    if (!await confirm(adoptionStatuses[status],text)) return
    try {
      await api(endpoint.value+'/status','PUT',{status,revision:current.revision,...(applicantId ? {applicantId} : {})})
    } finally {
      await load(page.value)
    }
  })
}
</script>
<template>
  <view class="card adoption">
    <LoadState :loading="loading && !detail" :error="error" @retry="load(page)" />
    <template v-if="detail && !error">
      <view class="spread"><text class="heading">领养信息</text><text id="adoption-status" class="state">{{ adoptionStatuses[detail.status] }}</text></view>
      <text v-if="detail.petName || detail.petType || detail.city" class="sub">{{ [detail.petName,detail.petType ? postPetTypeLabels[detail.petType] : '',detail.city].filter(Boolean).join(' · ') }}</text>
      <view v-if="detail.requirements"><text class="label">领养条件</text><text class="body">{{ detail.requirements }}</text></view>
      <template v-if="detail.isOwner">
        <text class="label">收到的申请</text>
        <text v-if="!detail.requests?.length" class="sub">暂无领养申请</text>
        <view v-for="applicant in detail.requests" :key="applicant.userId" class="applicant">
          <view class="spread"><text>{{ applicant.name }}</text><text v-if="detail.selectedUserId === applicant.userId" class="sub">本次对接人</text></view>
          <text class="body">{{ applicant.note }}</text>
          <view class="actions">
            <button class="text-button" @tap="call(applicant.phone)">{{ applicant.phone }}</button>
            <button v-if="detail.status === 'open'" class="small" :disabled="busy" @tap="change('matching',applicant.userId)">与此人对接</button>
          </view>
        </view>
        <view v-if="page > 1 || detail.hasMore" class="actions">
          <button class="small" :disabled="loading || page === 1" @tap="load(page-1)">上一页</button>
          <button class="small" :disabled="loading || !detail.hasMore" @tap="load(page+1)">下一页</button>
        </view>
        <view class="actions">
          <button v-if="detail.status === 'open'" id="adoption-offline" class="small" :disabled="busy" @tap="change('matching')">标记线下对接</button>
          <button v-if="detail.status === 'matching'" id="adoption-complete" class="small primary" :disabled="busy" @tap="change('adopted')">确认已领养</button>
          <button v-if="detail.status !== 'open'" class="small" :disabled="busy" @tap="change('open')">重新开放领养</button>
        </view>
      </template>
      <text v-else-if="detail.applied" class="sub">{{ detail.chosen ? (detail.status === 'adopted' ? '你已完成本次领养' : '救助团队已选择与你对接') : (detail.status === 'adopted' ? '本次领养已结束' : '你已提交申请') }}</text>
      <template v-else-if="detail.status === 'open'">
        <LoginCard v-if="!user" />
        <button v-else-if="!form" id="adoption-apply" class="primary" @tap="form = true">申请领养</button>
        <template v-else>
          <text class="label">联系电话（仅发布机构可见）</text>
          <input v-model="phone" :always-embed="true" maxlength="40" placeholder="方便机构与你联系的电话" />
          <text class="label">领养意向</text><textarea v-model="note" maxlength="500" placeholder="介绍饲养环境及照顾安排" />
          <view class="actions"><button class="small" :disabled="busy" @tap="form = false">取消</button>
            <button id="adoption-submit" class="primary" :disabled="busy || !phone.trim() || !note.trim()" @tap="apply">提交申请</button></view>
        </template>
      </template>
      <text v-if="actionError" class="error">{{ actionError }}</text>
    </template>
  </view>
</template>
<style scoped>
.adoption { display:grid; gap:10px; }
.adoption .heading,.adoption .label { margin:0; }
.state { padding:3px 10px; border-radius:12px; background:#e6f2df; color:#355a31; font-size:12px; font-weight:700; }
.applicant { padding:10px 0; border-top:1px solid var(--border); }
.adoption .body { display:block; white-space:pre-wrap; overflow-wrap:anywhere; }
.adoption textarea { width:100%; height:80px; }
</style>
