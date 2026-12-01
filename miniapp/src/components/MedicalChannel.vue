<script setup lang="ts">
import { computed } from 'vue'
import type { Listing } from '../../../src/h5/business'
import { go } from '../lib/client'
import { medicalCategories, medicalInfo } from '../lib/medical'
import BrowseLocation from './BrowseLocation.vue'
import LoadState from './LoadState.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ items: Listing[]; category: string; query: string; loading: boolean; error: string }>()
const emit = defineEmits<{
  'update:category': [value: string]
  'location-change': []
  retry: []
}>()
const rows = computed(() => props.items.map(item => ({ id: item.id, title: item.title, provider: item.provider, ...medicalInfo(item) })))
</script>

<template>
  <view class="med-directory">
    <view class="med-tabs" role="tablist" aria-label="医疗项目分类">
      <button v-for="tab in medicalCategories" :id="'medical-tab-' + (tab.id || 'all')" :key="tab.label"
        class="med-tab" :class="{ selected: category === tab.id }" role="tab" :aria-selected="category === tab.id"
        hover-class="med-pressed" @tap="emit('update:category', tab.id)">
        <text>{{ tab.label }}</text>
        <view v-if="category === tab.id" class="med-indicator" />
      </button>
    </view>
    <view class="med-filters">
      <text class="med-count" aria-live="polite">{{ loading || error ? '' : '已显示 ' + rows.length + ' 个项目' }}</text>
      <BrowseLocation placeholder="全国" @change="emit('location-change')" />
    </view>
    <LoadState v-if="loading || error" :loading="loading" :error="error" @retry="emit('retry')" />
    <view v-else-if="rows.length" class="med-list">
      <button v-for="row in rows" :key="row.id" class="med-row" hover-class="med-pressed"
        @tap="go('directory', { module: 'medical', id: row.id })">
        <view class="med-glyph" :class="{ schedule: row.session }"><UiIcon :name="row.icon" :size="22" /></view>
        <view class="med-row-copy">
          <text class="med-title">{{ row.title }}</text>
          <view v-if="row.provider || !category" class="med-byline">
            <text v-if="row.provider">{{ row.provider }}</text>
            <text v-if="!category" class="med-type">{{ row.label }}</text>
          </view>
          <view class="med-facts">
            <view v-if="row.region" class="med-region"><UiIcon name="post-location" :size="12" /><text>{{ row.region }}</text></view>
            <text class="med-value" :class="{ words: row.session || !row.priced, schedule: row.session }">{{ row.session ? row.timetable : row.fee }}</text>
          </view>
        </view>
      </button>
    </view>
    <view v-else class="med-empty">
      <text>{{ query ? '没有找到相关医疗项目' : '当前范围暂无医疗项目' }}</text>
      <text class="med-empty-hint">{{ query ? '可以换个关键词，或试试其他分类和地区。' : '可以切换分类或地区再看看。' }}</text>
    </view>
  </view>
</template>

<style scoped>
.med-directory { color: #203a30; }
.med-tabs { display: flex; border-bottom: 1px solid #dfe8e2; }
.med-tab {
  position: relative; display: flex; flex: 1; align-items: center; justify-content: center;
  min-width: 0; min-height: 44px; padding: 2px; border: 0; border-radius: 0;
  background: transparent; color: #52665b; font-size: 14px; font-weight: 500; white-space: nowrap;
}
.med-tab.selected { color: #186346; font-weight: 750; }
.med-indicator { position: absolute; bottom: 0; width: 24px; height: 3px; border-radius: 3px; background: #237653; }
.med-filters { display: flex; align-items: center; justify-content: space-between; min-height: 41px; gap: 8px; }
.med-count { color: #627468; font-size: 12px; }
.med-row {
  display: flex; align-items: flex-start; gap: 11px; width: 100%; margin: 0; padding: 15px 11px 15px 1px;
  border: 0; border-radius: 0; background: transparent; color: inherit; text-align: left; font-weight: 400;
}
.med-row + .med-row { border-top: 1px solid #e4ebe6; }
.med-pressed { background: #f1f7f3; }
.med-glyph { display: flex; flex: none; align-items: center; justify-content: center; width: 38px; height: 42px; border-radius: 11px; background: #e8f3ec; }
.med-glyph.schedule { background: #f6f0e4; }
.med-row-copy { flex: 1; min-width: 0; }
.med-title { display: block; color: #1a2d24; font-size: 16px; font-weight: 700; line-height: 1.45; overflow-wrap: anywhere; }
.med-byline { display: flex; align-items: baseline; flex-wrap: wrap; gap: 3px 8px; margin-top: 4px; font-size: 13px; color: #40594c; }
.med-type { font-size: 11px; color: #627468; }
.med-facts { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin-top: 4px; }
.med-region { display: flex; align-items: center; gap: 4px; color: #627468; font-size: 12px; }
.med-value { margin-left: auto; color: #186346; text-align: right; font-size: 17px; font-weight: 750; font-variant-numeric: tabular-nums; }
.med-value.words { font-size: 13px; font-weight: 600; }
.med-value.schedule { color: #735929; }
.med-empty { padding: 38px 8px; text-align: center; font-size: 15px; }
.med-empty-hint { display: block; margin-top: 6px; font-size: 12px; color: #627468; }
</style>
