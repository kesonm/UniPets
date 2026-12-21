<script setup lang="ts">
import { computed } from 'vue'
import type { ServicePost } from '../../../src/h5/types'
import { serviceCategories } from '../../../shared/h5-discovery.mjs'
import { money } from '../lib/cart'
import { go, servicePostImage } from '../lib/client'
import { compactYuan, promoPriceLabels } from '../lib/promotions'
import StoreLink from './StoreLink.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ post: ServicePost; detail?: boolean }>()
const emit = defineEmits<{ open: []; like: []; comment: [] }>()
const images = computed(() =>
  Array.from({ length: props.post.imageCount || 0 }, (_, index) => servicePostImage(props.post.id, index + 1)),
)
const categoryName = computed(
  () => props.post.categoryLabel || serviceCategories.find(item => item.id === props.post.category)?.label || '其他服务',
)
const distance = computed(() => {
  const value = props.post.distanceMeters
  if (value === undefined) return ''
  if (value === null) return ''
  if (value < 100) return '100m内'
  if (value < 1000) return Math.round(value / 100) * 100 + 'm'
  return (value / 1000).toFixed(value < 10_000 ? 1 : 0) + 'km'
})
const priceDisplay = computed(() => {
  if (props.post.priceCents === null) return ''
  return compactYuan(props.post.priceCents)
})
const originalDisplay = computed(() => {
  if (props.post.priceCents === null || !props.post.originalPriceCents) return ''
  if (props.post.originalPriceCents <= props.post.priceCents) return ''
  return compactYuan(props.post.originalPriceCents)
})
const promoLabel = computed(() =>
  props.post.promotionPlacement ? promoPriceLabels[props.post.promotionPlacement] : '',
)

function preview(current: string) {
  uni.previewImage({ urls: images.value, current })
}

function openStore() {
  if (props.post.storeId) go('storefront', { id: props.post.storeId })
}
</script>

<template>
  <!-- 列表模式：暖阳奶油无边框浮雕卡 -->
  <view v-if="!detail" class="salon-card" @tap="emit('open')">
    <view class="salon-media">
      <image v-if="images.length" class="salon-thumb" :src="images[0]" mode="aspectFill" lazy-load />
      <view v-else class="salon-thumb salon-thumb-empty"><UiIcon name="entry-services" :size="26" /></view>
      <text class="salon-cat-pill">{{ categoryName }}</text>
    </view>

    <view class="salon-body">
      <text class="salon-card-title">{{ [post.provider, post.title].filter(Boolean).join(' · ') }}</text>

      <view class="salon-provider-row">
        <text class="salon-provider" @tap.stop="openStore">{{ post.venue || (post.storeId ? '查看认证门店主页 ›' : '实名认证门店') }}</text>
        <text v-if="distance" class="salon-dist">· {{ distance }}</text>
      </view>

      <view class="salon-card-foot">
        <view v-if="priceDisplay" class="salon-price-wrap">
          <text v-if="promoLabel" :class="['salon-promo-tag', post.promotionPlacement]">{{ promoLabel }}</text>
          <text class="salon-yen">¥</text>
          <text class="salon-price">{{ priceDisplay }}</text>
          <text class="salon-unit"> 起</text>
          <text v-if="originalDisplay" class="salon-orig">¥{{ originalDisplay }}</text>
        </view>
        <text v-else class="salon-inquire">到店详询</text>

        <view class="salon-foot-right">
          <button
            class="salon-like-btn"
            :class="{ liked: Boolean(post.liked) }"
            :aria-label="'点赞 ' + post.likes"
            :aria-pressed="Boolean(post.liked)"
            @tap.stop="emit('like')"
          >
            <text class="salon-heart">{{ post.liked ? '♥' : '♡' }}</text>
            <text v-if="post.likes" class="salon-like-num">{{ post.likes }}</text>
          </button>
          <text class="salon-book-pill">预约</text>
        </view>
      </view>
    </view>
  </view>

  <!-- 详情模式 -->
  <view v-else class="card service-card">
    <view class="spread service-meta">
      <text class="service-category">{{ categoryName }}</text>
      <StoreLink v-if="post.storeId" :store-id="post.storeId" :name="post.provider" />
      <text v-else class="sub">{{ post.provider }}</text>
    </view>
    <text class="heading service-title">{{ post.title }}</text>
    <button v-if="!post.storeId && post.qualificationId" class="text-button" @tap="go('qualification', { id: post.qualificationId })">查看门店主页 ›</button>
    <button v-else-if="post.institutionId && !post.storeId" class="text-button" @tap="go('institution', { id: post.institutionId })">查看门店主页 ›</button>
    <view v-if="images.length" class="service-gallery" :class="{ single: images.length === 1 }">
      <image v-for="(url, index) in images" :key="url" :src="url" mode="aspectFill" :aria-label="'查看第 ' + (index + 1) + ' 张服务配图'" @tap="preview(url)" />
    </view>
    <text class="body">{{ post.description }}</text>
    <view v-if="post.venue || post.priceCents || distance" class="spread service-location">
      <view v-if="post.venue" class="service-address">
        <UiIcon name="location" :size="12" /><text>{{ post.venue }}</text>
      </view>
      <text v-if="distance" class="service-distance">{{ distance }}</text>
      <view v-if="post.priceCents" class="service-price-group">
        <text v-if="promoLabel" :class="['salon-promo-tag', post.promotionPlacement]">{{ promoLabel }}</text>
        <text class="service-price">{{ money(post.priceCents) }}</text>
        <text v-if="originalDisplay" class="salon-orig">¥{{ originalDisplay }}</text>
      </view>
    </view>
    <view class="spread service-footer">
      <view class="row">
        <button class="text-button" :aria-pressed="Boolean(post.liked)" @tap="emit('like')">
          <UiIcon :name="post.liked ? 'star-active' : 'star'" :size="15" />{{ post.liked ? '已赞' : '点赞' }} {{ post.likes }}
        </button>
        <button class="text-button" @tap="emit('comment')">
          <UiIcon name="post-author" :size="14" />评论 {{ post.commentCount }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.salon-card {
  display: flex;
  align-items: stretch;
  gap: 13px;
  padding: 12px;
  border-radius: 18px;
  background: #fff;
  box-shadow: 0 8px 24px -12px rgba(96, 68, 36, 0.14), 0 2px 6px -2px rgba(96, 68, 36, 0.05);
}
.salon-media {
  position: relative;
  flex: none;
  width: 108px;
  height: 108px;
  overflow: hidden;
  border-radius: 14px;
  background: #f5efe5;
}
.salon-thumb {
  display: block;
  width: 100%;
  height: 100%;
}
.salon-thumb-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.salon-cat-pill {
  position: absolute;
  top: 7px;
  left: 7px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 252, 247, 0.9);
  color: #6b4b26;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.35;
}

