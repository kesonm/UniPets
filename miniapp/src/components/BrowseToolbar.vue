<script setup lang="ts">
import { computed } from 'vue'
import { go } from '../lib/client'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ modelValue?: string; placeholder?: string; title?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string]; search: [] }>()
const input = computed({
  get: () => props.modelValue ?? '',
  set: value => emit('update:modelValue', value),
})

function back() {
  uni.navigateBack({ fail: () => go('home') })
}

function clear() {
  input.value = ''
  emit('search')
}
</script>

<template>
  <view :class="['browse-toolbar', placeholder ? 'tab-leading' : 'title-mode']">
    <view class="browse-back" hover-class="browse-back-pressed" aria-label="返回" @tap="back">
      <view class="browse-back-chevron" />
    </view>
    <view v-if="placeholder" class="browse-search">
      <UiIcon name="search" :size="14" />
      <input
        v-model="input"
        class="browse-search-input"
        :always-embed="true"
        maxlength="60"
        :placeholder="placeholder"
        placeholder-style="color: #a39c90;"
        :aria-label="placeholder"
        confirm-type="search"
        @confirm="emit('search')"
      />
      <view v-if="input" class="browse-search-clear" aria-label="清空搜索" @tap="clear">
        <text class="browse-clear-glyph">×</text>
      </view>
      <view class="browse-search-submit" hover-class="browse-search-submit-pressed" @tap="emit('search')">
        <text>搜索</text>
      </view>
    </view>
    <text v-else class="browse-title">{{ title }}</text>
  </view>
</template>

<style scoped>
.browse-toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  margin-bottom: 8px;
}
.browse-toolbar.title-mode {
  position: relative;
  min-height: var(--tab-row-height, 40px);
}
.browse-back {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 30px;
  height: 34px;
  margin-left: -4px;
}
.browse-back-pressed { opacity: 0.55; }
.browse-back-chevron {
  width: 10px;
  height: 10px;
  margin-left: 4px;
  border-left: 2px solid var(--ink);
  border-bottom: 2px solid var(--ink);
  transform: rotate(45deg);
}
.browse-search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 34px;
  padding: 0 3px 0 11px;
  border: 1px solid var(--browse-search-border, var(--border));
  border-radius: 999px;
  background: var(--browse-search-bg, #ffffff);
  box-shadow: 0 1px 4px rgba(38, 51, 36, 0.04);
}
.browse-search-input {
  flex: 1;
  width: 0;
  min-width: 0;
  height: 32px;
  min-height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
}
.browse-search-clear {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--accent-soft);
}
.browse-clear-glyph {
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}
.browse-search-submit {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--browse-search-button, var(--accent-strong));
  color: var(--browse-search-ink, var(--paper));
  font-size: 12px;
  font-weight: 750;
  line-height: 1;
}
.browse-search-submit-pressed { opacity: 0.8; }
.browse-title {
  position: absolute;
  left: 0;
  right: 0;
  padding: 0 84px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink);
  font-size: 16px;
  font-weight: 800;
  text-align: center;
  pointer-events: none;
}
</style>
