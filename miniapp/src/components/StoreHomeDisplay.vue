<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { qualifiedStoreSections, storeSections, type StoreSection } from '../../../shared/storefront.mjs'
import type { StoreOverview } from '../../../src/h5/types'
import { api, toast } from '../lib/client'
import { submitAction } from '../lib/page'
import UiIcon from './UiIcon.vue'
const props = defineProps<{ overview: StoreOverview }>()
const emit = defineEmits<{ saved: []; choose: []; unpin: [] }>()
const allowed = computed(() => qualifiedStoreSections(props.overview.store.qualifications || []))
const selected = ref<StoreSection[]>([])
watch(
  () => [props.overview.store.id, props.overview.configuredSections.join(), allowed.value.join()],
  () => {
    selected.value = props.overview.configuredSections.filter((key) => allowed.value.includes(key))
  },
  { immediate: true },
)
const { run, busy, error } = submitAction()
function toggle(key: StoreSection) {
  if (selected.value.includes(key)) selected.value = selected.value.filter((s) => s !== key)
  else if (selected.value.length < 3) selected.value = [...selected.value, key]
  else toast('最多选择三个入口')
}
function save() {
  void run(async () => {
    await api('/h5/catalog/storefront/' + props.overview.store.id + '/display', 'PUT', {
      quickSections: selected.value,
    })
    toast('首页入口已保存')
    emit('saved')
  })
}
</script>
<template>
  <view class="panel"
    ><text class="heading">首页常用入口</text>
    <text class="hint">按点击顺序排列，最多三个。剩余位置按有内容的栏目自动补齐。</text>
    <view class="options"
      ><button
        v-for="key in allowed"
        :key="key"
        :disabled="busy"
        :class="{ chosen: selected.includes(key) }"
        @tap="toggle(key)"
      >
        <text class="order">{{ selected.includes(key) ? selected.indexOf(key) + 1 : '·' }}</text
        >{{ storeSections[key].label }}
      </button></view
    >
    <text v-if="!allowed.length" class="hint">取得业务资质后即可设置对应入口。</text>
    <text v-if="error" class="error">{{ error }}</text>
    <button
      v-if="allowed.length || overview.configuredSections.length"
      class="primary save"
      :loading="busy"
      :disabled="busy"
      @tap="save"
    >
      保存入口
    </button>
  </view>
  <view class="panel"
    ><text class="heading">门店推荐</text>
    <text class="hint">{{
      overview.pinned ? '当前推荐 · ' + overview.featured?.title : '目前自动展示常用业务中的最新内容。'
    }}</text>
    <view class="buttons"
      ><button @tap="emit('choose')">从已发布内容中选择<UiIcon name="right" :size="12" /></button>
      <button v-if="overview.pinned" @tap="emit('unpin')">恢复自动推荐</button></view
    >
  </view>
</template>
<style scoped>
.panel {
  padding: 16px;
  margin-bottom: 12px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 16px;
}
.heading,
.hint {
  display: block;
}
.hint {
  font-size: 13px;
  line-height: 1.6;
  color: var(--muted);
  margin: 6px 0 12px;
}
.options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.options button,
.buttons button {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  min-height: 38px;
  padding: 7px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fff;
  font-size: 13px;
  text-align: left;
}
.options .chosen {
  background: var(--accent-wash);
  color: var(--accent-ink);
  border-color: var(--accent-edge);
}
.order {
  width: 16px;
  text-align: center;
  font-weight: 750;
}
.save {
  margin: 14px 0 0 auto;
}
.buttons {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
