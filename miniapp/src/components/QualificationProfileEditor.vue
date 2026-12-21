<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { isClinical, qualifications } from '../../../shared/institutions.mjs'
import { api, user } from '../lib/client'
import { institutionsPath } from '../lib/institutions'
import { submitAction } from '../lib/page'
import { choosePhotoPath, readPhoto } from '../lib/photo'
import { qualificationLogo, type QualificationPlace, type QualificationProfile } from '../lib/qualifications'
import QualificationPlaceField from './QualificationPlaceField.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{profile: QualificationProfile}>()
const emit = defineEmits<{cancel: []; saved: []}>()
const original = props.profile
const owner = user.value?.id
const name = ref(original.name), photo = ref(''), locating = ref(false)
const place = ref<QualificationPlace>({address:original.address ?? '',location:original.location,cityCode:original.cityCode ?? ''})
const commercial = original.type === 'petStore' || original.type === 'serviceAgency' || original.type === 'petLogistics'
const moved = computed(() => place.value.address.trim() !== (original.address || '') ||
  place.value.location?.latitude !== original.location?.latitude || place.value.location?.longitude !== original.location?.longitude)
const logoSrc = computed(() => photo.value || qualificationLogo(original.id,original.logoVersion))
const changed = computed(() => name.value.trim() !== original.name || moved.value || !!photo.value)
const {busy, error, run} = submitAction()
let active = true
onBeforeUnmount(() => { active = false })
function pickPhoto() {
  return run(async () => {
    const path = await choosePhotoPath()
    if (active && path) photo.value = path
  })
}
function save() {
  return run(async () => {
    const title = name.value.trim(), address = place.value.address.trim()
    if (title.length < 2) throw new Error('机构名称至少 2 个字')
    if (moved.value && (!address || !place.value.location)) throw new Error('请从地图选择位置并填写详细地址')
    if (moved.value && commercial && !place.value.cityCode) throw new Error('请选择经营地点所在城市')
    const changes = {
      ...(title !== original.name && {name:title}),
      ...(moved.value && {place:{address,location:place.value.location,...(place.value.cityCode && {cityCode:place.value.cityCode})}}),
      ...(photo.value && {logoImage:await readPhoto(photo.value)}),
    }
    if (!active || !owner || owner !== user.value?.id) return
    await api(institutionsPath+'/qualifications/'+original.id+'/profile','PUT',changes,45000)
    if (active && owner === user.value?.id) emit('saved')
  })
}
</script>
<template>
  <view class="profile-editor">
    <view class="editor-header">
      <text class="editor-title">编辑机构资料</text><text class="editor-caption">{{ qualifications[original.type].label }}</text>
    </view>
    <button id="choose-qualification-logo" class="logo-row" :disabled="busy || locating" @tap="pickPhoto">
      <view class="logo-box"><image v-if="logoSrc" :src="logoSrc" mode="aspectFill" class="logo-image" />
        <UiIcon v-else :name="qualifications[original.type].icon" :size="26" /></view>
      <text class="logo-label">{{ logoSrc ? '更换机构 Logo' : '上传机构 Logo' }}</text><UiIcon name="right" :size="13" />
    </button>
    <view class="editor-field">
      <text class="field-title">机构名称</text>
      <input id="qualification-name" v-model="name" class="name-input" :always-embed="true" :cursor-spacing="24"
        :maxlength="120" :disabled="busy || locating" aria-label="机构名称" placeholder="填写公开展示的机构名称" />
    </view>
    <view class="editor-field">
      <text class="field-title">机构位置</text>
      <QualificationPlaceField v-model="place" v-model:choosing="locating" :commercial="commercial" :disabled="busy" />
      <text v-if="isClinical(original.type)" class="editor-caption">诊疗项目使用资质审核时登记的执业地址。</text>
    </view>
    <text v-if="error" class="error" role="alert">{{ error }}</text>
    <view class="editor-actions">
      <button class="cancel" :disabled="busy || locating" @tap="emit('cancel')">取消</button>
      <button id="save-qualification-profile" class="primary" :disabled="busy || locating || !changed" @tap="save">保存资料</button>
    </view>
  </view>
</template>
<style scoped>
.profile-editor { padding:18px 15px; border:1px solid var(--border); border-radius:16px; background:var(--paper); }
.editor-title,.field-title,.editor-caption { display:block; }
.editor-title { font-size:21px; font-weight:700; }
.editor-caption { margin-top:5px; color:var(--muted); font-size:12px; line-height:1.6; }
.logo-row { display:flex; align-items:center; gap:13px; width:100%; min-height:88px; padding:12px 0; border:0; border-bottom:1px solid var(--border); border-radius:0; background:transparent; text-align:left; }
.logo-box,.logo-image { width:50px; height:50px; border-radius:13px; }
.logo-box { flex:none; display:flex; align-items:center; justify-content:center; background:var(--accent-soft); overflow:hidden; }
.logo-label { flex:1; font-size:14px; font-weight:600; }
.editor-field { margin:20px 0; }
.field-title { font-size:14px; font-weight:650; }
.name-input { height:46px; min-height:46px; padding:0 2px; border:0; border-bottom:1px solid var(--border); border-radius:0; background:transparent; font-size:16px; line-height:22px; }
.editor-actions { display:flex; gap:10px; margin-top:26px; }
.editor-actions button { min-height:44px; }
.editor-actions .primary { flex:1; }
.cancel { min-width:75px; border:0; background:var(--accent-wash); }
</style>
