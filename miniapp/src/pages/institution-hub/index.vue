<script setup lang="ts">
import { computed, ref } from 'vue'
import { applicationStatuses, qualifications, qualificationIds, type InstitutionApplication, type QualificationType } from '../../../../shared/institutions.mjs'
import { currentQualification, qualificationColors, qualificationLogo } from '../../lib/qualifications'
import { institutionsPath } from '../../lib/institutions'
import { api, go, user } from '../../lib/client'
import { pageLoad } from '../../lib/page'
import LoginDialog from '../../components/LoginDialog.vue'
import UiIcon from '../../components/UiIcon.vue'

const summaries: Record<QualificationType, string> = {
  petStore: '商品上架、门店主页展示与岗位招聘',
  serviceAgency: '门店服务、带宠出游与宠生纪念服务',
  petHospital: '诊疗服务、专科门诊、老年照护与临终关怀',
  petClinic: '日常诊疗、接诊安排与老年宠物照护',
  rescue: '同城领养发布、志愿活动与救助进展',
  charity: '公益项目发起、活动招募与进展公示',
  petSchool: '宠物行为训练课程与招生信息发布',
  training: '主人课堂、职业技能培训与开班报名',
}

const applications = ref<InstitutionApplication[]>([])
const qualificationsLoaded = ref(false)
const failedLogos = ref<Record<string, boolean>>({})
const loginDialog = ref(false)
const nextQualification = ref<QualificationType>()

function markLogoFailed(url: string) {
  if (url) failedLogos.value = { ...failedLogos.value, [url]: true }
}

const { error: qualificationError, refresh: refreshQualifications } = pageLoad(async () => {
  const owner = user.value?.id
  if (!owner) return
  const result = await api<{ items: InstitutionApplication[] }>(institutionsPath + '/workspace')
  if (owner === user.value?.id) {
    applications.value = result.items
    qualificationsLoaded.value = true
  }
}, () => {
  applications.value = []
  qualificationsLoaded.value = false
})

const entries = computed(() => qualificationIds.map(type => {
  const record = currentQualification(applications.value, type)
  const approved = record?.status === 'approved' && !!record.available
  const pending = record?.status === 'pending'
  const paused = record?.status === 'approved' && !record.available
  const status = !user.value
    ? '去申请'
    : !qualificationsLoaded.value
      ? ''
      : record
        ? (paused ? '已暂停' : applicationStatuses[record.status])
        : '去申请'
  const displayName = record?.subjectName || record?.name || ''
  const logoUrl = approved ? qualificationLogo(record.id, record.logoVersion) : ''
  return {
    type,
    ...qualifications[type],
    ...qualificationColors[type],
    subtitle: (approved || pending) && displayName ? displayName : summaries[type],
    approved,
    pending,
    paused,
    logo: logoUrl && !failedLogos.value[logoUrl] ? logoUrl : '',
    status,
  }
}))

const certifiedCount = computed(() => entries.value.filter(item => item.approved).length)

function openQualification(type: QualificationType) {
  if (!user.value) {
    nextQualification.value = type
    loginDialog.value = true
    return
  }
  const grant = currentQualification(applications.value, type)
  go('qualification', grant?.status === 'approved' && grant.available ? { id: grant.id } : { type })
}

function closeLogin() {
  loginDialog.value = false
  const type = nextQualification.value
  nextQualification.value = undefined
  if (user.value && type) openQualification(type)
}
</script>

<template>
  <view class="screen hub-screen">
    <view class="hub-banner">
      <view class="hub-banner-head">
        <text class="hub-banner-title">选择机构类型</text>
        <text v-if="certifiedCount" class="hub-banner-badge">已认证 {{ certifiedCount }}/{{ entries.length }}</text>
      </view>
      <text class="hub-banner-desc">按主体资质独立认证，通过后可开通专属主页、管理资料并发布对应内容。</text>
    </view>

    <view v-if="qualificationError" class="hub-error">
      <text class="error">{{ qualificationError }}</text>
      <button class="text-button" @tap="refreshQualifications">重试</button>
    </view>

    <view class="hub-list">
      <button
        v-for="(entry, index) in entries"
        :id="'account-qualification-' + entry.type"
        :key="entry.type"
        class="hub-row"
        :class="{ 'hub-row-first': index === 0 }"
        hover-class="hub-row-hover"
        :aria-label="entry.label + '，' + entry.status"
        @tap="openQualification(entry.type)"
      >
        <view class="hub-mark" :style="{ backgroundColor: entry.tint }">
          <image v-if="entry.logo" class="hub-logo" :src="entry.logo" mode="aspectFill" @error="markLogoFailed(entry.logo)" />
          <UiIcon v-else :name="entry.icon" :size="22" />
        </view>
        <view class="hub-row-main">
          <text class="hub-row-title">{{ entry.label }}</text>
          <text class="hub-row-sub">{{ entry.subtitle }}</text>
        </view>
        <view class="hub-row-tail">
          <text
            v-if="entry.status"
            class="hub-status-pill"
            :class="{
              certified: entry.approved,
              pending: entry.pending,
              paused: entry.paused,
              apply: !entry.approved && !entry.pending && !entry.paused,
            }"
          >{{ entry.status }}</text>
          <UiIcon name="right" :size="12" />
        </view>
      </button>
    </view>

    <LoginDialog v-if="loginDialog" @close="closeLogin" />
  </view>
</template>

<style scoped>
.hub-screen {
  gap: 12px;
  padding: 12px 14px calc(28px + env(safe-area-inset-bottom));
}
.hub-banner {
  padding: 15px 16px;
  border: 1px solid var(--accent-edge);
  border-radius: 18px;
  background: linear-gradient(135deg, var(--accent-wash) 0%, var(--accent-soft) 100%);
}
.hub-banner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.hub-banner-title {
  color: var(--ink);
  font-size: 17px;
  font-weight: 800;
  line-height: 1.3;
}
.hub-banner-badge {
  flex: none;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid var(--accent-edge);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.hub-banner-desc {
  display: block;
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.55;
}
.hub-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  background: #fdf1ee;
}
.hub-list {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 18px;
  background: var(--paper);
}
.hub-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 68px;
  margin: 0;
  padding: 12px 14px;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
  line-height: 1.35;
}
.hub-row::before {
  content: '';
  position: absolute;
  top: 0;
  right: 14px;
  left: 70px;
  height: 1px;
  background: var(--accent-wash);
}
.hub-row-first::before {
  display: none;
}
.hub-row-hover {
  background: var(--accent-wash);
}
.hub-mark {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  overflow: hidden;
  border-radius: 13px;
}
.hub-logo {
  display: block;
  width: 44px;
  height: 44px;
  border-radius: 13px;
}
.hub-row-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}
.hub-row-title {
  color: var(--ink);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
}
.hub-row-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.4;
}
.hub-row-tail {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}
.hub-status-pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.35;
  white-space: nowrap;
}
.hub-status-pill.certified {
  background: #e8f5ef;
  color: #2f6c54;
}
.hub-status-pill.pending {
  background: #fff3d6;
  color: #8c6112;
}
.hub-status-pill.paused {
  background: #fcece9;
  color: #a03b2d;
}
.hub-status-pill.apply {
  background: var(--accent-wash);
  color: #6b614d;
}
</style>
