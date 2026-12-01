<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage } from '@dcloudio/uni-app'
import { applicationStatuses, institutionContent, institutionPermissions, isQualification, qualifications,
  type InstitutionApplication, type QualificationType } from '../../../../shared/institutions.mjs'
import { api, confirm, go, message, toast, user } from '../../lib/client'
import { institutionsPath } from '../../lib/institutions'
import { hasStoreDrafts, qualificationSections } from '../../lib/qualification-home'
import { currentQualification, qualificationColors, qualificationLogo, type QualificationProfile } from '../../lib/qualifications'
import { pageLoad, submitAction } from '../../lib/page'
import InstitutionApplicationForm from '../../components/InstitutionApplicationForm.vue'
import QualificationProfileEditor from '../../components/QualificationProfileEditor.vue'
import QualificationPublications from '../../components/QualificationPublications.vue'
import PublicationMenu from '../../components/PublicationMenu.vue'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import UiIcon from '../../components/UiIcon.vue'

interface ExistingRetail { name: string; phone: string; address: string }
const type = ref<QualificationType>(), requestedId = ref('')
const record = ref<InstitutionApplication>(), recordOwner = ref(''), profile = ref<QualificationProfile>()
const retail = ref<ExistingRetail>(), ready = ref(false), form = ref(false)
const selected = ref(''), editingProfile = ref(false), editingDetails = ref(false), details = ref(''), showIntro = ref(false)
const permissionError = ref(''), feedRevision = ref(0), feed = ref<InstanceType<typeof QualificationPublications>>()
const path = institutionsPath + '/qualifications'
const definition = computed(() => type.value && qualifications[type.value])
const color = computed(() => type.value && qualificationColors[type.value])
const ownerGrant = computed(() => {
  const a = record.value
  return user.value?.id === recordOwner.value && a?.status === 'approved' && a.available && a.id === profile.value?.id ? a : undefined
})
const retailStoreId = computed(() => ownerGrant.value?.type === 'petStore' ? ownerGrant.value.storeId : null)
const sections = computed(() => profile.value ? qualificationSections[profile.value.type].filter(s =>
  !s.retail || s.retail === 'product' || !!profile.value?.storeId) : [])
const navigation = computed(() => {
  const tabs = sections.value.map(({id, label, icon}) => ({id: String(id), label, icon}))
  if (ownerGrant.value) tabs.push({id: 'settings', label: '设置', icon: 'account-settings'})
  return tabs
})
const activeTab = computed(() => navigation.value.some(t => t.id === selected.value) ? selected.value : navigation.value[0]?.id)
const section = computed(() => sections.value.find(s => s.id === activeTab.value))
const canApply = computed(() => !requestedId.value && record.value?.status !== 'pending' && record.value?.status !== 'approved')
const status = computed(() => profile.value ? '已认证' : !record.value ? '未申请' :
  record.value.status === 'approved' && !record.value.available ? '已暂停' : applicationStatuses[record.value.status])
const allowed = computed(() => type.value ? [
  ...(type.value === 'serviceAgency' ? ['周边服务'] : []),
  ...institutionPermissions[type.value].map(t => institutionContent[t].label),
  ...(type.value === 'petStore' ? ['门店动态','招聘','宠物创作'] : []),
] : [])
function setType(value: QualificationType) {
  type.value = value
  uni.setNavigationBarTitle({title: qualifications[value].label})
}
onLoad(o => {
  if (o?.id) requestedId.value = o.id
  else if (isQualification(o?.type || '')) setType(o!.type as QualificationType)
})
onShareAppMessage(() => profile.value
  ? {title: profile.value.name, path: '/pages/qualification/index?id=' + encodeURIComponent(profile.value.id)}
  : {title: '拼宠宠', path: '/pages/home/index'})
onReachBottom(() => feed.value?.loadMore())

