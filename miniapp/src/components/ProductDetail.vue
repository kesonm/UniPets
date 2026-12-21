<script setup lang="ts">
import ContentReport from './ContentReport.vue'
import { showReviewResult, type SubmissionResult } from '../lib/community-feedback'
import { computed, ref, watch } from 'vue'
import type {
  Listing,
  ProductReview,
  ProductReviewRating,
  ProductReviewScores,
  ProductReviewSummary,
  ProductSku,
} from '../../../src/h5/business'
import { addProduct, cart, money } from '../lib/cart'
import { api, confirm, go, message, productImage, productSkuImage, toast, user } from '../lib/client'
import { submitAction } from '../lib/page'
import { compactYuan, discountFoldText, promoPriceLabels, saveAmountText } from '../lib/promotions'
import LoginCard from './LoginCard.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ item: Listing }>()

const activeSlide = ref(0)
const selectedSkuId = ref('')
const reviewFilter = ref<'all' | ProductReviewRating>('all')
const reviews = ref<ProductReview[]>([])
const reviewSummary = ref<ProductReviewSummary>({
  total: 0,
  good: 0,
  bad: 0,
  goodRate: null,
})
const reviewsLoading = ref(false)
const reviewsHasMore = ref(false)
const reviewPage = ref(1)
const reviewComposerOpen = ref(false)
const reviewRating = ref<ProductReviewRating>('good')
const scoreAxes = [
  {key:'quality',label:'商品质量'}, {key:'accuracy',label:'描述相符'}, {key:'packaging',label:'包装'},
  {key:'fulfillment',label:'履约'}, {key:'value',label:'性价比'},
] as const
const emptyScores = ():ProductReviewScores => ({quality:0,accuracy:0,packaging:0,fulfillment:0,value:0})
const reviewScores = ref(emptyScores())
const allScored = computed(() => scoreAxes.every(axis=>reviewScores.value[axis.key]>0))
const reviewContent = ref('')
const loginPromptOpen = ref(false)

let reviewSeq = 0

const normalizedSkus = computed<ProductSku[]>(() => {
  if (props.item.skus?.length) return props.item.skus
  if (props.item.priceCents !== null) {
    return [
      {
        id: '',
        name: '标准规格',
        priceCents: props.item.priceCents,
        stock: props.item.stock ?? 0,
        position: 1,
      },
    ]
  }
  return []
})

const selectedSku = computed<ProductSku | undefined>(() => {
  const list = normalizedSkus.value
  if (!list.length) return undefined
  return list.find(s => s.id === selectedSkuId.value) ?? list.find(s => s.stock > 0) ?? list[0]
})

const displayPriceCents = computed(() => selectedSku.value?.priceCents ?? props.item.priceCents ?? 0)
const displayOriginalCents = computed(() => {
  const skuOrig = selectedSku.value?.originalPriceCents ?? null
  if (skuOrig != null && skuOrig > displayPriceCents.value) return skuOrig
  const itemOrig = props.item.originalPriceCents ?? null
  if (itemOrig != null && itemOrig > displayPriceCents.value && (normalizedSkus.value.length <= 1 || displayPriceCents.value === props.item.priceCents)) {
    return itemOrig
  }
  return null
})
const promoTagLabel = computed(() => {
  if (props.item.promotionPlacement) return promoPriceLabels[props.item.promotionPlacement]
  return displayOriginalCents.value ? '优惠价' : ''
})
const discountBadge = computed(() =>
  discountFoldText(displayPriceCents.value, displayOriginalCents.value) || saveAmountText(displayPriceCents.value, displayOriginalCents.value),
)
const displayStock = computed(() => selectedSku.value?.stock ?? props.item.stock ?? 0)
const salesCount = computed(() => Number(props.item.salesCount ?? 0))

const priceRangeLabel = computed(() => {
  const list = normalizedSkus.value
  if (list.length <= 1) return ''
  const prices = list.map(s => s.priceCents)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  if (min === max) return ''
  return `${money(min)} - ${money(max)}`
})

const mainImages = computed(() => {
  const count = props.item.mainImageCount ?? (props.item.hasCover ? 1 : 0)
  return Array.from({ length: Math.min(5, Math.max(0, count)) }, (_, idx) =>
    productImage(props.item.id, 'main', idx + 1),
  )
})