.salon-body {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
  padding: 2px 0;
}
.salon-card-title {
  display: -webkit-box;
  overflow: hidden;
  color: #291e14;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.4;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.salon-provider-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.salon-provider {
  overflow: hidden;
  color: #8f7e6c;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.salon-dist {
  flex: none;
  color: #a69583;
  font-size: 11px;
}

.salon-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 4px;
}
.salon-price-wrap {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 3px;
  color: #a8681f;
  font-variant-numeric: tabular-nums;
}
.salon-promo-tag {
  padding: 1px 5px;
  border-radius: 4px;
  background: linear-gradient(135deg, #ea5d2a 0%, #c63816 100%);
  color: #fff;
  font-size: 9.5px;
  font-weight: 800;
  line-height: 14px;
  align-self: center;
}
.salon-promo-tag.hot {
  background: linear-gradient(135deg, #258057 0%, #175c3e 100%);
}
.salon-orig {
  margin-left: 2px;
  color: #a49889;
  font-size: 11px;
  font-weight: 500;
  text-decoration: line-through;
}
.service-price-group {
  display: flex;
  align-items: baseline;
  gap: 5px;
}
.salon-yen {
  font-size: 12px;
  font-weight: 700;
}
.salon-price {
  font-size: 19px;
  font-weight: 800;
  line-height: 1;
}
.salon-unit {
  margin-left: 1px;
  color: #9c8a77;
  font-size: 10px;
  font-weight: 500;
}
.salon-inquire {
  color: #8f724d;
  font-size: 12px;
  font-weight: 650;
}

.salon-foot-right {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}
.salon-like-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 28px;
  margin: 0;
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: #a49382;
  font-size: 12px;
}
.salon-like-btn.liked {
  color: #c9584a;
}
.salon-heart {
  font-size: 15px;
  line-height: 1;
}
.salon-like-num {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.salon-book-pill {
  padding: 5px 13px;
  border-radius: 999px;
  background: linear-gradient(135deg, #d89b48 0%, #bd7b27 100%);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.service-card { overflow: hidden; }
.service-meta { justify-content: flex-start; gap: 7px; }
.service-category {
  display: block;
  padding: 3px 7px;
  border-radius: 6px;
  color: #6b4e14;
  background: #fff3cb;
  font-size: 11px;
  font-weight: 700;
}
.service-title { margin: 9px 0 0; }
.service-gallery { margin-top: 9px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.service-gallery image { display: block; width: 100%; height: 100px; border-radius: 9px; background: var(--canvas); }
.service-gallery.single { grid-template-columns: 1fr; }
.service-gallery.single image { height: min(72vw, 320px); }
.service-location { margin-top: 9px; gap: 8px; flex-wrap: wrap; }
.service-address { display: flex; align-items: baseline; gap: 5px; flex: 1; min-width: 0; font-size: 12px; color: var(--muted); }
.service-price { color: #a8681f; font-size: 15px; font-weight: 800; }
.service-distance { color: var(--muted); font-size: 12px; }
.service-footer { padding-top: 7px; margin-top: 8px; border-top: 1px solid var(--border); }
</style>
