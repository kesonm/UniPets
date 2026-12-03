<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { downloadIdentityCode, message, user } from '../lib/client'
import LoadState from './LoadState.vue'

const props = defineProps<{ petId: string; number: string; switchable?: boolean }>()
const labels = { qrcode: '二维码', barcode: '条形码' }
type CodeKind = keyof typeof labels
const kinds = ['qrcode', 'barcode'] as const
const active = ref<CodeKind>('qrcode')
const visible = computed<readonly CodeKind[]>(() => props.switchable ? [active.value] : ['barcode', 'qrcode'])
const paths = ref<Partial<Record<CodeKind, string>>>({})
const errors = ref<Partial<Record<CodeKind, string>>>({})
const pending = new Set<CodeKind>()
let revision = 0

async function load(kind: CodeKind) {
  if (!user.value || !props.number || paths.value[kind] || pending.has(kind)) return
  const current = revision
  pending.add(kind)
  delete errors.value[kind]
  try {
    const path = await downloadIdentityCode(props.petId, kind)
    if (current === revision) paths.value[kind] = path
  } catch (error) {
    if (current === revision) errors.value[kind] = message(error)
  } finally {
    if (current === revision) pending.delete(kind)
  }
}
watch([() => props.petId, () => props.number, () => user.value?.id], () => {
  revision++
  pending.clear()
  paths.value = {}
  errors.value = {}
  active.value = 'qrcode'
  visible.value.forEach(kind => { void load(kind) })
}, { immediate: true })
onBeforeUnmount(() => { revision++ })

function select(kind: CodeKind) {
  active.value = kind
  void load(kind)
}
function preview(kind: CodeKind) {
  const current = paths.value[kind]
  if (!current || props.switchable) return
  const urls = visible.value.flatMap(format => paths.value[format] || [])
  uni.previewImage({ urls, current })
}
</script>

<template>
  <view v-if="user && number" :class="['pet-codes', { presenting: switchable }]">
    <view v-for="kind in visible" :key="petId + number + kind" class="pet-code">
      <text v-if="!switchable">{{ labels[kind] }}</text>
      <image v-if="paths[kind]" :class="['code-image', kind]" :src="paths[kind]" mode="aspectFit"
        :aria-label="labels[kind]" @tap="preview(kind)" />
      <LoadState v-else :loading="!errors[kind]" :error="errors[kind] || ''" @retry="load(kind)" />
    </view>
    <view v-if="switchable" class="code-formats" role="tablist" aria-label="证码类型">
      <button v-for="kind in kinds" :id="'code-' + kind" :key="kind" role="tab" :aria-selected="kind === active"
        :class="['format-button', { active: kind === active }]" @tap="select(kind)">{{ labels[kind] }}</button>
    </view>
  </view>
</template>

<style scoped>
.pet-codes { display: grid; gap: 12px; margin-top: 12px; padding: 12px; border: 1px solid var(--border); border-radius: 12px; background: #fff; }
.pet-code { display: flex; flex-direction: column; align-items: center; gap: 4px; color: var(--muted); font-size: 12px; }
.code-image { display: block; background: #fff; }
.barcode { width: 100%; max-width: 286px; height: 76px; }
.qrcode { width: 146px; height: 146px; }
.presenting { gap: 10px; margin-top: 6px; padding: 0; border: 0; }
.presenting .pet-code { justify-content: center; min-height: min(60vw, 38vh, 228px); }
.presenting .qrcode { width: min(60vw, 38vh, 228px); height: min(60vw, 38vh, 228px); }
.presenting .barcode { width: 100%; height: min(25vh, 128px); }
.code-formats { display: flex; padding: 3px; border-radius: 12px; background: var(--accent-wash); }
button.format-button { flex: 1; min-height: 39px; border: 0; border-radius: 9px; background: transparent; color: var(--muted); font-size: 14px; font-weight: 600; }
button.format-button.active { background: var(--paper); color: var(--accent-ink); box-shadow: 0 1px 4px rgba(39, 57, 32, .13); font-weight: 750; }
</style>