const detailImages = computed(() => {
  const count = props.item.detailImageCount ?? 0
  return Array.from({ length: Math.min(10, Math.max(0, count)) }, (_, idx) =>
    productImage(props.item.id, 'detail', idx + 1),
  )
})

const cartCount = computed(() => cart.value.items.reduce((sum, line) => sum + line.quantity, 0))

async function loadReviews(page = 1, append = false) {
  const seq = ++reviewSeq
  reviewsLoading.value = true
  try {
    const ratingParam = reviewFilter.value === 'all' ? '' : `&rating=${reviewFilter.value}`
    const result = await api<{
      reviews: ProductReview[]
      summary: ProductReviewSummary
      hasMore: boolean
    }>(`/h5/catalog/${encodeURIComponent(props.item.id)}/reviews?page=${page}${ratingParam}`)
    if (seq !== reviewSeq) return
    reviews.value = append ? [...reviews.value, ...result.reviews] : result.reviews
    reviewSummary.value = result.summary
    reviewsHasMore.value = result.hasMore
    reviewPage.value = page
  } catch {
    if (seq === reviewSeq && !append) reviews.value = []
  } finally {
    if (seq === reviewSeq) reviewsLoading.value = false
  }
}

watch(
  () => props.item.id,
  () => {
    activeSlide.value = 0
    const list = normalizedSkus.value
    const preferred = list.find(s => s.stock > 0) ?? list[0]
    selectedSkuId.value = preferred?.id ?? ''
    if (props.item.reviewSummary) {
      reviewSummary.value = { ...props.item.reviewSummary }
    }
    reviewFilter.value = 'all'
    reviewComposerOpen.value = false
    reviewScores.value = emptyScores()
    reviewContent.value = ''
    void loadReviews(1, false)
  },
  { immediate: true },
)

watch(reviewFilter, () => {
  void loadReviews(1, false)
})

const { run, busy, error: actionError } = submitAction()

function onSwiperChange(e: { detail: { current: number } }) {
  activeSlide.value = e.detail.current
}

function previewMain(index: number) {
  if (!mainImages.value.length) return
  uni.previewImage({ urls: mainImages.value, current: mainImages.value[index] || mainImages.value[0] })
}

function previewDetail(index: number) {
  if (!detailImages.value.length) return
  uni.previewImage({ urls: detailImages.value, current: detailImages.value[index] || detailImages.value[0] })
}

function previewSkuPhoto(sku: ProductSku) {
  if (!sku.id || !sku.hasImage) return
  const src = productSkuImage(props.item.id, sku.id)
  uni.previewImage({ urls: [src], current: src })
}

function selectSku(sku: ProductSku) {
  if (sku.stock <= 0) return
  selectedSkuId.value = sku.id
}

function handleAddToCart(goOrdersAfter = false) {
  if (!user.value) {
    loginPromptOpen.value = true
    toast('请先登录后再选购')
    return
  }
  const sku = selectedSku.value
  if (sku && sku.stock <= 0) {
    toast('所选规格暂时缺货')
    return
  }
  return run(async () => {
    addProduct(props.item, sku?.id ? sku : undefined)
    toast(goOrdersAfter ? '已加入购物车，正在前往结算' : '已加入购物车')
    if (goOrdersAfter) go('orders')
  })
}

function toggleReviewComposer() {
  if (!user.value) {
    loginPromptOpen.value = true
    toast('请先登录后发表评价')
    return
  }
  reviewComposerOpen.value = !reviewComposerOpen.value
}

function submitReview() {
  if (!allScored.value) {
    toast('请完成五项商品评分')
    return
  }
  if (!reviewContent.value.trim()) {
    toast('请填写评价内容')
    return
  }
  return run(async () => {
    const res = await api<SubmissionResult & { review: ProductReview | null; summary: ProductReviewSummary }>(
      `/h5/catalog/${encodeURIComponent(props.item.id)}/reviews`,
      'POST',
      {
        rating: reviewRating.value,
        scores:{...reviewScores.value},
        content: reviewContent.value.trim(),
        skuName: selectedSku.value?.name || null,
      },
    )
    reviewSummary.value = res.summary
    reviewContent.value = ''
    reviewScores.value = emptyScores()
    reviewComposerOpen.value = false
    if (!showReviewResult(res)) toast(reviewRating.value === 'good' ? '好评已发布' : '差评已发布')
    await loadReviews(1, false)
  })
}