const {busy, error: actionError, run} = submitAction()
let revision = 0
function clear() {
  revision++
  ready.value = form.value = editingDetails.value = editingProfile.value = showIntro.value = false
  record.value = profile.value = retail.value = undefined
  selected.value = recordOwner.value = details.value = permissionError.value = actionError.value = ''
}
const {loading, error, refresh} = pageLoad(async () => {
  const version = ++revision, owner = user.value?.id
  if (!requestedId.value && !owner) return
  if (!requestedId.value && !type.value) throw new Error('请选择有效的机构类型')
  let grant: InstitutionApplication | undefined
  let id = requestedId.value
  permissionError.value = ''
  if (owner) {
    try {
      const mine = await api<{items: InstitutionApplication[]}>(institutionsPath + '/workspace')
      if (version !== revision) return
      const linked = id ? mine.items.find(a => a.id === id) : undefined
      // A former owner-facing link can still show the application after withdrawal.
      if (linked && (linked.status !== 'approved' || !linked.available)) {
        setType(linked.type)
        id = requestedId.value = ''
      }
      grant = id ? linked : currentQualification(mine.items, type.value!)
    } catch (cause) {
      if (version !== revision) return
      if (!id) throw cause
      permissionError.value = message(cause)
    }
  }
  if (version !== revision) return
  record.value = grant
  recordOwner.value = owner || ''
  if (grant?.status === 'approved' && grant.available) id = grant.id
  if (id) {
    const result = await api<{profile: QualificationProfile}>(path + '/' + encodeURIComponent(id))
    if (version !== revision) return
    setType(result.profile.type)
    profile.value = result.profile
    form.value = false
    feedRevision.value++
  } else {
    profile.value = undefined
    selected.value = ''
    editingProfile.value = editingDetails.value = false
    if (grant?.status === 'approved' || grant?.status === 'pending') form.value = false
    else {
      if (type.value === 'petStore') {
        const result = await api<{store: ExistingRetail | null}>(path + '/retail/mine')
        if (version !== revision) return
        retail.value = result.store ?? undefined
      }
      if (!grant && !ready.value) form.value = true
    }
  }
  ready.value = true
}, clear)
function selectTab(id: string) {
  if (id === activeTab.value || !navigation.value.some(t => t.id === id)) return
  selected.value = id
  showIntro.value = false
  uni.pageScrollTo({scrollTop: 0, duration: 0})
}
async function submitted() { form.value = false; toast('已提交资质审核'); await refresh() }
async function profileSaved() { editingProfile.value = false; await refresh(); toast('机构资料已保存') }
function viewLocation() {
  const p = profile.value
  if (p?.location) uni.openLocation({...p.location, name: p.name, address: p.address || '', fail: () => toast('暂时无法打开地图')})
}
function call(phone: string) { uni.makePhoneCall({phoneNumber: phone}) }
function withdraw() {
  const a = record.value, owner = user.value?.id
  if (!a || !owner || owner !== recordOwner.value) return
  const approved = a.status === 'approved'
  return run(async () => {
    if (!await confirm(approved ? '撤回认证' : '撤回申请', approved ? '撤回后将关闭此资质的发布权限，并停止展示对应认证内容。' : '确定撤回本次资质申请？')) return
    if (owner !== user.value?.id || a.id !== record.value?.id) return
    await api(institutionsPath + '/applications/' + encodeURIComponent(a.id) + '/withdraw', 'POST', {})
    if (owner === user.value?.id) await refresh()
  })
}
function editDetails() {
  details.value = profile.value?.publicDetails || ''
  editingDetails.value = true
}
function saveDetails() {
  const grant = ownerGrant.value, owner = user.value?.id
  if (!grant) return
  return run(async () => {
    await api(path + '/' + encodeURIComponent(grant.id) + '/details', 'PUT', {publicDetails: details.value.trim()})
    if (owner !== user.value?.id) return
    editingDetails.value = false; await refresh(); toast('业务资料已保存')
  })
}
</script>
<template>
  <view v-if="!requestedId && !user" class="screen"><LoginCard /></view>
  <InstitutionApplicationForm v-else-if="ready && form && type && canApply" :key="type" :selected-type="type" :initial="record" :store="retail"
    @cancel="form=false" @submitted="submitted" />
  <view v-else class="screen hub" :class="{ 'has-nav': !!profile }">
    <LoadState :loading="!ready && loading" :error="error" @retry="refresh" />
    <template v-if="ready && definition && color && !error">
      <view class="identity" :style="{backgroundColor: color.tint}">
        <view class="identity-mark"><image v-if="profile?.logoVersion" class="identity-logo" mode="aspectFill" :src="qualificationLogo(profile.id,profile.logoVersion)" />
          <UiIcon v-else :name="definition.icon" :size="27" /></view>
        <view class="identity-copy"><text class="identity-name">{{ profile?.name || record?.name || definition.label }}</text>
          <text class="status" :style="{color:color.ink}">{{ definition.label }} · {{ status }}</text></view>
      </view>
      <template v-if="profile">
        <view v-if="profile.phone || profile.address || profile.location" class="contact card">
          <button v-if="profile.location" class="address map-link" @tap="viewLocation">
            <UiIcon name="location" :size="15" /><text>{{ profile.address || '查看地图' }}</text><UiIcon name="right" :size="10" />
          </button>
          <view v-else-if="profile.address" class="address"><UiIcon name="location" :size="15" /><text>{{ profile.address }}</text></view>
          <button v-if="profile.phone" class="phone" @tap="call(profile.phone)"><UiIcon name="account-help" :size="14" />{{ profile.phone }}</button>
        </view>
        <button v-if="permissionError" class="text-button" @tap="refresh">管理权限加载失败，点击重试</button>
        <view v-if="section">
          <view v-if="profile.publicDetails" class="intro card">
            <button class="intro-toggle" :aria-expanded="showIntro" @tap="showIntro=!showIntro">
              <text>{{ definition.section }}</text><UiIcon :name="showIntro ? 'down' : 'right'" :size="11" />
            </button>
            <text v-if="showIntro" class="copy">{{ profile.publicDetails }}</text>
          </view>
          <view class="module-heading">
            <text class="section-title">{{ section.label }}</text>
            <view v-if="ownerGrant" class="module-actions">
              <button v-if="section.id === 'job' && retailStoreId" id="qualification-manage-jobs" class="text-button"
                @tap="go('store-jobs', {storeId: retailStoreId})">岗位管理</button>
              <PublicationMenu :grant="ownerGrant" :section="section" />
            </view>
          </view>
          <QualificationPublications ref="feed" :id="profile.id" :store-id="profile.storeId" :section="section" :revision="feedRevision" />
        </view>
        <view v-if="ownerGrant && (activeTab === 'settings' || editingProfile || editingDetails)" v-show="activeTab === 'settings'" class="settings">
          <QualificationProfileEditor v-if="editingProfile" :key="profile.id" :profile="profile"
            @cancel="editingProfile=false" @saved="profileSaved" />
          <template v-else>
            <view class="settings-list">
              <button id="edit-qualification-profile" class="settings-row" @tap="editingProfile=true">
                <UiIcon name="account-settings" :size="18" /><view class="row-copy"><text>机构资料</text><text class="row-hint">名称、Logo、地图位置</text></view><UiIcon name="right" :size="12" />
              </button>
              <button id="edit-qualification-details" class="settings-row" @tap="editDetails">
                <UiIcon name="account-learning" :size="18" /><view class="row-copy"><text>业务资料</text><text class="row-hint">{{ definition.section }}</text></view><UiIcon name="right" :size="12" />
              </button>
              <view v-if="editingDetails" class="details-editor">
                <textarea id="qualification-details" v-model="details" :maxlength="800" :placeholder="definition.section" />
                <view class="edit-actions"><button class="small" :disabled="busy" @tap="editingDetails=false">取消</button><button class="primary" :disabled="busy" @tap="saveDetails">保存</button></view>
              </view>
              <button v-if="hasStoreDrafts && retailStoreId" id="qualification-open-drafts" class="settings-row"
                @tap="go('store-drafts', {storeId: retailStoreId})">
                <UiIcon name="account-published" :size="18" /><text class="row-copy">草稿箱</text><UiIcon name="right" :size="12" />
              </button>
            </view>
            <button class="withdraw" :disabled="busy" @tap="withdraw">撤回此项认证</button>
          </template>
        </view>
        <view class="home-nav" role="tablist" aria-label="机构主页栏目">
          <button v-for="item in navigation" :id="'qualification-tab-'+item.id" :key="item.id" role="tab" class="home-tab"
            :class="{active:activeTab === item.id}" :aria-selected="activeTab === item.id" @tap="selectTab(item.id)">
            <view class="nav-icon" :style="activeTab === item.id ? {backgroundColor:color.tint} : {}"><UiIcon :name="item.icon" :size="19" /></view>
            <text>{{ item.label }}</text>
          </button>
        </view>
      </template>
      <template v-else>
        <view class="card"><text class="section-title">认证后可发布</text><text class="copy">{{ allowed.join('、') }}</text></view>
        <view class="card decision">
          <text v-if="record?.status === 'pending'" class="copy">申请已提交，审核结果会显示在这里。</text>
          <text v-if="record?.reason" class="copy">{{ record.reason }}</text>
          <text v-if="record?.status === 'approved'" class="copy">经营地点状态已变更，此项业务已暂停。</text>
          <button v-if="canApply" id="apply-qualification" class="primary" @tap="form=true">{{ record ? '重新申请' : '申请认证' }}</button>
          <button v-else class="text-button" :disabled="busy" @tap="withdraw">{{ record?.status === 'pending' ? '撤回申请' : '撤回认证' }}</button>
        </view>
      </template>
      <text v-if="actionError" class="error">{{ actionError }}</text>
    </template>
  </view>
