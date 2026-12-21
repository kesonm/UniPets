<script setup lang="ts">
import { computed } from 'vue'
import {
  applicationStatuses,
  qualificationIds,
  qualifications,
  type InstitutionApplication,
  type QualificationType,
} from '../../../shared/institutions.mjs'
import type { BoundStore } from '../../../src/h5/types'
import UiIcon from './UiIcon.vue'

const props = defineProps<{
  records: InstitutionApplication[]
  store: BoundStore
  busy: boolean
}>()
const emit = defineEmits<{
  apply: [type: QualificationType]
  withdraw: [record: InstitutionApplication]
}>()

const rows = computed(() => qualificationIds.map(type => {
  // The workspace returns the newest submission first. A live application takes precedence over history.
  const history = props.records.filter(record => record.type === type)
  const active = history.find(record => record.status === 'approved' || record.status === 'pending')
  const record = active ?? history[0]
  const expires = active?.status === 'approved' && active.expiresAt ? Date.parse(active.expiresAt) : NaN
  const expiry = Number.isFinite(expires) ? new Date(expires + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : ''
  const expired = Boolean(expiry && !active?.available && expires <= Date.now())
  return { type, active, record, expiry, expired, action: record ? '重新认证' : '去认证' }
}))

function apply(row: (typeof rows.value)[number]) {
  if (props.busy || row.active || !props.store.enabled) return
  emit('apply', row.type)
}
</script>

<template>
  <view v-if="!store.enabled" class="qualification-notice">门店已停用，恢复营业后可申请资质。</view>
  <view class="qualification-list">
    <view
      v-for="row in rows"
      :id="'qualification-' + row.type"
      :key="row.type"
      class="qualification-row"
      @tap="apply(row)"
    >
      <view class="qualification-icon" :class="qualifications[row.type].icon">
        <UiIcon :name="qualifications[row.type].icon" :size="19" />
      </view>
      <view class="qualification-copy">
        <text class="qualification-name">{{ qualifications[row.type].label }}</text>
        <text class="qualification-status" :class="row.record?.status">
          {{ row.expired ? '已到期' : row.record ? applicationStatuses[row.record.status] : '未认证' }}
        </text>
        <text v-if="row.expiry" class="qualification-note">有效期至 {{ row.expiry }}（北京时间）</text>
        <text v-if="row.active && !row.active.available && !row.expired" class="qualification-note">经营地点已变更或暂停</text>
        <text v-if="row.record?.reason" class="qualification-note">{{ row.record.reason }}</text>
      </view>
      <button v-if="row.active" class="withdraw-action" :disabled="busy" @tap.stop="emit('withdraw', row.active)">
        {{ row.active.status === 'approved' ? '撤回认证' : '撤回申请' }}
      </button>
      <button
        v-else
        :id="'apply-' + row.type"
        class="apply-action"
        :aria-label="qualifications[row.type].label + '，' + row.action"
        :disabled="busy || !store.enabled"
        @tap.stop="apply(row)"
      >{{ row.action }}</button>
    </view>
  </view>
</template>

<style scoped>
.qualification-list {
  padding: 0 14px;
  background: var(--paper);
  border: 1px solid var(--border);
  border-radius: 16px;
}
.qualification-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 64px;
  padding: 10px 0;
}
.qualification-row + .qualification-row { border-top: 1px solid var(--border); }
.qualification-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: var(--accent-soft);
}
.entry-services, .entry-medical { background: #e5f2ec; }
.channel-logistics { background: #e3f2f4; }
.entry-friends, .entry-charity { background: #fae9e5; }
.qualification-copy { flex: 1; min-width: 0; }
.qualification-name { display: block; font-size: 15px; font-weight: 700; }
.qualification-status, .qualification-note { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); }
.qualification-status.approved { color: #317054; }
.qualification-status.pending { color: #896105; }
.qualification-status.rejected, .qualification-status.revoked { color: #994c3d; }
.qualification-note { overflow-wrap: anywhere; }
.apply-action, .withdraw-action {
  flex: none;
  min-height: 32px;
  padding: 6px 11px;
  border: 0;
  border-radius: 18px;
  font-size: 12px;
}
.apply-action { background: var(--accent-soft); color: var(--accent-ink); }
.withdraw-action { background: transparent; color: var(--muted); font-weight: 500; }
.qualification-notice { margin: 0 2px 10px; color: var(--muted); font-size: 12px; }
</style>