function removeReview(review: ProductReview) {
  void run(async () => {
    const ok = await confirm('删除评价', '确认删除这条商品评价？')
    if (!ok) return
    try {
      const res = await api<{ summary: ProductReviewSummary }>(
        `/h5/catalog/${encodeURIComponent(props.item.id)}/reviews/${encodeURIComponent(review.id)}`,
        'DELETE',
      )
      reviewSummary.value = res.summary
      reviews.value = reviews.value.filter(r => r.id !== review.id)
      toast('评价已删除')
    } catch (cause) {
      toast(message(cause))
    }
  })
}

function formatReviewDate(iso: string) {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
</script>

<template>
  <view class="pd-root">
    <!-- 1. 主图轮播（1-5 张） -->
    <view class="pd-gallery">
      <swiper
        v-if="mainImages.length"
        class="pd-swiper"
        :current="activeSlide"
        :circular="mainImages.length > 1"
        @change="onSwiperChange"
      >
        <swiper-item v-for="(src, idx) in mainImages" :key="src">
          <image class="pd-swiper-img" :src="src" mode="aspectFill" @tap="previewMain(idx)" />
        </swiper-item>
      </swiper>
      <view v-else class="pd-gallery-empty">
        <UiIcon name="entry-shop" :size="44" />
        <text class="sub">暂无商品主图</text>
      </view>
      <view v-if="mainImages.length" class="pd-slide-pill">
        {{ activeSlide + 1 }} / {{ mainImages.length }}
      </view>
    </view>

    <view class="pd-body">
      <!-- 2. 价格、销量与标题卡片 -->
      <view class="pd-card pd-hero-card">
        <view class="pd-price-row">
          <view class="pd-price-main">
            <text v-if="promoTagLabel" :class="['pd-promo-pill', item.promotionPlacement || 'deal']">{{ promoTagLabel }}</text>
            <text class="pd-currency">¥</text>
            <text class="pd-price-val">{{ compactYuan(displayPriceCents) }}</text>
            <text v-if="displayOriginalCents" class="pd-price-orig">¥{{ compactYuan(displayOriginalCents) }}</text>
            <text v-if="discountBadge" class="pd-discount-pill">{{ discountBadge }}</text>
            <text v-else-if="priceRangeLabel" class="pd-price-range">（{{ priceRangeLabel }}）</text>
          </view>
          <view class="pd-stats-row">
            <text class="pd-stat-pill">已售 {{ salesCount }}</text>
            <ContentReport v-if="item.storeId" kind="catalog" :source-id="item.id" />
            <text v-if="reviewSummary.goodRate !== null" class="pd-stat-pill good">
              好评 {{ reviewSummary.goodRate }}%
            </text>
          </view>
        </view>

        <text class="pd-title">{{ item.title }}</text>

        <button
          v-if="item.storeId"
          class="pd-store-bar"
          @tap="go('storefront', { id: item.storeId })"
        >
          <view class="pd-store-icon"><UiIcon name="entry-shop" :size="15" /></view>
          <text class="pd-store-name">{{ item.provider }}</text>
          <text class="pd-store-go">进店逛逛</text>
          <UiIcon name="right" :size="11" />
        </button>
        <text v-else-if="item.provider" class="pd-provider-sub">{{ item.provider }}</text>
      </view>

      <!-- 3. SKU 规格选择卡片 -->
      <view v-if="normalizedSkus.length" class="pd-card pd-sku-card">
        <view class="pd-card-head">
          <text class="pd-section-title">选择规格</text>
          <text :class="['pd-stock-text', { out: displayStock <= 0 }]">
            {{ displayStock > 0 ? `库存 ${displayStock} 件` : '当前规格缺货' }}
          </text>
        </view>
        <view v-if="selectedSku?.id && selectedSku.hasImage" class="pd-selected-sku-banner">
          <image
            class="pd-selected-sku-img"
            :src="productSkuImage(item.id, selectedSku.id)"
            mode="aspectFill"
            @tap="previewSkuPhoto(selectedSku)"
          />
          <view class="pd-selected-sku-info">
            <text class="pd-selected-sku-name">{{ selectedSku.name }}</text>
            <text class="pd-selected-sku-price">{{ money(selectedSku.priceCents) }}</text>
          </view>
          <text class="pd-selected-sku-zoom" @tap="previewSkuPhoto(selectedSku)">查看大图</text>
        </view>
        <view class="pd-sku-grid">
          <button
            v-for="sku in normalizedSkus"
            :key="sku.id || sku.name"
            :id="'pd-sku-' + (sku.id || sku.position)"
            :class="[
              'pd-sku-chip',
              {
                active: selectedSku?.id === sku.id && selectedSku?.name === sku.name,
                soldout: sku.stock <= 0,
              },
            ]"
            :disabled="sku.stock <= 0"
            @tap="selectSku(sku)"
          >
            <image
              v-if="sku.id && sku.hasImage"
              class="pd-sku-thumb"
              :src="productSkuImage(item.id, sku.id)"
              mode="aspectFill"
            />
            <text class="pd-sku-name">{{ sku.name }}</text>
            <text class="pd-sku-price">{{ sku.stock > 0 ? money(sku.priceCents) : '缺货' }}</text>
          </button>
        </view>
      </view>

      <view class="pd-card pd-reviews-card">
        <view class="pd-card-head">
          <view class="pd-review-title-wrap">
            <text class="pd-section-title">商品评价</text>
            <text class="pd-review-count">（{{ reviewSummary.total }}）</text>
          </view>
          <button id="pd-open-review" class="pd-write-review-btn" @tap="toggleReviewComposer">
            {{ reviewComposerOpen ? '收起' : '写评价' }}
          </button>
        </view>

        <view v-if="reviewSummary.averages" class="pd-scores">
          <text class="pd-score-caption">五项平均分 · {{ reviewSummary.scoredCount }} 人次评分</text>
          <text v-for="axis in scoreAxes" :key="axis.key">{{ axis.label }} {{ reviewSummary.averages[axis.key] }} / 5</text>
        </view>
        <view class="pd-review-filters">
          <button
            id="pd-filter-all"
            :class="['pd-filter-chip', { active: reviewFilter === 'all' }]"
            @tap="reviewFilter = 'all'"
          >
            全部 {{ reviewSummary.total }}
          </button>
          <button
            id="pd-filter-good"
            :class="['pd-filter-chip good', { active: reviewFilter === 'good' }]"
            @tap="reviewFilter = 'good'"
          >
            好评 {{ reviewSummary.good }}
          </button>
          <button
            id="pd-filter-bad"
            :class="['pd-filter-chip bad', { active: reviewFilter === 'bad' }]"
            @tap="reviewFilter = 'bad'"
          >
            差评 {{ reviewSummary.bad }}
          </button>
        </view>

        <view v-if="reviewComposerOpen && user" class="pd-review-composer">
          <view class="pd-attitude-row">
            <button
              id="pd-rate-good"
              :class="['pd-attitude-btn good', { active: reviewRating === 'good' }]"
              @tap="reviewRating = 'good'"
            >
              👍 好评
            </button>
            <button
              id="pd-rate-bad"
              :class="['pd-attitude-btn bad', { active: reviewRating === 'bad' }]"
              @tap="reviewRating = 'bad'"
            >
              👎 差评
            </button>
          </view>
          <view v-for="axis in scoreAxes" :key="axis.key" class="pd-score-input">
            <text>{{ axis.label }}</text>
            <button v-for="n in 5" :key="n" :class="{lit:reviewScores[axis.key]>=n}" :disabled="busy"
              :aria-label="axis.label+n+' 星'" @tap="reviewScores[axis.key]=n">★</button>
          </view>
          <textarea
            id="pd-review-input"
            v-model="reviewContent"
            class="pd-review-textarea"
            maxlength="500"
            placeholder="聊聊商品品质、适口性或使用感受…"
            :disabled="busy"
          />
          <view class="pd-review-submit-row">
            <text v-if="selectedSku" class="pd-review-sku-hint">评价规格：{{ selectedSku.name }}</text>
            <button
              id="pd-submit-review"
              class="primary pd-review-submit-btn"
              :loading="busy"
              :disabled="busy || !reviewContent.trim() || !allScored"
              @tap="submitReview"
            >
              提交评价
            </button>
          </view>
        </view>

        <text v-if="actionError" class="error">{{ actionError }}</text>

        <view v-if="reviews.length" class="pd-review-list">
          <view v-for="rev in reviews" :key="rev.id" class="pd-review-item">
            <view class="pd-review-item-head">
              <view class="pd-review-author-wrap">
                <text class="pd-review-author">{{ rev.author }}</text>
                <text :class="['pd-rating-tag', rev.rating]">
                  {{ rev.rating === 'good' ? '好评' : '差评' }}
                </text>
              </view>
              <text class="pd-review-date">{{ formatReviewDate(rev.createdAt) }}</text>
            </view>
            <text v-if="rev.skuName" class="pd-review-sku">规格：{{ rev.skuName }}</text>
            <view v-if="rev.scores" class="pd-scores pd-individual-scores">
              <text v-for="axis in scoreAxes" :key="axis.key">{{ axis.label }} {{ rev.scores[axis.key] }}</text>
            </view>
            <text class="pd-review-content">{{ rev.content }}</text>
            <ContentReport v-if="user?.id !== rev.userId" kind="productReview" :source-id="rev.id" />
            <view v-if="user?.id === rev.userId" class="pd-review-item-foot">
              <button class="pd-review-delete" :disabled="busy" @tap="removeReview(rev)">删除</button>
            </view>
          </view>
          <button
            v-if="reviewsHasMore"
            class="text-button pd-review-more"
            :disabled="reviewsLoading"
            @tap="loadReviews(reviewPage + 1, true)"
          >
            加载更多评价
          </button>
        </view>
        <text v-else-if="!reviewsLoading" class="pd-review-empty">
          {{ reviewFilter === 'all' ? '还没有评价，快来抢先分享体验吧' : reviewFilter === 'good' ? '暂无好评' : '暂无差评' }}
        </text>
      </view>

      <!-- 5. 商品详情与详情图（1-10 张） -->
      <view class="pd-card pd-detail-card">
        <view class="pd-detail-head">
          <view class="pd-accent-bar" />
          <text class="pd-section-title">商品详情</text>
        </view>
        <text v-if="item.description" class="pd-description">{{ item.description }}</text>
        <view v-if="detailImages.length" class="pd-detail-gallery">
          <image
            v-for="(src, idx) in detailImages"
            :key="src"
            class="pd-detail-img"
            :src="src"
            mode="widthFix"
            lazy-load
            @tap="previewDetail(idx)"
          />
        </view>
      </view>

      <LoginCard v-if="!user && loginPromptOpen" />
    </view>

    <!-- 6. 底部固定购买栏 -->
    <view class="pd-bottom-bar">
      <view class="pd-bar-icons">
        <button
          v-if="item.storeId"
          class="pd-icon-action"
          @tap="go('storefront', { id: item.storeId })"
        >
          <UiIcon name="entry-shop" :size="19" />
          <text>门店</text>
        </button>
        <button class="pd-icon-action" @tap="go('orders')">
          <view class="pd-cart-icon-wrap">
            <UiIcon name="nav-cart" :size="19" />
            <text v-if="cartCount > 0" class="pd-cart-badge">{{ cartCount > 99 ? '99+' : cartCount }}</text>
          </view>
          <text>购物车</text>
        </button>
      </view>
      <view class="pd-bar-ctas">
        <button
          id="pd-add-cart"
          class="pd-cta-cart"
          :disabled="busy || displayStock <= 0"
          @tap="handleAddToCart(false)"
        >
          加入购物车
        </button>
        <button
          id="pd-buy-now"
          class="pd-cta-buy"
          :disabled="busy || displayStock <= 0"
          @tap="handleAddToCart(true)"
        >
          {{ displayStock > 0 ? '立即选购' : '已售罄' }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.pd-scores { display:flex; flex-wrap:wrap; gap:5px 12px; margin:8px 0; font-size:12px; color:#476041; }
.pd-score-caption { width:100%; font-weight:650; }
.pd-score-input { display:flex; align-items:center; margin:3px 0; font-size:14px; }
.pd-score-input text { margin-right:auto; }
.pd-score-input button { min-width:29px; min-height:29px; line-height:29px; padding:0; margin:0; background:transparent; color:#a9b2a5; font-size:20px; }
.pd-score-input button.lit { color:#955b12; }
.pd-individual-scores { font-size:11px; }
.pd-root {
  padding-bottom: calc(84px + env(safe-area-inset-bottom, 0px));
}
.pd-gallery {
  position: relative;
  width: 100%;
  height: min(94vw, 390px);
  overflow: hidden;
  border-radius: 18px;
  background: var(--accent-wash);
}
.pd-swiper {
  width: 100%;
  height: 100%;
}
.pd-swiper-img {
  display: block;
  width: 100%;
  height: 100%;
}
.pd-gallery-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 100%;
}
.pd-slide-pill {
  position: absolute;
  right: 12px;
  bottom: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(38, 51, 36, 0.56);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.pd-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 10px;
}
.pd-card {
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 17px;
  background: #ffffff;
}

.pd-price-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.pd-price-main {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  color: #c2421c;
}
.pd-promo-pill {
  padding: 2px 7px;
  border-radius: 6px;
  background: linear-gradient(135deg, #ea5d2a 0%, #c63816 100%);
  color: #ffffff;
  font-size: 11px;
  font-weight: 800;
  line-height: 15px;
  align-self: center;
}
.pd-promo-pill.hot {
  background: linear-gradient(135deg, #258057 0%, #175c3e 100%);
}
.pd-price-orig {
  margin-left: 2px;
  color: #9b9183;
  font-size: 13px;
  font-weight: 500;
  text-decoration: line-through;
}
.pd-discount-pill {
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid rgba(206, 65, 28, 0.28);
  background: #fff1eb;
  color: #c63816;
  font-size: 11px;
  font-weight: 700;
  align-self: center;
}
.pd-currency {
  font-size: 15px;
  font-weight: 800;
  margin-right: 1px;
}
.pd-price-val {
  font-size: 26px;
  font-weight: 900;
  line-height: 1.1;
}
.pd-price-range {
  margin-left: 4px;
  color: #9b6c5c;
  font-size: 11.5px;
  font-weight: 600;
}
.pd-stats-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pd-stat-pill {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-wash);
  color: #6b6457;
  font-size: 11px;
  font-weight: 700;
}
.pd-stat-pill.good {
  background: #eef7eb;
  color: #2c6d36;
}
.pd-title {
  display: block;
  margin-top: 9px;
  color: #1f1d1a;
  font-size: 17.5px;
  font-weight: 850;
  line-height: 1.38;
  overflow-wrap: anywhere;
}
.pd-store-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  margin-top: 12px;
  padding: 8px 10px;
  border: 1px solid var(--accent-edge);
  border-radius: 12px;
  background: var(--accent-wash);
  text-align: left;
}
.pd-store-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: var(--accent-soft);
}
.pd-store-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink);
  font-size: 13px;
  font-weight: 750;
}
.pd-store-go {
  flex: none;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
}
.pd-provider-sub {
  display: block;
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
}

