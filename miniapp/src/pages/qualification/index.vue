<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage } from '@dcloudio/uni-app'
import { applicationStatuses, institutionContent, institutionPermissions, isQualification, qualifications,
  type InstitutionApplication, type QualificationType } from '../../../../shared/institutions.mjs'
import type { Listing } from '../../../../src/h5/business'
import { api, confirm, go, message, toast, user } from '../../lib/client'
import { institutionsPath, type PublisherSubject } from '../../lib/institutions'
import { currentQualification, qualificationBoards, openQualificationBoard, qualificationColors, qualificationLogo, type QualificationProfile } from '../../lib/qualifications'
import { pageLoad, submitAction } from '../../lib/page'
import UiIcon from '../../components/UiIcon.vue'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import PublicationMenu from '../../components/PublicationMenu.vue'
import RetailPublications from '../../components/RetailPublications.vue'
import DirectoryListing from '../../components/DirectoryListing.vue'
import InstitutionApplicationForm from '../../components/InstitutionApplicationForm.vue'
import QualificationProfileEditor from '../../components/QualificationProfileEditor.vue'

interface ExistingRetail { name: string; phone: string; address: string }
const type = ref<QualificationType>(), publicId = ref('')
const record = ref<InstitutionApplication>(), profile = ref<QualificationProfile>(), retail = ref<ExistingRetail>()
const editingProfile = ref(false)
const ready = ref(false), form = ref(false), editing = ref(false), details = ref('')
const tab = ref<'manage'|'content'>('manage')
const items = ref<Listing[]>([]), more = ref(false), next = ref(2), paging = ref(false), listingError = ref('')
const path = institutionsPath + '/qualifications'
const definition = computed(() => type.value && qualifications[type.value])
const color = computed(() => type.value && qualificationColors[type.value])
const boards = computed(() => type.value ? qualificationBoards(type.value) : [])
const allowed = computed(() => type.value ? [
  ...(type.value === 'serviceAgency' ? ['周边服务'] : []),
  ...institutionPermissions[type.value].map(t => institutionContent[t].label),
  ...(type.value === 'petStore' ? ['门店动态','招聘','宠物创作'] : []),
] : [])
const active = computed(() => Boolean(publicId.value || (record.value?.status === 'approved' && record.value.available)))
const canApply = computed(() => !publicId.value && record.value?.status !== 'pending' && record.value?.status !== 'approved')
const status = computed(() => publicId.value ? '已认证' : !record.value ? '未申请' :
  record.value.status === 'approved' && !active.value ? '已暂停' : applicationStatuses[record.value.status])
