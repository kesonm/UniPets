<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { servicePhone } from '../../../shared/h5-discovery.mjs'
import {
  institutionTypes,
  qualifications,
  qualificationIds,
  isClinical,
  institutionContent,
  institutionPermissions,
  type InstitutionApplication,
  type QualificationType,
} from '../../../shared/institutions.mjs'
import type { BoundStore } from '../../../src/h5/types'
import { api, user } from '../lib/client'
import { institutionsPath } from '../lib/institutions'
import { submitAction } from '../lib/page'
import { postPhotoLimitMb, readPhoto } from '../lib/photo'
import PostPhotoPicker from './PostPhotoPicker.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{
  initial?: InstitutionApplication
  selectedType?: QualificationType
  store?: BoundStore
  subject?: { id: string; name: string; phone?: string }
  occupied: QualificationType[]
}>()
const emit = defineEmits<{ cancel: []; submitted: [id: string] }>()

const steps = [
  { label: '类型', title: '选择资质类型' },
  { label: '资料', title: '填写机构资料' },
  { label: '材料', title: '提供认证材料' },
  { label: '确认', title: '核对入驻申请' },
]
const types = qualificationIds.filter((id) => props.store || !qualifications[id].site)
const firstStep = props.selectedType ? 1 : 0
const visibleSteps = steps.slice(firstStep)
const step = ref(firstStep)
const attempted = ref(false)
const type = ref<QualificationType | undefined>(props.selectedType ?? props.initial?.type)
const name = ref(props.initial?.name || props.store?.name || props.subject?.name || '')
const phone = ref(props.initial?.phone || props.store?.phone || props.subject?.phone || '')
const reference = ref(props.initial?.reference || '')
const notes = ref(props.initial?.notes || '')
const proofs = ref<string[]>([])
const choosingPhoto = ref(false)
const { busy, error, run } = submitAction()
let mounted = true
onBeforeUnmount(() => {
  mounted = false
})

