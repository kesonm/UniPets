<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, ApiError } from '../lib/api'
import { promotionLabels, type PromotionPlacement } from './admin'

const props = defineProps<{ itemId: string }>()
type Promotion = { placement: PromotionPlacement; referenceCents: number|null }
const placement = ref<PromotionPlacement|''>('')
const savedPlacement = ref<PromotionPlacement|null>(null)
const original = ref<number|''>('')
const ready = ref(false)
const busy = ref(false)
const status = ref('')
const path = '/admin/home-promotions/'+props.itemId

async function read() {
  busy.value = true
  ready.value = false
  status.value = ''
  try {
    const {promotion} = await api<{promotion:Promotion|null}>(path)
    savedPlacement.value = promotion?.placement ?? null
    placement.value = savedPlacement.value ?? ''
    original.value = promotion?.referenceCents == null ? '' : promotion.referenceCents/100
    ready.value = true
  } catch (cause) {
    status.value = cause instanceof Error ? cause.message : '首页展示设置读取失败'
  } finally { busy.value = false }
}
async function save() {
  if (!ready.value || busy.value) return
  busy.value = true
  status.value = ''
  try {
    if (placement.value) {
      await api(path,{method:'PUT',body:{placement:placement.value,expectedPlacement:savedPlacement.value,
        referenceCents:placement.value === 'deal' && original.value !== '' ? Math.round(original.value*100) : null}})
    } else if (savedPlacement.value) {
      await api(path+'?placement='+savedPlacement.value,{method:'DELETE',body:{}})
    }
    savedPlacement.value = placement.value || null
    if (placement.value !== 'deal') original.value = ''
    status.value = '首页展示设置已保存'
  } catch (cause) {
    if (cause instanceof ApiError && cause.status===409) ready.value = false
    status.value = cause instanceof Error ? cause.message : '保存失败，请重试'
  } finally { busy.value = false }
}
onMounted(read)
</script>
<template>
  <form class="admin-editor" @submit.prevent="save">
    <h3>首页展示</h3>
    <label>展示位置<select v-model="placement" :disabled="!ready || busy">
      <option value="">不展示</option><option v-for="(label, key) in promotionLabels" :key="key" :value="key">{{ label }}</option>
    </select></label>
    <label v-if="placement==='deal'">原价（元，选填）<input v-model.number="original" :disabled="!ready || busy" type="number" min="0.01" max="100000" step="0.01"></label>
    <p v-if="placement" class="admin-muted">保存后长期推荐，可在「首页推荐」中替换或移除。</p>
    <p v-if="status" role="status">{{ status }}</p>
    <button v-if="ready" class="admin-button" type="submit" :disabled="busy">保存展示设置</button>
    <button v-else class="admin-button" type="button" :disabled="busy" @click="read">重新读取</button>
  </form>
</template>
