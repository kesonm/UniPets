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

const rows = computed(() =>
  props.items.map(item => {
    const info = medicalInfo(item)
    const tone = info.session
      ? 'schedule'
      : info.label === '专科门诊'
        ? 'specialty'
        : info.label === '老年照护'
          ? 'senior'
          : 'clinic'
    const feeParts = info.priced && info.fee.startsWith('¥')
      ? { yen: '¥', amount: info.fee.slice(1) }
      : null
    return { id: item.id, title: item.title, provider: item.provider, tone, feeParts, ...info }
  }),
)
</script>

<template>
  <view class="med-directory">
    <view class="med-tabs" role="tablist" aria-label="医疗项目分类">
      <button
        v-for="tab in medicalCategories"
        :id="'medical-tab-' + (tab.id || 'all')"
        :key="tab.label"
        class="med-tab"
        :class="{ selected: category === tab.id }"
        role="tab"
        :aria-selected="category === tab.id"
        hover-class="med-tab-pressed"
        @tap="emit('update:category', tab.id)"
      >
        <text>{{ tab.label }}</text>
      </button>
    </view>

    <view class="med-filters">
      <text class="med-count" aria-live="polite">{{ loading || error ? '' : '已显示 ' + rows.length + ' 个项目' }}</text>
      <view class="med-loc-chip">
        <BrowseLocation placeholder="全国" @change="emit('location-change')" />
      </view>
    </view>

    <LoadState v-if="loading || error" :loading="loading" :error="error" @retry="emit('retry')" />

    <view v-else-if="rows.length" class="med-list">
      <button
        v-for="row in rows"
        :key="row.id"
        class="med-row"
        hover-class="med-pressed"
        @tap="go('directory', { module: 'medical', id: row.id })"
      >
        <view class="med-glyph" :class="'tone-' + row.tone">
          <UiIcon :name="row.icon" :size="22" />
        </view>
        <view class="med-row-copy">
          <text class="med-title">{{ row.title }}</text>
          <view v-if="row.provider || !category" class="med-byline">
            <text v-if="row.provider" class="med-provider">{{ row.provider }}</text>
            <text v-if="!category" class="med-type" :class="'tone-' + row.tone">{{ row.label }}</text>
          </view>
          <view class="med-facts">
            <view v-if="row.region" class="med-region">
              <UiIcon name="post-location" :size="12" />
              <text>{{ row.region }}</text>
            </view>
            <text v-if="row.session" class="med-schedule-pill">{{ row.timetable }}</text>
            <view v-else-if="row.feeParts" class="med-price">
              <text class="med-yen">{{ row.feeParts.yen }}</text>
              <text class="med-amount">{{ row.feeParts.amount }}</text>
            </view>
            <text v-else class="med-consult">{{ row.fee }}</text>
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
.med-directory {
  color: #1c3329;
  padding-bottom: 16px;
}

/* 精致医疗分段胶囊 Tab */
.med-tabs {
  display: flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid #dfece6;
  border-radius: 14px;
  background: #e9f3ee;
}
.med-tab {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 36px;
  margin: 0;
  padding: 4px 2px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: #546d61;
  font-size: 13px;
  font-weight: 550;
  line-height: 1.25;
  white-space: nowrap;
  transition: background-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
}
.med-tab.selected {
  background: #fff;
  color: #146a49;
  font-weight: 750;
  box-shadow: 0 3px 10px -4px rgba(18, 84, 58, 0.22);
}
.med-tab-pressed {
  opacity: 0.78;
}

/* 数量与地区栏 */
.med-filters {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 40px;
  margin: 6px 0 4px;
  padding: 0 2px;
  gap: 8px;
}
.med-count {
  color: #637a6f;
  font-size: 12px;
  font-weight: 500;
}
.med-loc-chip {
  padding: 2px 10px;
  border: 1px solid #d8e8e0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
}

/* 清透圆角卡片列表 */
.med-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.med-row {
  display: flex;
  align-items: flex-start;
  gap: 13px;
  width: 100%;
  margin: 0;
  padding: 14px 14px 13px;
  border: 1px solid rgba(25, 108, 76, 0.08);
  border-radius: 16px;
  background: #fff;
  color: inherit;
  text-align: left;
  font-weight: 400;
  box-shadow: 0 6px 20px -12px rgba(16, 72, 50, 0.16), 0 1px 3px rgba(16, 72, 50, 0.04);
  transition: transform 0.16s ease, background-color 0.16s ease;
}
.med-pressed {
  background: #f5fbf8;
  transform: scale(0.99);
}

/* 正方大圆角医疗图标徽章 */
.med-glyph {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 13px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.med-glyph.tone-clinic {
  background: linear-gradient(145deg, #ebf8f2 0%, #d7f0e4 100%);
  border: 1px solid #cde9dc;
}
.med-glyph.tone-specialty {
  background: linear-gradient(145deg, #eaf5fc 0%, #d5eaf8 100%);
  border: 1px solid #c7e2f4;
}
.med-glyph.tone-schedule {
  background: linear-gradient(145deg, #fef7e8 0%, #f9ead0 100%);
  border: 1px solid #f0ddbc;
}
.med-glyph.tone-senior {
  background: linear-gradient(145deg, #f0f7e9 0%, #e1efd3 100%);
  border: 1px solid #d4e6c2;
}

.med-row-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
}
.med-title {
  display: block;
  color: #152920;
  font-size: 15px;
  font-weight: 750;
  line-height: 1.44;
  overflow-wrap: anywhere;
}
.med-byline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.med-provider {
  color: #466053;
  font-size: 12px;
  font-weight: 600;
}
.med-type {
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.3;
}
.med-type.tone-clinic { background: #e6f5ee; color: #196d4c; }
.med-type.tone-specialty { background: #e3f2fb; color: #1d5f85; }
.med-type.tone-schedule { background: #fbf1df; color: #8b6018; }
.med-type.tone-senior { background: #ecf5e2; color: #456d23; }

.med-facts {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-top: 2px;
  padding-top: 8px;
  border-top: 1px dashed #ebf2ee;
}
.med-region {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #6b8076;
  font-size: 12px;
}
.med-price {
  display: inline-flex;
  align-items: baseline;
  margin-left: auto;
  color: #146f4c;
  font-variant-numeric: tabular-nums;
}
.med-yen {
  font-size: 12px;
  font-weight: 700;
  margin-right: 1px;
}
.med-amount {
  font-size: 18px;
  font-weight: 800;
  line-height: 1;
}
.med-consult {
  margin-left: auto;
  padding: 3px 9px;
  border-radius: 999px;
  background: #edf6f2;
  color: #216b4d;
  font-size: 11px;
  font-weight: 650;
}
.med-schedule-pill {
  margin-left: auto;
  padding: 3px 9px;
  border: 1px solid #f0dec0;
  border-radius: 999px;
  background: #fdf6e9;
  color: #875c15;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.med-empty {
  margin-top: 10px;
  padding: 44px 16px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.85);
  color: #466053;
  font-size: 14px;
  text-align: center;
}
.med-empty-hint {
  display: block;
  margin-top: 6px;
  color: #778c82;
  font-size: 12px;
}
</style>