.pd-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.pd-section-title {
  color: var(--ink);
  font-size: 15px;
  font-weight: 800;
}
.pd-stock-text {
  color: #6b6457;
  font-size: 12px;
  font-weight: 650;
}
.pd-stock-text.out {
  color: #b54534;
}
.pd-selected-sku-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
  padding: 8px 10px;
  border: 1px solid var(--accent-edge);
  border-radius: 12px;
  background: var(--accent-wash);
}
.pd-selected-sku-img {
  width: 52px;
  height: 52px;
  flex: none;
  border-radius: 9px;
  border: 1px solid var(--accent-edge);
}
.pd-selected-sku-info {
  flex: 1;
  min-width: 0;
}
.pd-selected-sku-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink);
  font-size: 13.5px;
  font-weight: 750;
}
.pd-selected-sku-price {
  display: block;
  margin-top: 2px;
  color: #c2421c;
  font-size: 14px;
  font-weight: 850;
}
.pd-selected-sku-zoom {
  flex: none;
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 700;
}
.pd-sku-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.pd-sku-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 5px 11px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: var(--accent-wash);
  color: #3a342a;
  font-size: 13px;
  font-weight: 650;
}
.pd-sku-thumb {
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: 6px;
}
.pd-sku-chip.active {
  border-color: var(--accent-strong);
  background: var(--accent-soft);
  color: var(--ink);
  font-weight: 800;
}
.pd-sku-chip.soldout {
  opacity: 0.45;
  text-decoration: line-through;
}
.pd-sku-price {
  color: #b84920;
  font-size: 12px;
  font-weight: 800;
}