const subject = computed<PublisherSubject | undefined>(() => {
  const a = record.value
  if (!a || !active.value) return
  const name = profile.value?.name || a.subjectName || a.name
  return a.type === 'petStore' && a.storeId ? {id:a.storeId,kind:'store',name} : {id:a.institutionId,kind:'org',name}
})
function setType(value: QualificationType) {
  type.value = value
  uni.setNavigationBarTitle({title:qualifications[value].label})
}
onLoad(o => {
  if (o?.id) { publicId.value = o.id; tab.value = 'content' }
  else if (isQualification(o?.type || '')) setType(o!.type as QualificationType)
})
onShareAppMessage(() => {
  const id = publicId.value || (active.value && record.value?.id)
  return id ? {title:profile.value?.name || definition.value?.label,path:'/pages/qualification/index?id='+encodeURIComponent(id)}
    : {title:'拼宠宠',path:'/pages/home/index'}
})
let revision = 0
function clear() {
  revision++; ready.value = form.value = editing.value = editingProfile.value = false
  record.value = profile.value = retail.value = undefined
  items.value = []; more.value = false; details.value = listingError.value = ''
}
function listings(id:string,page:number) {
  return api<{listings:Listing[];hasMore:boolean}>('/h5/catalog?qualificationId='+encodeURIComponent(id)+'&page='+page)
}
const { loading, error, refresh } = pageLoad(async () => {
  const version = ++revision, owner = user.value?.id
  if (!publicId.value && !owner) return
  if (!publicId.value && !type.value) throw new Error('请选择有效的机构类型')
  let id = publicId.value
  if (!id && type.value) {
    const mine = await api<{items:InstitutionApplication[]}>(institutionsPath+'/workspace')
    if (version !== revision || owner !== user.value?.id) return
    const grant = currentQualification(mine.items,type.value)
    record.value = grant
    if (grant?.status === 'approved' && grant.available) id = grant.id
    if (grant?.status === 'approved' || grant?.status === 'pending') form.value = false
    else if (type.value === 'petStore') {
      const result = await api<{store:ExistingRetail|null}>(path+'/retail/mine')
      if (version !== revision || owner !== user.value?.id) return
      retail.value = result.store ?? undefined
    }
    if (!grant && !ready.value) form.value = true
  }
  if (id) {
    const p = await api<{profile:QualificationProfile}>(path+'/'+encodeURIComponent(id))
    const list = p.profile.type === 'petStore' && p.profile.storeId ? {listings:[],hasMore:false} : await listings(id,1)
    if (version !== revision) return
    setType(p.profile.type)
    profile.value = p.profile
    items.value = list.listings; more.value = list.hasMore; next.value = 2
  } else { profile.value = undefined; items.value = []; more.value = false }
  listingError.value = ''; paging.value = false; ready.value = true
},clear)
async function loadMore() {
  if (!more.value || paging.value || loading.value || !profile.value || tab.value !== 'content') return
  const version = revision
  paging.value = true; listingError.value = ''
  try {
    const page = await listings(profile.value.id,next.value)
    if (version !== revision) return
    const seen = new Set(items.value.map(item => item.id))
    items.value.push(...page.listings.filter(item => !seen.has(item.id))); more.value = page.hasMore; next.value++
  } catch (cause) { if (version === revision) listingError.value = message(cause) }
  finally { if (version === revision) paging.value = false }
}
onReachBottom(loadMore)
const {busy,error:actionError,run} = submitAction()
async function submitted() { form.value = false; toast('已提交资质审核'); await refresh() }
async function profileSaved() { editingProfile.value = false; await refresh(); toast('机构资料已保存') }
function viewLocation() {
  const p = profile.value
  if (p?.location) uni.openLocation({...p.location,name:p.name,address:p.address || '',fail:() => toast('暂时无法打开地图')})
}
function withdraw() {
  const a = record.value
  if (!a || !definition.value) return
  const approved = a.status === 'approved'
  return run(async () => {
    if (!await confirm(approved ? '撤回认证' : '撤回申请',approved ? '撤回后将关闭此资质的发布权限，并停止展示对应认证内容。' : '确定撤回本次资质申请？')) return
    await api(institutionsPath+'/applications/'+a.id+'/withdraw','POST',{})
    editing.value = false; await refresh()
  })
}
function saveDetails() {
  const id = record.value?.id
  if (!id) return
  return run(async () => {
    await api(path+'/'+id+'/details','PUT',{publicDetails:details.value.trim()})
    editing.value = false; await refresh(); toast('主页资料已保存')
  })
}
function call(phone:string) { uni.makePhoneCall({phoneNumber:phone}) }
</script>
<template>
  <view v-if="!publicId && !user" class="screen"><LoginCard /></view>
  <InstitutionApplicationForm v-else-if="ready && form && type && canApply" :key="type" :selected-type="type" :initial="record" :store="retail"
    @cancel="form=false" @submitted="submitted" />
  <QualificationProfileEditor v-else-if="editingProfile && !publicId && active && profile" :key="profile.id" :profile="profile"
    @cancel="editingProfile=false" @saved="profileSaved" />
  <view v-else class="screen hub">
    <LoadState :loading="!ready && loading" :error="error" @retry="refresh" />
    <template v-if="ready && definition && color && !error">
      <view class="identity" :style="{backgroundColor:color.tint}">
        <view class="identity-mark"><image v-if="profile?.logoVersion" class="identity-logo" mode="aspectFill" :src="qualificationLogo(profile.id,profile.logoVersion)" />
          <UiIcon v-else :name="definition.icon" :size="26" /></view>
        <view class="identity-copy"><text class="identity-name">{{ profile?.name || record?.name || definition.label }}</text>
          <text class="status" :style="{color:color.ink}">{{ definition.label }} · {{ status }}</text></view>
        <button v-if="active && profile && !publicId" id="edit-qualification-profile" class="edit-profile" @tap="editingProfile=true">编辑机构资料</button>
      </view>
      <view v-if="active && profile" class="contact card">
        <button v-if="profile.location" class="address map-link" @tap="viewLocation"><UiIcon name="location" :size="15" /><text>{{ profile.address || '查看地图' }}</text><UiIcon name="right" :size="11" /></button>
        <view v-else-if="profile.address" class="address"><UiIcon name="location" :size="15" /><text>{{ profile.address }}</text></view>
        <button class="text-button" @tap="call(profile.phone)"><UiIcon name="account-help" :size="15" /> {{ profile.phone }}</button>
      </view>
      <view class="card">
        <text class="section-title">对应板块</text>
        <view class="board-list"><button v-for="board in boards" :key="board.id" class="board" @tap="openQualificationBoard(board.id)">
          <UiIcon :name="'entry-'+board.id" :size="16" />{{ board.label }}<UiIcon name="right" :size="10" />
        </button></view>
      </view>
      <template v-if="!active">
        <view class="card"><text class="section-title">认证后可发布</text><text class="copy">{{ allowed.join('、') }}</text></view>
        <view class="card decision">
          <text v-if="record?.status === 'pending'" class="copy">申请已提交，审核结果会显示在这里。</text>
          <text v-if="record?.reason" class="copy">{{ record.reason }}</text>
          <text v-if="record?.status === 'approved'" class="copy">经营地点状态已变更，此项业务已暂停。</text>
          <button v-if="canApply" id="apply-qualification" class="primary" @tap="form=true">{{ record ? '重新申请' : '申请认证' }}</button>
          <button v-else class="text-button" :disabled="busy" @tap="withdraw">{{ record?.status === 'pending' ? '撤回申请' : '撤回认证' }}</button>
        </view>
      </template>
      <template v-else-if="profile">
        <view v-if="!publicId" class="tabs">
          <button :class="{selected:tab==='manage'}" @tap="tab='manage'">业务管理</button>
          <button :class="{selected:tab==='content'}" @tap="tab='content'">已发布</button>
          <button class="preview" @tap="go('qualification',{id:profile.id})">公开主页 ›</button>
        </view>
        <template v-if="tab==='manage' && subject && record">
          <PublicationMenu :subject="subject" :grants="[record]" />
          <button v-if="type==='petStore' && record.storeId" class="card manage-link" @tap="go('storefront',{id:record.storeId,tab:'manage'})">门店经营管理 <UiIcon name="right" :size="13" /></button>
        </template>
        <view v-if="publicId ? profile.publicDetails : tab==='manage'" class="card">
          <view class="detail-head"><text class="section-title">{{ definition.section }}</text>
            <button v-if="!publicId && !editing" class="text-button" @tap="details=profile.publicDetails || ''; editing=true">编辑</button></view>
          <template v-if="editing && !publicId">
            <textarea v-model="details" class="details-input" :maxlength="800" :placeholder="definition.section" />
            <view class="edit-actions"><button class="small" @tap="editing=false">取消</button><button class="primary" :disabled="busy" @tap="saveDetails">保存</button></view>
          </template>
          <text v-else class="copy">{{ profile.publicDetails || '可补充到访、咨询或参与这项业务所需的信息。' }}</text>
        </view>
        <template v-if="tab==='content'">
          <text v-if="publicId" class="section-title feed-heading">已发布内容</text>
          <RetailPublications v-if="type==='petStore' && profile.storeId" :store-id="profile.storeId" />
          <view v-else-if="items.length" class="browse-grid"><DirectoryListing v-for="item in items" :key="item.id" :listing="item" /></view>
          <view v-else class="card empty-card">暂无已发布的业务内容</view>
          <button v-if="more" class="text-button" :disabled="paging" @tap="loadMore">{{ listingError ? '加载失败，点击重试' : paging ? '正在加载…' : '查看更多' }}</button>
        </template>
        <button v-if="!publicId && tab==='manage'" class="withdraw" :disabled="busy" @tap="withdraw">撤回此项认证</button>
      </template>
      <text v-if="actionError" class="error">{{ actionError }}</text>
    </template>
  </view>