</template>
<style scoped>
.hub.has-nav { padding-bottom:calc(82px + env(safe-area-inset-bottom,0px)); }
.identity { display:flex; align-items:center; gap:13px; min-height:87px; padding:15px; margin-bottom:8px; border-radius:17px; }
.identity-mark,.nav-icon { display:flex; align-items:center; justify-content:center; }
.identity-mark { flex:none; width:52px; height:52px; background:rgba(255,255,255,.85); border-radius:15px; }
.identity-logo { width:100%; height:100%; border-radius:15px; }
.identity-copy,.row-copy { flex:1; min-width:0; }
.identity-name { display:block; font-weight:750; font-size:20px; line-height:1.4; overflow-wrap:anywhere; }
.status { display:block; font-size:12px; margin-top:3px; }
.contact,.address,.phone,.module-heading,.intro-toggle,.settings-row,.edit-actions { display:flex; align-items:center; gap:7px; }
.contact { flex-wrap:wrap; justify-content:space-between; gap:2px 12px; padding:2px 12px; }
.address { min-width:0; flex:1 1 140px; color:var(--muted); font-size:13px; }
.address text { min-width:0; overflow-wrap:anywhere; }
.map-link,.phone,.intro-toggle,.settings-row,.withdraw,.home-tab { border:0; background:transparent; }
.map-link,.phone { min-height:40px; padding:3px 0; text-align:left; }
.phone { flex:none; color:var(--accent-ink); font-size:13px; }
.intro { padding:0 13px; }
.intro-toggle { width:100%; min-height:43px; padding:0; text-align:left; justify-content:space-between; font-size:13px; }
.intro .copy { margin:0; padding-bottom:13px; }
.copy,.row-hint { display:block; color:var(--muted); }
.copy { margin-top:6px; font-size:14px; line-height:1.65; white-space:pre-wrap; overflow-wrap:anywhere; }
.module-heading { justify-content:space-between; min-height:44px; margin:9px 2px 8px; }
.module-actions { display:flex; flex-wrap:wrap; justify-content:flex-end; align-items:center; gap:8px; }
.section-title { font-size:17px; font-weight:700; line-height:1.4; }
.settings { margin-top:12px; }
.settings-list { padding:0 14px; border:1px solid var(--border); border-radius:16px; background:var(--paper); }
.settings-row { gap:11px; width:100%; min-height:55px; padding:11px 0; border-radius:0; text-align:left; font-size:14px; font-weight:650; }
.settings-row + .settings-row { border-top:1px solid var(--border); }
.row-hint { margin-top:2px; font-size:12px; font-weight:400; }
.details-editor { padding:0 0 14px; }
.details-editor textarea { width:100%; height:110px; }
.edit-actions { justify-content:flex-end; margin-top:8px; }
.withdraw { min-height:42px; margin:10px auto; padding:6px 15px; color:var(--muted); font-size:12px; }
.decision .primary { width:100%; }
.home-nav { position:fixed; z-index:65; left:0; right:0; bottom:0; display:flex; max-width:500px; margin:auto; padding:4px 5px calc(4px + env(safe-area-inset-bottom,0px)); border-top:1px solid var(--border); background:#fff; }
.home-tab { display:flex; flex:1; flex-direction:column; align-items:center; justify-content:center; gap:2px; min-width:0; min-height:50px; padding:0; border-radius:0; color:var(--muted); font-size:11px; line-height:16px; }
.nav-icon { min-width:40px; height:26px; border-radius:20px; }
.home-tab.active { color:var(--ink); font-weight:700; }
</style>