.pd-review-title-wrap {
  display: flex;
  align-items: baseline;
}
.pd-review-count {
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
}
.pd-write-review-btn {
  min-height: 28px;
  padding: 3px 11px;
  border: 1px solid var(--accent-edge);
  border-radius: 999px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 750;
}
.pd-review-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.pd-filter-chip {
  min-height: 30px;
  padding: 3px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: #5a5449;
  font-size: 12px;
  font-weight: 700;
}
.pd-filter-chip.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.pd-filter-chip.good.active {
  background: #dff3dd;
  color: #235e2c;
}
.pd-filter-chip.bad.active {
  background: #fce5e1;
  color: #9e3426;
}

.pd-review-composer {
  margin-bottom: 12px;
  padding: 12px;
  border: 1px solid var(--accent-edge);
  border-radius: 13px;
  background: var(--accent-wash);
}
.pd-attitude-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 10px;
}
.pd-attitude-btn {
  min-height: 38px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: #ffffff;
  color: #5c564b;
  font-size: 13.5px;
  font-weight: 750;
}
.pd-attitude-btn.good.active {
  border-color: #6ab572;
  background: #e9f8e8;
  color: #21612b;
}
.pd-attitude-btn.bad.active {
  border-color: #e08374;
  background: #fdebe8;
  color: #9d3023;
}
.pd-review-textarea {
  width: 100%;
  min-height: 78px;
  padding: 9px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #ffffff;
  font-size: 13.5px;
  line-height: 1.45;
}
.pd-review-submit-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 9px;
}
.pd-review-sku-hint {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
  font-size: 11.5px;
}
.pd-review-submit-btn {
  flex: none;
  min-height: 34px;
  padding: 4px 16px;
  border-radius: 999px;
  font-size: 13px;
}

