<script setup lang="ts">
import ContentReport from './ContentReport.vue'
import { computed, ref, watch } from 'vue'
import type { Listing } from '../../../src/h5/business'
import { qualifications } from '../../../shared/institutions.mjs'
import { api, go } from '../lib/client'
import { institutionsPath } from '../lib/institutions'
import { medicalInfo } from '../lib/medical'
import type { QualificationProfile } from '../lib/qualifications'

const props = defineProps<{ item: Listing; photos: string[]; start: string }>()
const emit = defineEmits<{ preview: [url: string]; call: []; copy: [] }>()
const info = computed(() => medicalInfo(props.item))
const verified = ref<QualificationProfile>()
watch(() => props.item.qualificationId, async (id, _, onCleanup) => {
  verified.value = undefined
  if (!id) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const { profile } = await api<{ profile: QualificationProfile }>(institutionsPath + '/qualifications/' + encodeURIComponent(id))
    if (current) verified.value = profile
  } catch {
    // The project can still be read if the public institution profile is unavailable.
  }
}, { immediate: true })
const address = computed(() => props.item.venue || verified.value?.address || info.value.region)
const profile = computed(() => {
  const { qualificationId, institutionId, storeId } = props.item
  if (storeId) return { page: 'storefront', id: storeId, label: '门店主页' } as const
  if (qualificationId) return { page: 'qualification', id: qualificationId, label: '机构主页' } as const
  if (institutionId && !storeId) return { page: 'institution', id: institutionId, label: '机构主页' } as const
  return null
})
function openProfile() {
  if (profile.value) go(profile.value.page, { id: profile.value.id })
}
</script>

<template>
  <view class="medical-detail">
    <text class="detail-type">{{ info.label }}</text>
    <text class="detail-title">{{ item.title }}</text>
    <view class="detail-field">
      <text class="field-label">提供机构</text>
      <button v-if="profile" class="provider-link" @tap="openProfile">
        <text>{{ item.provider }}</text><text class="provider-action">{{ profile.label }} ›</text>
      </button>
      <text v-else>{{ item.provider }}</text>
    </view>
    <view v-if="verified" class="detail-field">
      <text class="field-label">机构资质</text><text>{{ qualifications[verified.type].label }} · 平台已认证</text>
    </view>
    <view v-if="address" class="detail-field">
      <text class="field-label">地址</text><text>{{ address }}</text>
    </view>
    <view v-if="info.session" class="detail-field">
      <text class="field-label">接诊时段</text><text class="detail-time">{{ info.timetable === '查看完整排班' ? '详见下方安排' : info.timetable }}</text>
    </view>
    <view v-else-if="start" class="detail-field"><text class="field-label">开始时间</text><text>{{ start }}（北京时间）</text></view>
    <view v-if="info.priced || !info.session" class="detail-field">
      <text class="field-label">项目费用</text><text class="detail-fee">{{ info.fee }}</text>
    </view>
    <text v-if="item.description" class="detail-description">{{ item.description }}</text>
    <ContentReport v-if="item.storeId" kind="catalog" :source-id="item.id" />
    <image v-for="url in photos" :key="url" class="detail-photo" :src="url" mode="widthFix" lazy-load @tap="emit('preview', url)" />
    <view v-if="item.institutionPhone || item.externalUrl" class="detail-actions">
      <button v-if="item.institutionPhone" class="detail-call" @tap="emit('call')">电话咨询</button>
      <button v-if="item.externalUrl" class="small" @tap="emit('copy')">复制官方链接</button>
    </view>
  </view>
</template>

<style scoped>
.medical-detail { padding: 12px 3px 20px; color: #203a30; }
.detail-type { color: #276b4d; font-size: 12px; font-weight: 650; }
.detail-title { display: block; margin: 5px 0 17px; color: #192c22; font-size: 22px; line-height: 1.42; font-weight: 750; overflow-wrap: anywhere; }
.detail-field { display: flex; align-items: baseline; gap: 12px; padding: 13px 0; border-top: 1px solid #e1e9e3; font-size: 14px; overflow-wrap: anywhere; }
.field-label { flex: none; width: 60px; font-size: 13px; color: #607366; }
.provider-link { display: flex; flex: 1; min-width: 0; align-items: baseline; justify-content: space-between; gap: 8px; padding: 0; border: 0; background: transparent; color: #203a30; text-align: left; font-size: 14px; font-weight: 600; }
.provider-action { flex: none; color: #236348; font-size: 12px; }
.detail-fee { color: #186346; font-weight: 700; }
.detail-time { color: #735929; font-weight: 650; }
.detail-description { display: block; padding: 16px 0; border-top: 1px solid #e1e9e3; white-space: pre-wrap; font-size: 15px; line-height: 1.75; }
.detail-photo { display: block; width: 100%; margin-bottom: 10px; border-radius: 10px; }
.detail-actions { display: flex; gap: 8px; margin-top: 14px; }
.detail-call { flex: 1; min-height: 42px; border: 0; border-radius: 12px; background: #206b4d; color: #fff; }
</style>
