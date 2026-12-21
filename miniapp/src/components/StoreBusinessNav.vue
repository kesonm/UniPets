<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeSections, type StoreSection } from '../../../shared/storefront.mjs'
import UiIcon from './UiIcon.vue'

const props = defineProps<{
  sections: StoreSection[]
  selected?: StoreSection
  counts: Partial<Record<StoreSection, number>>
}>()
const emit = defineEmits<{ select: [section?: StoreSection] }>()
const expanded = ref(false)
const labels: Record<StoreSection, string> = {
  goods: '商品', services: '服务', medical: '医疗', education: '课程', charity: '公益',
  travel: '出行', logistics: '物流', immortality: '纪念', jobs: '招聘', activity: '活动',
}
// Keep a shared category in view even when its last item has just been taken down.
const categories = computed(() => props.selected && !props.sections.includes(props.selected)
  ? [...props.sections, props.selected]
  : props.sections)
const scrollTarget = computed(() => {
  const index = props.selected ? categories.value.indexOf(props.selected) : -1
  return index > 0 ? 'business-' + categories.value[index - 1] : 'business-all'
})
function choose(key?: StoreSection) {
  expanded.value = false
  emit('select', key)
}
</script>
<template>
  <view class="category-bar">
    <scroll-view class="category-scroll" scroll-x :show-scrollbar="false" :scroll-into-view="scrollTarget" scroll-with-animation>
      <view class="category-row" :style="{ width: Math.max(5, categories.length + 1) * 20 + '%' }">
        <button id="business-all" class="tab" :class="{ active: !selected }" @tap="choose()">全部</button>
        <button
          v-for="key in categories" :key="key" :id="'business-' + key"
          class="tab" :class="{ active: selected === key }"
          :aria-label="storeSections[key].label" @tap="choose(key)"
        >{{ labels[key] }}</button>
      </view>
    </scroll-view>
    <button v-if="categories.length > 4" class="toggle" @tap="expanded = !expanded">
      {{ expanded ? '收起' : '分类' }}
      <view :class="{ flip: expanded }"><UiIcon name="down" :size="11" /></view>
    </button>
  </view>
  <view v-if="expanded && categories.length > 4" class="categories">
    <button v-for="key in categories" :key="key" class="category" :class="{ chosen: selected === key }" @tap="choose(key)">
      <text>{{ storeSections[key].label }}</text>
      <text class="count">{{ counts[key] ? counts[key] + ' 项' : '暂无内容' }}</text>
    </button>
  </view>
</template>
<style scoped>
.category-bar, .category-row, .toggle { display: flex; align-items: center }
.category-scroll { min-width: 0; width: 0; flex: 1; white-space: nowrap }
.tab, .toggle, .category {
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: #4d6046;
  font-weight: 500;
  font-size: 14px;
  line-height: 1.4;
  white-space: nowrap;
}
.tab {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 42px;
  line-height: 42px;
}
.active { color: #253f1d; font-weight: 800; font-size: 16px }
.active::before {
  position: absolute;
  content: '';
  width: 20px;
  height: 3px;
  bottom: 1px;
  left: 50%;
  transform: translateX(-50%);
  background: #44713b;
  border-radius: 3px;
}
.toggle {
  flex: none;
  gap: 3px;
  padding: 8px 0 8px 12px;
  font-size: 12px;
  margin-left: 5px;
  box-shadow: -7px 0 9px -9px rgba(53, 78, 44, .6);
}
.flip { transform: rotate(180deg) }
.categories {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  padding: 8px 0 10px;
}
.category { padding: 9px 0; border-radius: 11px; font-weight: 650; background: white; font-size: 13px }
.chosen { background: #deebcf; color: #2e5325 }
.count { display: block; margin-top: 2px; font-size: 11px; color: var(--muted); font-weight: 400 }
</style>