.pd-review-list {
  display: flex;
  flex-direction: column;
}
.pd-review-item {
  padding: 11px 0;
  border-top: 1px solid var(--border);
}
.pd-review-item:first-child {
  border-top: 0;
  padding-top: 4px;
}
.pd-review-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.pd-review-author-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pd-review-author {
  color: var(--ink);
  font-size: 13px;
  font-weight: 750;
}
.pd-rating-tag {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 750;
}
.pd-rating-tag.good {
  background: #e8f6e6;
  color: #256830;
}
.pd-rating-tag.bad {
  background: #fdeae7;
  color: #a43628;
}
.pd-review-date {
  color: #938c7e;
  font-size: 11px;
}
.pd-review-sku {
  display: block;
  margin-top: 3px;
  color: #8c8475;
  font-size: 11.5px;
}
.pd-review-content {
  display: block;
  margin-top: 6px;
  color: #36322b;
  font-size: 13.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.pd-review-item-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 4px;
}
.pd-review-delete {
  min-height: 24px;
  padding: 0 6px;
  border: 0;
  background: transparent;
  color: #9a9183;
  font-size: 11.5px;
  font-weight: 600;
}
.pd-review-more {
  margin: 4px auto 0;
}
.pd-review-empty {
  display: block;
  padding: 16px 0 8px;
  color: #948d80;
  font-size: 12.5px;
  text-align: center;
}

