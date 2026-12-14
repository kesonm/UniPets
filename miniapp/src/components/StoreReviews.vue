<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api, message, user } from '../lib/client'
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
  reviews: (Review & { author: string; updatedAt: string })[]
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
    await api('/h5/catalog/stores/' + props.storeId + '/reviews/mine', 'PUT', { ...draft.value })
    editing.value = false
    await load()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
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
      <button class="primary" :disabled="!ready || busy" @tap="save">提交评价</button>
    </view>
    <view v-for="item in data?.reviews" :key="item.author + item.updatedAt" class="review">
      <text>{{ item.author }}</text
      ><text class="sub">{{ item.content || '已评分' }}</text>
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
  gap: 4px;
  border-top: 1px solid #e8ece5;
  padding: 10px 0;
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
