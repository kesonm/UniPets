<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StoreContent } from '../../../src/h5/types'
import { storeSections } from '../../../shared/storefront.mjs'
import { isStoreSection, openStorePost, storePostImage, storePostLines } from '../lib/store-publication'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ item: StoreContent; tile?: boolean; featured?: boolean }>()
const copy = computed(() => storePostLines(props.item))
const image = computed(() => storePostImage(props.item))
const failed = ref(false)
watch(image, () => {
  failed.value = false
})
const icon = computed(() =>
  isStoreSection(props.item.section)
    ? storeSections[props.item.section].icon
    : props.item.kind === 'story'
      ? 'entry-stories'
      : 'entry-friends',
)
</script>
<template>
  <button class="post-card" :class="{ tile, featured }" :aria-label="item.title" @tap="openStorePost(item)">
    <image
      v-if="image && !failed"
      class="photo"
      :src="image"
      mode="aspectFill"
      lazy-load
      @error="failed = true"
    />
    <view v-else-if="tile || featured" class="photo blank"><UiIcon :name="icon" :size="24" /></view>
    <view class="copy">
      <text class="title">{{ copy.title }}</text>
      <text class="meta">{{ copy.meta }}</text>
      <text v-if="copy.emphasis" class="value">{{ copy.emphasis }}</text>
    </view>
    <UiIcon v-if="!tile" name="right" :size="11" />
  </button>
</template>
<style scoped>
.post-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: #fff;
  text-align: left;
  line-height: 1.45;
  box-sizing: border-box;
}
.photo {
  display: block;
  flex: none;
  width: 68px;
  height: 68px;
  border-radius: 9px;
  background: var(--accent-wash);
}
.blank {
  display: flex;
  align-items: center;
  justify-content: center;
}
.copy {
  flex: 1;
  min-width: 0;
}
.title,
.meta,
.value {
  display: block;
}
.title {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.meta {
  margin-top: 4px;
  font-size: 12px;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.value {
  margin-top: 5px;
  font-size: 14px;
  font-weight: 700;
  color: var(--accent-ink);
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  padding: 0;
  overflow: hidden;
  height: 100%;
}
.tile .photo {
  width: 100%;
  height: 128px;
  border-radius: 0;
}
.tile .copy {
  padding: 9px 10px 11px;
}
.tile .title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 14px;
}
.featured .photo {
  width: 87px;
  height: 80px;
}
</style>