.pd-detail-head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 10px;
}
.pd-accent-bar {
  width: 4px;
  height: 15px;
  border-radius: 999px;
  background: var(--accent);
}
.pd-description {
  display: block;
  color: #464137;
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.pd-detail-gallery {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
  overflow: hidden;
  border-radius: 12px;
}
.pd-detail-img {
  display: block;
  width: 100%;
  border-radius: 10px;
  background: var(--accent-wash);
}

.pd-bottom-bar {
  position: fixed;
  z-index: 40;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 14px calc(9px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 -4px 16px rgba(38, 51, 36, 0.06);
}
.pd-bar-icons {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.pd-icon-action {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 48px;
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: #4e473b;
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.2;
}
.pd-cart-icon-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}
.pd-cart-badge {
  position: absolute;
  top: -5px;
  right: -9px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: #d94626;
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  line-height: 16px;
  text-align: center;
}
.pd-bar-ctas {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.pd-cta-cart,
.pd-cta-buy {
  flex: 1;
  min-height: 42px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 800;
}
.pd-cta-cart {
  border: 1px solid var(--accent-edge);
  background: var(--accent-soft);
  color: var(--ink);
}
.pd-cta-buy {
  border: 0;
  background: linear-gradient(180deg, var(--accent-header) 0%, var(--accent) 100%);
  color: var(--ink);
}
</style>
