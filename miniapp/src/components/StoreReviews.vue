<script setup lang="ts">
import ContentReport from './ContentReport.vue'
import { showReviewResult, type SubmissionResult } from '../lib/community-feedback'
import { computed, ref, watch } from 'vue'
import { api, confirm, message, toast, user } from '../lib/client'
const props = defineProps<{ storeId: string; owner: boolean }>()
const axes = {
  quality: '服务质量',
  attitude: '服务态度',
  hygiene: '环境卫生',
  value: '性价比',
  accuracy: '描述相符',
} as const
type Key = keyof typeof axes
type Review = Record<Key, number> & { content: string }
type ReviewData = {
  summary: Record<Key, number | string | null> & { total: number }
  reviews: (Review & { author: string; updatedAt: string; sourceId: string; mine: boolean })[]
  mine: Review | null
}
const keys = Object.keys(axes) as Key[]
const empty = (): Review => ({ quality: 0, attitude: 0, hygiene: 0, value: 0, accuracy: 0, content: '' })
const data = ref<ReviewData>(),
  draft = ref(empty()),
  editing = ref(false),
  error = ref(''),
  busy = ref(false)
const ready = computed(() => keys.every((key) => draft.value[key] >= 1))
let request = 0
async function load() {
  const version = ++request
  const result = await api<ReviewData>('/h5/catalog/stores/' + props.storeId + '/reviews')
  if (version === request) {
    data.value = result
    draft.value = result.mine ? { ...result.mine } : empty()
  }
}
watch(
  [() => props.storeId, () => user.value?.id],
  async () => {
    data.value = undefined
    error.value = ''
    editing.value = false
    try {
      await load()
    } catch (e) {
      error.value = message(e)
    }
  },
  { immediate: true },
)
async function save() {
  if (busy.value || !ready.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await api<SubmissionResult>('/h5/catalog/stores/' + props.storeId + '/reviews/mine', 'PUT', { ...draft.value })
    editing.value = false
    if (!showReviewResult(result)) toast('门店评价已保存')
    await load()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
async function removeMine() {
  if (busy.value || !data.value?.mine) return
  if (!(await confirm('删除评价', '确认删除你对这家门店的评价？'))) return
  busy.value = true
  error.value = ''
  try {
    await api('/h5/catalog/stores/' + props.storeId + '/reviews/mine', 'DELETE')
    editing.value = false
    toast('评价已删除')
    await load()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
function formatDate(iso: string) {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
</script>
<template>
  <view class="ratings">
    <view class="spread"
      ><text class="heading">门店评价{{ data?.summary.total ? '（' + data.summary.total + '）' : '' }}</text>
      <button v-if="!owner && user && data" class="small" @tap="editing = !editing">
        {{ editing ? '收起' : data.mine ? '修改我的评价' : '评价门店' }}
      </button></view
    >
    <text v-if="error" class="error">{{ error }}</text>
    <view v-if="data?.summary.total" class="axes"
      ><text v-for="key in keys" :key="key">{{ axes[key] }} {{ data.summary[key] }} / 5</text></view
    >
    <text v-else-if="data" class="sub">暂无门店评分</text>
    <view v-if="editing" class="form">
      <view v-for="key in keys" :key="key" class="rating"
        ><text>{{ axes[key] }}</text>
        <button
          v-for="n in 5"
          :key="n"
          :aria-label="axes[key] + n + '星'"
          :class="{ lit: draft[key] >= n }"
          @tap="draft[key] = n"
        >
          ★
        </button></view
      >
      <textarea v-model="draft.content" maxlength="500" placeholder="写下你的到店体验（选填）" />
      <view class="form-actions">
        <button class="primary grow" :disabled="!ready || busy" @tap="save">提交评价</button>
        <button v-if="data?.mine" class="danger-link" :disabled="busy" @tap="removeMine">删除评价</button>
      </view>
    </view>
    <view v-for="item in data?.reviews" :key="item.author + item.updatedAt" class="review">
      <view class="review-head">
        <text class="review-author">{{ item.author }}</text>
        <text v-if="item.updatedAt" class="review-date">{{ formatDate(item.updatedAt) }}</text>
        <ContentReport v-if="!item.mine" kind="storeReview" :source-id="item.sourceId" />
      </view>
      <view class="review-axes">
        <text v-for="key in keys" :key="key">{{ axes[key] }} {{ item[key] }}</text>
      </view>
      <text class="sub">{{ item.content || '已评分' }}</text>
    </view>
  </view>
</template>
<style scoped>
.ratings {
  padding: 16px;
  background: white;
  border-radius: 16px;
  margin: 12px 0;
}
.axes {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  font-size: 13px;
  color: #42543d;
  margin-top: 12px;
}
.rating {
  display: flex;
  align-items: center;
  gap: 3px;
  margin: 6px 0;
}
.rating text {
  margin-right: auto;
}
.rating button {
  padding: 4px;
  margin: 0;
  color: #bdc7b9;
  background: transparent;
}
.rating button.lit {
  color: #a2680f;
}
.review {
  display: grid;
  gap: 5px;
  border-top: 1px solid #e8ece5;
  padding: 10px 0;
  font-size: 13px;
}
.review-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.review-author {
  font-weight: 650;
  color: #253625;
}
.review-date {
  font-size: 11px;
  color: #849080;
}
.review-axes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 11px;
  color: #4f664a;
}
.form-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
}
.grow {
  flex: 1;
}
.danger-link {
  flex: none;
  padding: 8px 12px;
  border: 1px solid #e6c6bc;
  border-radius: 10px;
  background: #fdf2ef;
  color: #a4412e;
  font-size: 13px;
}
.form textarea {
  width: 100%;
  height: 72px;
}
.sub {
  display: block;
  margin: 6px 0;
}
</style>
