<script setup lang="ts">
import { ref } from 'vue'
import type { H5Post, ServicePost } from '../../../src/h5/types'
import { api, message } from '../lib/client'
import { money } from '../lib/cart'

type Item = NonNullable<H5Post['attachment']>
type ChoiceItem = Item & { provider?: string; priceCents?: number | null }

const kinds = [
  { id: 'product', label: '挂商品' },
  { id: 'service', label: '挂服务' },
] as const

const value = defineModel<Item | null>()
const open = ref(false)
const term = ref('')
const kind = ref<'product' | 'service'>('product')
const items = ref<ChoiceItem[]>([])
const error = ref('')
const loading = ref(false)
let version = 0

async function search(type = kind.value) {
  kind.value = type
  const request = ++version
  loading.value = true
  error.value = ''
  try {
    if (type === 'service') {
      const result = await api<{ posts: ServicePost[] }>(
        '/h5/catalog/service-posts?page=1&sort=recommended&q=' + encodeURIComponent(term.value.trim()),
      )
      if (request === version) {
        items.value = result.posts.map(p => ({
          id: p.id,
          title: p.title,
          kind: 'article',
          module: 'services',
          provider: p.provider,
          priceCents: p.priceCents,
        }))
      }
    } else {
      const result = await api<{ listings: Array<Item & { provider?: string; priceCents?: number | null }> }>(
        '/h5/catalog?page=1&kind=product&q=' + encodeURIComponent(term.value.trim()),
      )
      if (request === version) {
        items.value = result.listings
      }
    }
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

function pick(item: ChoiceItem | null) {
  value.value = item ? { id: item.id, title: item.title, kind: item.kind, module: item.module } : null
  open.value = false
}
</script>
<template>
  <view class="picker">
    <view class="picker-trigger" @tap="toggle">
      <text class="picker-badge">🛒</text>
      <view class="picker-copy">
        <text class="picker-label">{{ value ? '已挂车 · ' + value.title : '挂车推荐商品或养护服务（选填）' }}</text>
        <text class="picker-sub">{{ value ? (value.kind === 'product' ? '商品链接' : '服务链接') : '读者看笔记可直接点进商品或预约服务' }}</text>
      </view>
      <text class="picker-arrow">{{ open ? '收起' : '选择 ›' }}</text>
    </view>

    <view v-if="open" class="panel">
      <view class="chips">
        <button
          v-for="type in kinds"
          :key="type.id"
          :class="['chip', { active: kind === type.id }]"
          @tap="search(type.id)"
        >
          {{ type.label }}
        </button>
      </view>
      <view class="row">
        <input
          v-model="term"
          class="search-input"
          maxlength="60"
          :placeholder="kind === 'product' ? '搜索线上超市商品名称' : '搜索门店名称或养护服务'"
          @confirm="search()"
        />
        <button class="small search-btn" @tap="search()">搜索</button>
      </view>
      <text v-if="error || loading || !items.length" class="sub">
        {{ error || (loading ? '正在查找…' : '没有匹配的商品或服务') }}
      </text>
      <scroll-view v-else scroll-y class="choices">
        <button v-for="item in items" :key="item.id" class="choice-item" @tap="pick(item)">
          <view class="choice-main">
            <text class="choice-title">{{ item.title }}</text>
            <text v-if="item.provider" class="choice-provider">{{ item.provider }}</text>
          </view>
          <text v-if="item.priceCents != null" class="choice-price">{{ money(item.priceCents) }}</text>
        </button>
      </scroll-view>
      <button v-if="value" class="small remove-btn" @tap="pick(null)">移除已挂车链接</button>
    </view>
  </view>
</template>
<style scoped>
.picker {
  padding: 12px 0;
  border-bottom: 1px solid #f0efe9;
}
.picker-trigger {
  display: flex;
  align-items: center;
  gap: 9px;
}
.picker-badge {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: #fff4df;
  font-size: 14px;
}
.picker-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.picker-label {
  overflow: hidden;
  color: #242b24;
  font-size: 13.5px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.picker-sub {
  color: #888f85;
  font-size: 11px;
}
.picker-arrow {
  flex: none;
  color: #2f6c47;
  font-size: 12px;
  font-weight: 650;
}
.panel {
  display: grid;
  gap: 8px;
  margin-top: 10px;
  padding: 10px;
  border: 1px solid #e7ebe2;
  border-radius: 14px;
  background: #fafbf8;
}
.row {
  display: flex;
  align-items: center;
  gap: 7px;
}
.search-input {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 10px;
  border: 1px solid #dfe5d9;
  border-radius: 9px;
  background: #fff;
  font-size: 13px;
}
.search-btn {
  flex: none;
  margin: 0;
}
.choices {
  max-height: 220px;
}
.choice-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin: 4px 0;
  padding: 8px 10px;
  border: 1px solid #ebeee7;
  border-radius: 10px;
  background: #fff;
  text-align: left;
}
.choice-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.choice-title {
  overflow: hidden;
  color: #232c24;
  font-size: 13px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.choice-provider {
  color: #7d867c;
  font-size: 11px;
}
.choice-price {
  flex: none;
  color: #c24b22;
  font-size: 13px;
  font-weight: 800;
}
.remove-btn {
  justify-self: start;
  color: #a4412e;
}
</style>
