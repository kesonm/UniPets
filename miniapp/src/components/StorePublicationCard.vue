<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StoreContent } from '../../../src/h5/types'
import { storeSections } from '../../../shared/storefront.mjs'
import { isStoreSection, openStorePost, storePostImage, storePostLines } from '../lib/store-publication'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ item: StoreContent; tile?: boolean; featured?: boolean; shop?: boolean }>()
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
const channel = computed(() => isStoreSection(props.item.section) ? storeSections[props.item.section].label : '门店动态')
const isPrice = computed(() => copy.value.emphasis?.startsWith('¥'))
const compact = computed(() => isPrice.value && (props.item.kind === 'product' || props.item.kind === 'service'))
const hasPhoto = computed(() => !!image.value && !failed.value)
</script>
<template>
  <button v-if="featured" class="feature" :aria-label="'本店推荐，' + item.title" @tap="openStorePost(item)">
    <image v-if="hasPhoto" class="feature-photo" mode="aspectFill" :src="image" @error="failed = true" />
    <view v-else class="feature-photo placeholder"><UiIcon :name="icon" :size="48" /></view>
    <view class="feature-fade"/>
    <view class="feature-copy">
      <view class="kicker"><UiIcon name="star-active" :size="12" /> 本店推荐</view>
      <text class="feature-title">{{ copy.title }}</text>
      <text class="feature-meta">{{ copy.emphasis || copy.meta }}</text>
      <view class="feature-action">查看详情 <UiIcon name="right-light" :size="10" /></view>
    </view>
  </button>
  <button v-else class="post-card" :class="{ tile, shop }" :aria-label="item.title" @tap="openStorePost(item)">
    <image
      v-if="hasPhoto"
      class="photo"
      :src="image"
      mode="aspectFill"
      lazy-load
      @error="failed = true"
    />
    <view v-else-if="tile" class="photo blank">
      <UiIcon :name="icon" :size="30" />
      <text v-if="shop">{{ channel }}</text>
    </view>
    <view class="copy">
      <text class="post-title">{{ copy.title }}</text>
      <view v-if="shop" class="product-line" :class="{ compact }">
        <text class="category-label">{{ copy.meta }}</text>
        <text v-if="copy.emphasis" class="price" :class="{ amount: isPrice }">
          <text v-if="isPrice" class="currency">¥</text>{{ isPrice ? copy.emphasis.slice(1) : copy.emphasis }}
        </text>
      </view>
      <template v-else>
        <text class="meta">{{ copy.meta }}</text>
        <text v-if="copy.emphasis" class="value">{{ copy.emphasis }}</text>
      </template>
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
.post-title,
.meta,
.value {
  display: block;
}
.post-title {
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
.tile .post-title, .feature-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 14px;
}
.feature {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  margin: 0;
  padding: 0;
  min-height: 160px;
  border: 0;
  border-radius: 18px;
  text-align: left;
  overflow: hidden;
  background: #fff2d9;
}
.feature-photo {
  position: absolute;
  top: 0;
  right: 0;
  width: 54%;
  height: 100%;
}
.placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at 58% 50%, #fff9eb 0%, #fff9eb 34%, #f6dba8 35%, #ffe9c2 70%);
}
.feature-fade {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, #fff4de 0%, #fff4de 44%, rgba(255,244,222,.9) 49%, rgba(255,244,222,0) 68%);
}
.feature-copy {
  position: relative;
  width: 57%;
  padding: 15px 0 15px 16px;
}
.kicker, .feature-action { display: flex; align-items: center; gap: 5px }
.kicker { font-weight: 700; font-size: 11px; letter-spacing: 1px; color: #875825 }
.feature-title {
  margin: 6px 0 4px;
  font-size: 18px;
  line-height: 1.32;
  font-weight: 800;
  color: #362f1d;
  overflow-wrap: anywhere;
}
.feature-title, .shop .post-title { text-wrap: balance }
.feature-meta, .category-label, .price {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.feature-meta { font-size: 13px; color: #a4461e; font-weight: 700 }
.feature-action {
  margin-top: 10px;
  display: inline-flex;
  font-size: 11px;
  background: #3e4c2d;
  color: #fff;
  border-radius: 16px;
  padding: 6px 12px;
}
.shop {
  border: none;
  border-radius: 0;
}
.shop .photo {
  margin: 0;
  height: 40vw;
  max-height: 250px;
  background: #e9efdf;
}
.shop .blank {
  flex-direction: column;
  gap: 8px;
  color: #667c58;
  font-size: 12px;
  font-weight: 500;
  background: linear-gradient(135deg, #e1ebd5, #f5f2e3);
}
.shop .copy { display: flex; flex-direction: column; padding: 9px 10px 11px }
.shop .post-title { font-size: 14px; font-weight: 650; line-height: 1.42 }
.product-line { margin-top: auto; padding-top: 8px }
.compact { display: flex; flex-direction: row-reverse; align-items: baseline; justify-content: space-between; gap: 5px }
.compact .price { flex: none; margin-top: 0; max-width: 100% }
.category-label { color: #70796b; font-size: 11px; font-weight: 450 }
.price { margin-top: 5px; color: #365b32; font-weight: 700; font-size: 14px }
.amount { color: #c54c23; font-weight: 800; font-size: 18px; line-height: 1.2 }
.currency { margin-right: 1px; font-size: 12px }
@media (max-width: 345px) {
  .feature-title { font-size: 16px }
  .feature-copy { padding-left: 13px }
  .shop .post-title { font-size: 13px }
}
</style>
