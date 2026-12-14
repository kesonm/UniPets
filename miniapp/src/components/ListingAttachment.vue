<script setup lang="ts">
import { ref } from 'vue'
import type { H5Post } from '../../../src/h5/types'
import { api, message } from '../lib/client'
type Item = NonNullable<H5Post['attachment']>
const kinds = [
  { id: 'product', label: '商品' },
  { id: 'service', label: '服务' },
] as const
const value = defineModel<Item | null>()
const open = ref(false),
  term = ref(''),
  kind = ref<'product' | 'service'>('product')
const items = ref<Item[]>([]),
  error = ref(''),
  loading = ref(false)
let version = 0
async function search(type = kind.value) {
  kind.value = type
  const request = ++version
  loading.value = true
  error.value = ''
  try {
    const filter = type === 'product' ? 'kind=product' : 'module=services'
    const result = await api<{ listings: Item[] }>(
      '/h5/catalog?page=1&' + filter + '&q=' + encodeURIComponent(term.value.trim()),
    )
    if (request === version)
      items.value = result.listings.filter((item) => type === 'product' || item.kind !== 'product')
  } catch (e) {
    if (request === version) error.value = message(e)
  } finally {
    if (request === version) loading.value = false
  }
}
function toggle() {
  open.value = !open.value
  if (open.value) void search()
}
function pick(item: Item | null) {
  value.value = item
  open.value = false
}
</script>
<template>
  <view class="picker">
    <button class="small" @tap="toggle">{{ value ? '已关联 · ' + value.title : '关联商品或服务（选填）' }}</button>
    <view v-if="open" class="panel">
      <view class="chips"
        ><button
          v-for="type in kinds"
          :key="type.id"
          :class="['chip', { active: kind === type.id }]"
          @tap="search(type.id)"
        >
          {{ type.label }}
        </button></view
      >
      <view class="row"
        ><input v-model="term" maxlength="60" placeholder="输入名称" @confirm="search()" /><button
          class="small"
          @tap="search()"
        >
          搜索
        </button></view
      >
      <text v-if="error || loading || !items.length" class="sub">{{
        error || (loading ? '正在查找…' : '没有匹配的项目')
      }}</text>
      <scroll-view v-else scroll-y class="choices"
        ><button v-for="item in items" :key="item.id" @tap="pick(item)">{{ item.title }}</button></scroll-view
      >
      <button v-if="value" class="small" @tap="pick(null)">移除关联</button>
    </view>
  </view>
</template>
<style scoped>
.picker {
  padding: 12px 0;
}
.panel {
  display: grid;
  gap: 8px;
  margin-top: 8px;
}
.choices {
  max-height: 220px;
}
.choices button {
  text-align: left;
  font-size: 14px;
  background: #f7f8f4;
  margin: 4px 0;
}
.row input {
  flex: 1;
  min-width: 0;
}
</style>