const requiresReference = computed(() => !!type.value && (isClinical(type.value) || type.value === 'charity'))
const referenceLabel = computed(() => (type.value ? qualifications[type.value].reference : ''))
const nameError = computed(() => (name.value.trim().length < 2 ? '请填写至少 2 个字的机构全称' : ''))
const phoneError = computed(() => (servicePhone(phone.value.trim()) ? '' : '请填写可联系的手机或座机号码'))
const referenceError = computed(() =>
  requiresReference.value && !reference.value.trim() ? '请填写' + referenceLabel.value : ''
)
const proofError = computed(() => (proofs.value.length ? '' : '请至少添加 1 张证明图片'))
const stepErrors = computed(() => [
  type.value && types.includes(type.value) && !props.occupied.includes(type.value)
    ? ''
    : '请选择可申请的资质',
  nameError.value || phoneError.value,
  referenceError.value || proofError.value,
])
const isReview = computed(() => step.value === steps.length - 1)
const nextDisabled = computed(() => busy.value || choosingPhoto.value || (step.value === 0 && !type.value))
function selectType(next: QualificationType) {
  type.value = next
}
function moveTo(index: number) {
  if (busy.value || choosingPhoto.value) return
  step.value = index
  attempted.value = false
  error.value = ''
  uni.hideKeyboard()
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function previous() {
  if (step.value > firstStep) moveTo(step.value - 1)
  else emit('cancel')
}
function next() {
  if (busy.value || choosingPhoto.value) return
  const invalid = stepErrors.value.findIndex((message, index) => index <= step.value && !!message)
  if (invalid >= 0) {
    if (invalid < firstStep) {
      error.value = '该资质当前无法申请，请返回资质列表刷新'
      return
    }
    if (invalid !== step.value) moveTo(invalid)
    attempted.value = true
    return
  }
  if (!isReview.value) {
    moveTo(step.value + 1)
    return
  }
  return run(async () => {
    const owner = user.value?.id
    if (!owner) throw new Error('请先登录')
    const images = await Promise.all(proofs.value.map((path) => readPhoto(path, postPhotoLimitMb)))
    if (!mounted || user.value?.id !== owner) return
    const result = await api<{ id: string }>(
      institutionsPath + '/applications',
      'POST',
      {
        type: type.value,
        storeId: props.store?.id ?? null,
        institutionId: props.store ? undefined : props.subject?.id,
        name: name.value.trim(),
        phone: phone.value.trim(),
        reference: reference.value.trim(),
        notes: notes.value.trim(),
        proofs: images,
      },
      45000
    )
    if (mounted && user.value?.id === owner) emit('submitted', result.id)
  })
}
function preview(path: string) {
  uni.previewImage({ urls: proofs.value, current: path })
}
</script>

<template>
  <view class="application-form">
    <view class="progress" :aria-label="'第 ' + (step - firstStep + 1) + ' 步，共 ' + visibleSteps.length + ' 步'">
      <view
        v-for="(part, index) in visibleSteps"
        :key="part.label"
        class="progress-step"
        :class="{ complete: index + firstStep < step, current: index + firstStep === step }"
      >
        <view class="progress-line" />
        <text>{{ part.label }}</text>
      </view>
    </view>

    <view class="step-body">
      <text class="step-title">{{ steps[step].title }}</text>
      <text v-if="selectedType && step === firstStep" class="step-hint">
        {{ institutionTypes[selectedType] }} · {{ store?.name || subject?.name || '独立机构' }}
      </text>

      <template v-if="step === 0">
        <text class="step-hint">{{ store?.name || subject?.name || '独立机构' }} · 每项资质单独审核</text>
        <view class="choices" aria-role="radiogroup" aria-label="资质类型">
          <button
            v-for="id in types"
            :id="'type-' + id"
            :key="id"
            :disabled="occupied.includes(id)"
            class="choice"
            :class="{ selected: type === id }"
            aria-role="radio"
            :aria-checked="type === id"
            :aria-label="institutionTypes[id]"
            @tap="selectType(id)"
          >
            <view class="choice-icon" :class="'icon-' + id">
              <UiIcon :name="qualifications[id].icon" :size="21" />
            </view>
            <view class="choice-copy">
              <text class="choice-title">{{ institutionTypes[id] }}</text>
              <text class="choice-note">{{
                occupied.includes(id)
                  ? '已申请或已认证'
                  : (id === 'serviceAgency' ? '周边服务、' : '') +
                    institutionPermissions[id].map((key) => institutionContent[key].label).join('、')
              }}</text>
            </view>
            <view class="choice-radio" aria-hidden="true"><view v-if="type === id" class="radio-dot" /></view>
          </button>
        </view>
      </template>

      <template v-else-if="step === 1">
        <view class="form-field">
          <text class="field-label">机构全称</text>
          <input
            id="org-name"
            v-model="name"
            class="line-input"
            :always-embed="true"
            :cursor-spacing="24"
            maxlength="120"
            aria-label="机构全称"
            placeholder="填写与登记材料一致的名称"
          />
          <text v-if="attempted && nameError" class="field-error">{{ nameError }}</text>
        </view>
        <view class="form-field">
          <text class="field-label">对外联系电话</text>
          <input
            id="org-phone"
            v-model="phone"
            class="line-input"
            :always-embed="true"
            :cursor-spacing="24"
            maxlength="40"
            aria-label="对外联系电话"
            placeholder="手机号码或带区号的座机号码"
          />
          <text v-if="attempted && phoneError" class="field-error">{{ phoneError }}</text>
          <text class="field-help">认证后会显示在机构主页，供用户咨询。</text>
        </view>
      </template>

      <template v-else-if="step === 2">
        <view class="form-field">
          <text class="field-label">
            {{ referenceLabel }}
            <text v-if="!requiresReference" class="optional">选填</text>
          </text>
          <input
            id="org-reference"
            v-model="reference"
            class="line-input"
            :always-embed="true"
            :cursor-spacing="24"
            maxlength="120"
            :aria-label="referenceLabel"
            placeholder="按证照填写"
          />
          <text v-if="attempted && referenceError" class="field-error">{{ referenceError }}</text>
        </view>
        <view class="form-field">
          <PostPhotoPicker v-model="proofs" v-model:choosing="choosingPhoto" label="证明图片" required />
          <text v-if="attempted && proofError" class="field-error">{{ proofError }}</text>
          <text class="field-help">
            {{
              type && isClinical(type)
                ? '请上传与所选门店地址一致的动物诊疗许可证。'
                : type === 'charity'
                  ? '请上传慈善组织登记材料。'
                  : '可上传登记证照、团队合作证明或经办授权。'
            }}图片仅供审核。
          </text>
        </view>
        <view class="form-field">
          <text class="field-label">
            申请说明
            <text class="optional">选填</text>
          </text>
          <textarea
            id="org-notes"
            v-model="notes"
            class="notes-input"
            :cursor-spacing="24"
            maxlength="800"
            aria-label="申请说明"
            placeholder="补充业务范围或材料说明"
          />
        </view>
      </template>

      <template v-else>
        <view class="review-section">
          <view class="review-heading">
            <text>机构资料</text>
            <button class="inline-action" :disabled="busy" @tap="moveTo(1)">修改资料</button>
          </view>
          <text class="review-name">{{ name }}</text>
          <view class="review-row">
            <text>资质类型</text>
            <text class="review-value">{{ type && institutionTypes[type] }}</text>
          </view>
          <view class="review-row">
            <text>经营地点</text>
            <text class="review-value">{{ store?.name || subject?.name || '机构独立入驻' }}</text>
          </view>
          <text v-if="store?.address" class="review-address">{{ store.address }}</text>
          <view class="review-row">
            <text>联系电话</text>
            <text class="review-value">{{ phone }}</text>
          </view>
        </view>
        <view class="review-section">
          <view class="review-heading">
            <text>认证材料</text>
            <button class="inline-action" :disabled="busy" @tap="moveTo(2)">修改材料</button>
          </view>
          <view v-if="reference.trim()" class="review-row">
            <text>{{ referenceLabel }}</text>
            <text class="review-value">{{ reference }}</text>
          </view>
          <view class="proof-strip">
            <button
              v-for="(path, index) in proofs"
              :key="index"
              class="proof-thumb"
              :aria-label="'查看第 ' + (index + 1) + ' 张证明图片'"
              @tap="preview(path)"
            >
              <image class="proof-image" :src="path" mode="aspectFill" />
            </button>
          </view>
          <text v-if="notes.trim()" class="review-notes">{{ notes }}</text>
        </view>
      </template>
      <text v-if="error" class="field-error" role="alert">{{ error }}</text>
    </view>

    <view class="step-footer">
      <button id="form-back" class="back-button" :disabled="busy || choosingPhoto" @tap="previous">
        {{ step === firstStep ? '取消' : '上一步' }}
      </button>
      <button
        id="form-next"
        class="next-button"
        :class="{ unavailable: nextDisabled }"
        :disabled="nextDisabled"
        :loading="busy"
        @tap="next"
      >
        {{ isReview ? '提交资质审核' : '下一步' }}
      </button>
    </view>
  </view>
</template>

<style scoped>
.application-form {
  min-height: 100vh;
  background: #fff;
  color: var(--ink);
}
.progress {
  display: flex;
  gap: 5px;
  padding: 17px 20px 14px;
  border-bottom: 1px solid var(--border);
}
.progress-step {
  flex: 1;
  min-width: 0;
  color: #77736d;
  font-size: 12px;
  text-align: center;
}
.progress-line {
  height: 3px;
  margin-bottom: 6px;
  border-radius: 3px;
  background: #eceae5;
}
.complete .progress-line {
  background: #edcf61;
}
.current {
  color: #583e08;
  font-weight: 700;
}
.current .progress-line {
  background: #bc850a;
}
.step-body {
  padding: 21px 20px calc(100px + env(safe-area-inset-bottom, 0px));
}
.step-title,
.step-hint,
.choice-title,
.choice-note,
.field-label,
.field-help,
.field-error,
.review-name,
.review-notes,
.review-address {
  display: block;
}
.step-title {
  font-size: 21px;
  font-weight: 750;
  line-height: 1.4;
}
.step-hint,
.field-help {
  margin-top: 5px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.55;
}
.choices {
  margin-top: 14px;
}
.choice {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 63px;
  margin: 0;
  padding: 11px 9px;
  border: 1px solid transparent;
  border-bottom-color: #f1efe9;
  border-radius: 0;
  background: #fff;
  color: var(--ink);
  text-align: left;
}
.choice.selected {
  border-color: #efcf68;
  border-radius: 12px;
  background: #fff9e5;
}
.choice-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 37px;
  height: 37px;
  border-radius: 11px;
}
.icon-merchant {
  background: #fff0db;
}
.icon-hospital {
  background: #e5f2e8;
}
.icon-rescue {
  background: #f8e9eb;
}
.icon-charity {
  background: #fdece3;
}
.icon-school {
  background: #fff2c6;
}
.choice-copy {
  flex: 1;
  min-width: 0;
}
.choice-title {
  font-size: 15px;
  font-weight: 650;
  line-height: 1.4;
}
.choice-note {
  margin-top: 3px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.choice-radio {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 19px;
  height: 19px;
  border: 1px solid #bcb8ae;
  border-radius: 50%;
}
.selected .choice-radio {
  border-color: #956a05;
}
.radio-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #956a05;
}
.no-store {
  padding: 16px;
  border-radius: 12px;
  background: #faf8f3;
}
.inline-action {
  min-height: 38px;
  padding: 7px 0;
  border: 0;
  background: transparent;
  color: var(--gold-ink);
  font-size: 13px;
}
.form-field {
  margin-top: 22px;
}
.field-label {
  font-size: 14px;
  font-weight: 650;
}
.optional {
  margin-left: 7px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
}
.line-input {
  width: 100%;
  height: 46px;
  min-height: 46px;
  padding: 0 2px;
  border: 0;
  border-bottom: 1px solid #d9d6ce;
  border-radius: 0;
  background: #fff;
  line-height: 22px;
}
.notes-input {
  width: 100%;
  min-height: 76px;
  height: 82px;
  margin-top: 8px;
  padding: 9px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fff;
}
.name-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 9px;
  margin-top: 6px;
}
.name-options .field-help {
  margin: 0;
}
.name-option {
  max-width: 100%;
  min-height: 32px;
  padding: 3px 8px;
  border: 0;
  border-radius: 6px;
  background: #f7f5ee;
  color: var(--gold-ink);
  font-size: 12px;
}
.field-error {
  margin-top: 6px;
  color: #a13929;
  font-size: 13px;
}
.review-section {
  margin-top: 15px;
  padding-bottom: 15px;
  border-bottom: 1px solid var(--border);
}
.review-heading,
.review-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.review-heading {
  align-items: center;
  font-size: 14px;
  font-weight: 650;
}
.review-name {
  padding: 3px 0 8px;
  font-size: 18px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.review-row {
  padding: 5px 0;
  color: var(--muted);
  font-size: 13px;
}
.review-value {
  flex: 1;
  min-width: 0;
  color: var(--ink);
  text-align: right;
  overflow-wrap: anywhere;
}
.review-address {
  color: var(--muted);
  font-size: 12px;
  text-align: right;
}
.review-notes {
  margin-top: 8px;
  font-size: 13px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.proof-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 7px 0;
}
.proof-thumb {
  width: 62px;
  height: 62px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  overflow: hidden;
}
.proof-image {
  display: block;
  width: 100%;
  height: 100%;
}
.step-footer {
  position: fixed;
  z-index: 10;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 500px;
  margin: 0 auto;
  padding: 10px 20px calc(10px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--border);
  background: #fff;
}
.back-button,
.next-button {
  min-height: 45px;
  padding: 10px 14px;
  border: 0;
  border-radius: 12px;
  font-size: 15px;
}
.back-button {
  min-width: 78px;
  background: #f4f2ed;
  color: #504c44;
}
.next-button {
  flex: 1;
  background: var(--yellow);
  color: #33290d;
}
.next-button.unavailable {
  opacity: 1;
  background: #f1efe9;
  color: #77736d;
}
</style>