</template>
<style scoped>
.hub { padding-bottom: calc(24px + env(safe-area-inset-bottom,0px)); }
.identity { display:flex; align-items:center; gap:13px; min-height:92px; padding:17px; margin-bottom:9px; border-radius:17px; }
.identity-mark { flex:none; display:flex; justify-content:center; align-items:center; width:50px; height:50px; background:rgba(255,255,255,.8); border-radius:15px; }
.identity-copy { min-width:0; flex:1; }
.identity-logo { width:100%; height:100%; border-radius:15px; }
.edit-profile { flex:none; min-height:34px; padding:5px 9px; border:0; border-radius:10px; background:rgba(255,255,255,.85); color:var(--ink); font-size:12px; }
.map-link { min-height:38px; padding:0; border:0; background:transparent; text-align:left; }
.identity-name { display:block; font-weight:750; font-size:20px; line-height:1.4; overflow-wrap:anywhere; }
.status { display:block; font-size:12px; margin-top:4px; }
.contact,.address,.board,.detail-head,.edit-actions,.manage-link { display:flex; align-items:center; gap:7px; }
.contact { flex-wrap:wrap; justify-content:space-between; }
.address { color:var(--muted); font-size:13px; flex:1 1 140px; }
.section-title { font-size:15px; font-weight:700; line-height:1.4; }
.board-list { display:flex; flex-wrap:wrap; gap:7px; margin-top:10px; }
.board { border:0; border-radius:9px; padding:7px 9px; min-height:36px; background:#f6f5f0; font-size:13px; }
.copy { display:block; color:var(--muted); line-height:1.65; font-size:14px; margin-top:6px; white-space:pre-wrap; overflow-wrap:anywhere; }
.detail-head,.manage-link { justify-content:space-between; }
.tabs { display:flex; align-items:center; gap:12px; margin:12px 2px; }
.tabs button,.withdraw { min-height:38px; border:0; background:transparent; color:var(--muted); padding:4px 0; }
.tabs .selected { font-weight:750; color:var(--ink); border-bottom:3px solid var(--yellow); border-radius:0; }
.tabs .preview { margin-left:auto; font-size:12px; color:var(--gold-ink); }
.manage-link { width:100%; margin-top:10px; color:var(--ink); }
.details-input { width:100%; margin:10px 0; }
.edit-actions { justify-content:flex-end; }
.feed-heading { display:block; margin:15px 1px 10px; }
.decision .primary { width:100%; }
.withdraw { font-size:12px; margin-top:8px; }
</style>
