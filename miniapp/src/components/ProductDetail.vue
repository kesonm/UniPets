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
import TimelineShare from './TimelineShare.vue'
import UiIcon from './UiIcon.vue'

const props = withDefaults(
  defineProps<{
    item: Listing
    scrollTop?: number
    canShareTimeline?: boolean
  }>(),
  {
    scrollTop: 0,
    canShareTimeline: false,
  },
)

const activeSlide = ref(0)
const selectedSkuId = ref('')
const buyQuantity = ref(1)
const skuSheetOpen = ref(false)
const skuSheetMode = ref<'select' | 'cart' | 'buy'>('select')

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
const reviewExpanded = ref(false)
const reviewComposerOpen = ref(false)
const reviewRating = ref<ProductReviewRating>('good')
const scoreAxes = [
  { key: 'quality', label: '商品质量' },
  { key: 'accuracy', label: '描述相符' },
  { key: 'packaging', label: '包装严实' },
  { key: 'fulfillment', label: '履约时效' },
  { key: 'value', label: '性价比' },
] as const
const emptyScores = (): ProductReviewScores => ({ quality: 0, accuracy: 0, packaging: 0, fulfillment: 0, value: 0 })
const reviewScores = ref(emptyScores())
const allScored = computed(() => scoreAxes.every((axis) => reviewScores.value[axis.key] > 0))
const reviewContent = ref('')
const loginPromptOpen = ref(false)

let reviewSeq = 0

const navSolid = computed(() => props.scrollTop >= 120)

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

const hasMultiSku = computed(() => normalizedSkus.value.length > 1)

const selectedSku = computed<ProductSku | undefined>(() => {
  const list = normalizedSkus.value
  if (!list.length) return undefined
  return list.find((s) => s.id === selectedSkuId.value) ?? list.find((s) => s.stock > 0) ?? list[0]
})

const displayPriceCents = computed(() => selectedSku.value?.priceCents ?? props.item.priceCents ?? 0)
const displayOriginalCents = computed(() => {
  const skuOrig = selectedSku.value?.originalPriceCents ?? null
  if (skuOrig != null && skuOrig > displayPriceCents.value) return skuOrig
  const itemOrig = props.item.originalPriceCents ?? null
  if (
    itemOrig != null &&
    itemOrig > displayPriceCents.value &&
    (normalizedSkus.value.length <= 1 || displayPriceCents.value === props.item.priceCents)
  ) {
    return itemOrig
  }
  return null
})
const promoKind = computed<'deal' | 'hot' | ''>(() => {
  if (props.item.promotionPlacement === 'deal' || props.item.promotionPlacement === 'hot') {
    return props.item.promotionPlacement
  }
  return displayOriginalCents.value ? 'deal' : ''
})
const promoTagLabel = computed(() => {
  if (props.item.promotionPlacement) return promoPriceLabels[props.item.promotionPlacement]
  return displayOriginalCents.value ? '限时优惠' : ''
})
const discountBadge = computed(
  () =>
    discountFoldText(displayPriceCents.value, displayOriginalCents.value) ||
    saveAmountText(displayPriceCents.value, displayOriginalCents.value),
)
const saveLine = computed(() => saveAmountText(displayPriceCents.value, displayOriginalCents.value))
const displayStock = computed(() => selectedSku.value?.stock ?? props.item.stock ?? 0)
const maxBuyQty = computed(() => Math.max(1, Math.min(99, displayStock.value || 1)))
const salesCount = computed(() => Number(props.item.salesCount ?? 0))

const priceRangeLabel = computed(() => {
  const list = normalizedSkus.value
  if (list.length <= 1) return ''
  const prices = list.map((s) => s.priceCents)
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

const selectedSkuThumb = computed(() => {
  if (selectedSku.value?.id && selectedSku.value.hasImage) {
    return productSkuImage(props.item.id, selectedSku.value.id)
  }
  return mainImages.value[0] || ''
})

const overallScore = computed(() => {
  const avg = reviewSummary.value.averages
  if (!avg) return ''
  const vals = scoreAxes.map((a) => Number(avg[a.key] || 0)).filter((v) => v > 0)
  if (!vals.length) return ''
  return (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1)
})

const visibleReviews = computed(() =>
  reviewExpanded.value ? reviews.value : reviews.value.slice(0, 3),
)

const hasStoreDestination = computed(
  () => Boolean(props.item.storeId || props.item.qualificationId || props.item.institutionId),
)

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
    const preferred = list.find((s) => s.stock > 0) ?? list[0]
    selectedSkuId.value = preferred?.id ?? ''
    buyQuantity.value = 1
    skuSheetOpen.value = false
    if (props.item.reviewSummary) {
      reviewSummary.value = { ...props.item.reviewSummary }
    }
    reviewFilter.value = 'all'
    reviewExpanded.value = false
    reviewComposerOpen.value = false
    reviewScores.value = emptyScores()
    reviewContent.value = ''
    void loadReviews(1, false)
  },
  { immediate: true },
)

watch(displayStock, (stock) => {
  if (stock > 0 && buyQuantity.value > stock) buyQuantity.value = Math.min(99, stock)
})

watch(reviewFilter, () => {
  reviewExpanded.value = true
  void loadReviews(1, false)
})

const { run, busy, error: actionError } = submitAction()

function goBack() {
  uni.navigateBack({ fail: () => go('directory', { module: 'shop' }) })
}

function openStore() {
  if (props.item.storeId) go('storefront', { id: props.item.storeId })
  else if (props.item.qualificationId) go('qualification', { id: props.item.qualificationId })
  else if (props.item.institutionId) go('institution', { id: props.item.institutionId })
}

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

function previewSelectedSkuPhoto() {
  const src = selectedSkuThumb.value
  if (!src) return
  uni.previewImage({ urls: [src], current: src })
}

function selectSku(sku: ProductSku) {
  if (sku.stock <= 0) return
  selectedSkuId.value = sku.id
  if (buyQuantity.value > sku.stock) buyQuantity.value = Math.max(1, Math.min(99, sku.stock))
}

function openSkuSheet(mode: 'select' | 'cart' | 'buy' = 'select') {
  skuSheetMode.value = mode
  skuSheetOpen.value = true
}

function closeSkuSheet() {
  skuSheetOpen.value = false
}

function stepQuantity(delta: number) {
  const next = buyQuantity.value + delta
  if (next < 1 || next > maxBuyQty.value) return
  buyQuantity.value = next
}

function handleAddToCart(goOrdersAfter = false, qty = 1) {
  if (!user.value) {
    skuSheetOpen.value = false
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
    addProduct(props.item, sku?.id ? sku : undefined, qty)
    skuSheetOpen.value = false
    toast(goOrdersAfter ? '已加入购物车，正在前往结算' : `已加入购物车${qty > 1 ? ` ×${qty}` : ''}`)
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
        scores: { ...reviewScores.value },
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
      reviews.value = reviews.value.filter((r) => r.id !== review.id)
      toast('评价已删除')
    } catch (cause) {
      toast(message(cause))
    }
  })
}

function authorInitial(name: string) {
  const clean = (name || '宠').trim()
  return clean.slice(0, 1) || '宠'
}

function reviewAvgScore(scores?: ProductReviewScores | null) {
  if (!scores) return ''
  const vals = scoreAxes.map((a) => Number(scores[a.key] || 0)).filter((v) => v > 0)
  if (!vals.length) return ''
  return (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1)
}

function scoreBarPercent(val?: number | string | null) {
  const n = Number(val || 0)
  if (!Number.isFinite(n) || n <= 0) return '0%'
  return `${Math.min(100, Math.round((n / 5) * 100))}%`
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
    <!-- 顶部沉浸悬浮导航 / 下滑渐显毛玻璃吸顶栏 -->
    <view :class="['pd-nav', { solid: navSolid }]">
      <view class="pd-nav-row">
        <button
          class="pd-nav-back"
          :class="{ solid: navSolid }"
          aria-label="返回"
          @tap="goBack"
        >
          <view class="pd-nav-chevron" />
        </button>

        <view v-if="navSolid" class="pd-nav-mini">
          <image v-if="mainImages[0]" class="pd-nav-thumb" :src="mainImages[0]" mode="aspectFill" />
          <text class="pd-nav-title">{{ item.title }}</text>
        </view>
        <view v-else class="pd-nav-spacer" />

        <TimelineShare
          v-if="canShareTimeline"
          inline
          :tone="navSolid ? 'light' : 'glass'"
          label="发圈 ↗"
          :copy-text="item.title"
        />
      </view>
    </view>

    <!-- 1. 全宽沉浸式主图轮播 -->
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
        <UiIcon name="entry-shop" :size="48" />
        <text class="pd-empty-caption">暂无商品主图</text>
      </view>
      <view class="pd-gallery-fade" />
      <view v-if="mainImages.length > 1" class="pd-slide-dots">
        <view
          v-for="(_, idx) in mainImages"
          :key="idx"
          :class="['pd-slide-dot', { active: idx === activeSlide }]"
        />
      </view>
      <view v-if="mainImages.length" class="pd-slide-pill">
        {{ activeSlide + 1 }} / {{ mainImages.length }}
      </view>
    </view>

    <!-- 主内容区（圆角上浮无缝承接主图） -->
    <view class="pd-body">
      <!-- 2. 价格、促销带、标题与品质保障卡片 -->
      <view :class="['pd-card', 'pd-hero-card', promoKind ? 'has-promo' : '']">
        <!-- 促销专属渐变价格带 -->
        <view v-if="promoKind" :class="['pd-promo-band', promoKind]">
          <view class="pd-promo-left">
            <view class="pd-promo-price-line">
              <text class="pd-promo-badge">{{ promoTagLabel }}</text>
              <text class="pd-promo-yen">¥</text>
              <text class="pd-promo-num">{{ compactYuan(displayPriceCents) }}</text>
              <text v-if="displayOriginalCents" class="pd-promo-orig">¥{{ compactYuan(displayOriginalCents) }}</text>
            </view>
            <view v-if="discountBadge || saveLine" class="pd-promo-subline">
              <text v-if="discountBadge" class="pd-promo-chip">{{ discountBadge }}</text>
              <text v-if="saveLine && saveLine !== discountBadge" class="pd-promo-save">{{ saveLine }}</text>
            </view>
          </view>
          <view class="pd-promo-right">
            <text class="pd-promo-sold">已售 {{ salesCount }}</text>
            <text v-if="reviewSummary.goodRate !== null" class="pd-promo-rate">
              好评 {{ reviewSummary.goodRate }}%
            </text>
          </view>
        </view>

        <view class="pd-hero-inner">
          <!-- 非促销普通价格行 -->
          <view v-if="!promoKind" class="pd-std-price-row">
            <view class="pd-std-price-main">
              <text class="pd-std-yen">¥</text>
              <text class="pd-std-num">{{ compactYuan(displayPriceCents) }}</text>
              <text v-if="priceRangeLabel" class="pd-std-range">（{{ priceRangeLabel }}）</text>
            </view>
            <view class="pd-std-stats">
              <text class="pd-stat-chip">已售 {{ salesCount }}</text>
              <text v-if="reviewSummary.goodRate !== null" class="pd-stat-chip good">
                好评 {{ reviewSummary.goodRate }}%
              </text>
            </view>
          </view>

          <text class="pd-title">{{ item.title }}</text>

          <!-- 电商信任保障条 -->
          <view class="pd-assurance">
            <view class="pd-assurance-item">
              <text class="pd-assurance-dot">✓</text>
              <text>认证门店直发</text>
            </view>
            <view class="pd-assurance-item">
              <text class="pd-assurance-dot">✓</text>
              <text>正品品质保障</text>
            </view>
            <view class="pd-assurance-item">
              <text class="pd-assurance-dot">✓</text>
              <text>平台售后护航</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 3. 规格已选 + 门店组合信息卡 -->
      <view class="pd-card pd-combo-card">
        <!-- 已选规格行（点击拉起底部抽屉） -->
        <button v-if="normalizedSkus.length" class="pd-combo-row" @tap="openSkuSheet('select')">
          <text class="pd-row-k">已选</text>
          <view class="pd-row-v">
            <text class="pd-row-main">
              {{ selectedSku?.name || '标准规格' }}
              <text class="pd-row-qty">× {{ buyQuantity }}</text>
            </text>
            <text :class="['pd-row-stock', { out: displayStock <= 0 }]">
              {{ displayStock > 10 ? '库存充足' : displayStock > 0 ? `仅剩 ${displayStock} 件` : '暂时缺货' }}
            </text>
          </view>
          <view class="pd-row-arrow">
            <text class="pd-row-action">{{ hasMultiSku ? `${normalizedSkus.length}款可选` : '数量' }}</text>
            <UiIcon name="right" :size="11" />
          </view>
        </button>

        <!-- 多规格轻量化横向快选条 -->
        <scroll-view v-if="hasMultiSku" scroll-x class="pd-quick-skus" :show-scrollbar="false">
          <view class="pd-quick-sku-track">
            <button
              v-for="sku in normalizedSkus"
              :key="sku.id || sku.name"
              :id="'pd-sku-' + (sku.id || sku.position)"
              :class="[
                'pd-quick-sku',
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
                class="pd-quick-sku-thumb"
                :src="productSkuImage(item.id, sku.id)"
                mode="aspectFill"
              />
              <text class="pd-quick-sku-name">{{ sku.name }}</text>
            </button>
          </view>
        </scroll-view>

        <!-- 门店行 -->
        <view v-if="hasStoreDestination" class="pd-combo-divider" />
        <button v-if="hasStoreDestination" class="pd-store-row" @tap="openStore">
          <view class="pd-store-emblem">
            <UiIcon name="entry-shop" :size="18" />
          </view>
          <view class="pd-store-copy">
            <text class="pd-store-name">{{ item.provider || '认证门店' }}</text>
            <text class="pd-store-sub">平台认证商家 · 门店精选好物</text>
          </view>
          <view class="pd-store-btn">
            <text>进店逛逛</text>
            <text class="pd-store-chevron">›</text>
          </view>
        </button>
        <view v-else-if="item.provider" class="pd-provider-row">
          <text class="pd-row-k">商家</text>
          <text class="pd-row-main">{{ item.provider }}</text>
        </view>
      </view>

      <!-- 4. 商品评价卡片（轻量精炼、零评价收起留白） -->
      <view class="pd-card pd-reviews-card">
        <view class="pd-card-head">
          <view class="pd-review-head-left">
            <text class="pd-section-title">商品评价</text>
            <text class="pd-review-total">（{{ reviewSummary.total }}）</text>
            <text v-if="overallScore" class="pd-overall-pill">★ {{ overallScore }}</text>
            <text v-else-if="reviewSummary.goodRate !== null" class="pd-overall-pill">
              好评 {{ reviewSummary.goodRate }}%
            </text>
          </view>
          <button id="pd-open-review" class="pd-write-review-btn" @tap="toggleReviewComposer">
            {{ reviewComposerOpen ? '收起' : '写评价' }}
          </button>
        </view>

        <!-- 写评价表单（按需展开） -->
        <view v-if="reviewComposerOpen && user" class="pd-review-composer">
          <view class="pd-attitude-row">
            <button
              id="pd-rate-good"
              :class="['pd-attitude-btn good', { active: reviewRating === 'good' }]"
              @tap="reviewRating = 'good'"
            >
              👍 满意好评
            </button>
            <button
              id="pd-rate-bad"
              :class="['pd-attitude-btn bad', { active: reviewRating === 'bad' }]"
              @tap="reviewRating = 'bad'"
            >
              👎 有待改进
            </button>
          </view>
          <view class="pd-score-form">
            <view v-for="axis in scoreAxes" :key="axis.key" class="pd-score-input">
              <text class="pd-score-input-label">{{ axis.label }}</text>
              <view class="pd-stars">
                <button
                  v-for="n in 5"
                  :key="n"
                  :class="['pd-star-btn', { lit: reviewScores[axis.key] >= n }]"
                  :disabled="busy"
                  :aria-label="axis.label + n + ' 星'"
                  @tap="reviewScores[axis.key] = n"
                >
                  ★
                </button>
              </view>
            </view>
          </view>
          <textarea
            id="pd-review-input"
            v-model="reviewContent"
            class="pd-review-textarea"
            maxlength="500"
            placeholder="聊聊商品品质、适口性或毛孩子的使用反馈…"
            :disabled="busy"
          />
          <view class="pd-review-submit-row">
            <text v-if="selectedSku" class="pd-review-sku-hint">规格：{{ selectedSku.name }}</text>
            <button
              id="pd-submit-review"
              class="pd-review-submit-btn"
              :loading="busy"
              :disabled="busy || !reviewContent.trim() || !allScored"
              @tap="submitReview"
            >
              发布评价
            </button>
          </view>
        </view>

        <text v-if="actionError" class="error">{{ actionError }}</text>

        <!-- 有评价时展示五维评分条 + 筛选 + 精选评论 -->
        <template v-if="reviewSummary.total > 0">
          <view v-if="reviewSummary.averages" class="pd-score-board">
            <view v-for="axis in scoreAxes" :key="axis.key" class="pd-axis-cell">
              <view class="pd-axis-top">
                <text class="pd-axis-name">{{ axis.label }}</text>
                <text class="pd-axis-val">{{ reviewSummary.averages[axis.key] }}</text>
              </view>
              <view class="pd-axis-track">
                <view class="pd-axis-fill" :style="{ width: scoreBarPercent(reviewSummary.averages[axis.key]) }" />
              </view>
            </view>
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

          <view v-if="visibleReviews.length" class="pd-review-list">
            <view v-for="rev in visibleReviews" :key="rev.id" class="pd-review-item">
              <view class="pd-review-item-head">
                <view class="pd-review-avatar">{{ authorInitial(rev.author) }}</view>
                <view class="pd-review-author-meta">
                  <view class="pd-review-author-line">
                    <text class="pd-review-author">{{ rev.author }}</text>
                    <text :class="['pd-rating-tag', rev.rating]">
                      {{ rev.rating === 'good' ? '好评' : '差评' }}
                    </text>
                    <text v-if="reviewAvgScore(rev.scores)" class="pd-rev-score">
                      ★ {{ reviewAvgScore(rev.scores) }}
                    </text>
                  </view>
                  <text class="pd-review-subline">
                    {{ formatReviewDate(rev.createdAt) }}{{ rev.skuName ? ` · ${rev.skuName}` : '' }}
                  </text>
                </view>
              </view>
              <text class="pd-review-content">{{ rev.content }}</text>
              <view class="pd-review-item-foot">
                <ContentReport v-if="user?.id !== rev.userId" kind="productReview" :source-id="rev.id" />
                <button v-if="user?.id === rev.userId" class="pd-review-delete" :disabled="busy" @tap="removeReview(rev)">
                  删除
                </button>
              </view>
            </view>

            <button
              v-if="!reviewExpanded && reviews.length > 3"
              class="pd-review-more"
              @tap="reviewExpanded = true"
            >
              展开查看全部评价（{{ reviewSummary.total }}）
            </button>
            <button
              v-else-if="reviewsHasMore"
              class="pd-review-more"
              :disabled="reviewsLoading"
              @tap="loadReviews(reviewPage + 1, true)"
            >
              加载更多评价
            </button>
          </view>
          <text v-else-if="!reviewsLoading" class="pd-review-empty">
            {{ reviewFilter === 'good' ? '暂无好评' : '暂无差评' }}
          </text>
        </template>

        <!-- 无评价时的极简一行提示 -->
        <view v-else-if="!reviewsLoading && !reviewComposerOpen" class="pd-review-zero" @tap="toggleReviewComposer">
          <text class="pd-review-zero-text">还没有宠主发表评价，快来分享第一条体验</text>
          <text class="pd-review-zero-go">去评价 ›</text>
        </view>
      </view>

      <!-- 5. 杂志风无缝图文详情 -->
      <view class="pd-card pd-detail-card">
        <view class="pd-detail-divider">
          <view class="pd-divider-line" />
          <text class="pd-divider-gem">✦</text>
          <text class="pd-divider-title">图文详情</text>
          <text class="pd-divider-gem">✦</text>
          <view class="pd-divider-line" />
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
        <text v-else-if="!item.description" class="pd-detail-empty">商家暂未补充更多图文介绍</text>
      </view>

      <!-- 页尾弱化反馈区（把举报从黄金价格位挪至页面末尾） -->
      <view v-if="item.storeId" class="pd-footnote">
        <text class="pd-footnote-note">商品信息由认证门店提供</text>
        <ContentReport kind="catalog" :source-id="item.id" />
      </view>

      <LoginCard v-if="!user && loginPromptOpen" />
    </view>

    <!-- 6. 底部 SKU + 数量抽屉（Bottom Sheet） -->
    <view v-if="skuSheetOpen" class="pd-sheet-mask" @tap="closeSkuSheet" @touchmove.stop.prevent>
      <view class="pd-sheet" @tap.stop>
        <view class="pd-sheet-head">
          <image
            v-if="selectedSkuThumb"
            class="pd-sheet-thumb"
            :src="selectedSkuThumb"
            mode="aspectFill"
            @tap="previewSelectedSkuPhoto"
          />
          <view v-else class="pd-sheet-thumb pd-sheet-thumb-empty">
            <UiIcon name="entry-shop" :size="28" />
          </view>
          <view class="pd-sheet-summary">
            <view class="pd-sheet-price-row">
              <text class="pd-sheet-yen">¥</text>
              <text class="pd-sheet-price">{{ compactYuan(displayPriceCents) }}</text>
              <text v-if="displayOriginalCents" class="pd-sheet-orig">¥{{ compactYuan(displayOriginalCents) }}</text>
            </view>
            <text :class="['pd-sheet-stock', { out: displayStock <= 0 }]">
              {{ displayStock > 0 ? `库存 ${displayStock} 件` : '当前规格缺货' }}
            </text>
            <text class="pd-sheet-picked">已选：{{ selectedSku?.name || '标准规格' }}</text>
          </view>
          <button class="pd-sheet-close" aria-label="关闭规格选择" @tap="closeSkuSheet">×</button>
        </view>

        <scroll-view scroll-y class="pd-sheet-scroll">
          <view class="pd-sheet-section">
            <text class="pd-sheet-label">选择规格</text>
            <view class="pd-sku-grid">
              <button
                v-for="sku in normalizedSkus"
                :key="'sheet-' + (sku.id || sku.name)"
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

          <view class="pd-sheet-qty-row">
            <text class="pd-sheet-label">购买数量</text>
            <view class="pd-qty-stepper">
              <button
                class="pd-qty-btn"
                :disabled="buyQuantity <= 1"
                aria-label="减少数量"
                @tap="stepQuantity(-1)"
              >
                −
              </button>
              <text class="pd-qty-val">{{ buyQuantity }}</text>
              <button
                class="pd-qty-btn"
                :disabled="buyQuantity >= maxBuyQty || displayStock <= 0"
                aria-label="增加数量"
                @tap="stepQuantity(1)"
              >
                ＋
              </button>
            </view>
          </view>
        </scroll-view>

        <view class="pd-sheet-foot">
          <view v-if="skuSheetMode === 'select'" class="pd-split-cta">
            <button
              class="pd-cta-cart"
              :disabled="busy || displayStock <= 0"
              @tap="handleAddToCart(false, buyQuantity)"
            >
              加入购物车
            </button>
            <button
              :class="['pd-cta-buy', promoKind === 'deal' ? 'promo-deal' : '']"
              :disabled="busy || displayStock <= 0"
              @tap="handleAddToCart(true, buyQuantity)"
            >
              {{ displayStock > 0 ? '立即购买' : '已售罄' }}
            </button>
          </view>
          <button
            v-else
            :class="['pd-sheet-confirm', skuSheetMode === 'buy' && promoKind === 'deal' ? 'promo-deal' : '']"
            :disabled="busy || displayStock <= 0"
            @tap="handleAddToCart(skuSheetMode === 'buy', buyQuantity)"
          >
            {{ displayStock <= 0 ? '已售罄' : skuSheetMode === 'buy' ? `立即购买（¥${compactYuan(displayPriceCents * buyQuantity)}）` : `加入购物车（×${buyQuantity}）` }}
          </button>
        </view>
      </view>
    </view>

    <!-- 7. 高转化固定底部购买栏 -->
    <view class="pd-bottom-bar">
      <view class="pd-bar-icons">
        <button v-if="hasStoreDestination" class="pd-icon-action" @tap="openStore">
          <UiIcon name="entry-shop" :size="19" />
          <text>门店</text>
        </button>
        <button class="pd-icon-action" @tap="go('support')">
          <UiIcon name="nav-support" :size="19" />
          <text>客服</text>
        </button>
        <button class="pd-icon-action" @tap="go('orders')">
          <view class="pd-cart-icon-wrap">
            <UiIcon name="nav-cart" :size="19" />
            <text v-if="cartCount > 0" class="pd-cart-badge">{{ cartCount > 99 ? '99+' : cartCount }}</text>
          </view>
          <text>购物车</text>
        </button>
      </view>

      <view class="pd-split-cta">
        <button
          id="pd-add-cart"
          class="pd-cta-cart"
          :disabled="busy || displayStock <= 0"
          @tap="handleAddToCart(false, buyQuantity)"
        >
          加入购物车
        </button>
        <button
          id="pd-buy-now"
          :class="['pd-cta-buy', promoKind === 'deal' ? 'promo-deal' : '']"
          :disabled="busy || displayStock <= 0"
          @tap="handleAddToCart(true, buyQuantity)"
        >
          {{ displayStock > 0 ? '立即购买' : '已售罄' }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.pd-root {
  min-height: 100vh;
  background: #f7f4ec;
  padding-bottom: calc(92px + env(safe-area-inset-bottom, 0px));
}

/* 顶部悬浮导航 */
.pd-nav {
  position: fixed;
  z-index: 45;
  top: 0;
  left: 0;
  right: 0;
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 12px) 8px 14px;
  background: transparent;
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
}
.pd-nav.solid {
  background: rgba(255, 253, 248, 0.96);
  border-bottom: 1px solid #ede6d8;
  box-shadow: 0 4px 16px rgba(24, 42, 32, 0.05);
}
.pd-nav-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 36px);
}
.pd-nav-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 50%;
  background: rgba(20, 34, 27, 0.38);
}
.pd-nav-back::after {
  border: 0;
}
.pd-nav-back.solid {
  border-color: #e6dfd0;
  background: #ffffff;
}
.pd-nav-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-left: 2px solid #ffffff;
  border-bottom: 2px solid #ffffff;
  transform: rotate(45deg);
}
.pd-nav-back.solid .pd-nav-chevron {
  border-color: #1f3328;
}
.pd-nav-spacer {
  flex: 1;
}
.pd-nav-mini {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.pd-nav-thumb {
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 7px;
  border: 1px solid #e7e0d0;
}
.pd-nav-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1c2c23;
  font-size: 14px;
  font-weight: 750;
}

/* 1. 全宽主图轮播 */
.pd-gallery {
  position: relative;
  width: 100%;
  height: min(100vw, 430px);
  background: #ece7db;
  overflow: hidden;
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
  gap: 10px;
  width: 100%;
  height: 100%;
  color: #8b8273;
}
.pd-empty-caption {
  font-size: 13px;
}
.pd-gallery-fade {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 60px;
  background: linear-gradient(180deg, rgba(24, 34, 28, 0) 0%, rgba(24, 34, 28, 0.24) 100%);
  pointer-events: none;
}
.pd-slide-dots {
  position: absolute;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 5px;
  pointer-events: none;
}
.pd-slide-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.5);
  transition: width 0.2s ease, background-color 0.2s ease;
}
.pd-slide-dot.active {
  width: 14px;
  background: #ffffff;
}
.pd-slide-pill {
  position: absolute;
  right: 14px;
  bottom: 26px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(18, 30, 24, 0.52);
  color: #fffdf8;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* 主体卡片容器 */
.pd-body {
  position: relative;
  z-index: 4;
  display: flex;
  flex-direction: column;
  gap: 11px;
  margin-top: -18px;
  padding: 0 12px;
}
.pd-card {
  border: 1px solid #ece5d8;
  border-radius: 18px;
  background: #fffdf8;
  box-shadow: 0 6px 20px -14px rgba(32, 46, 36, 0.14);
}

/* 2. 价格 + 标题主卡 */
.pd-hero-card {
  overflow: hidden;
  border-radius: 20px;
}
.pd-hero-inner {
  padding: 15px 15px 14px;
}
.pd-hero-card.has-promo .pd-hero-inner {
  padding-top: 12px;
}
.pd-promo-band {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 15px;
  background: linear-gradient(125deg, #c64119 0%, #df612c 68%, #eb8246 100%);
  color: #fffdf8;
}
.pd-promo-band.hot {
  background: linear-gradient(125deg, #164734 0%, #226a4c 68%, #2e8460 100%);
}
.pd-promo-left {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.pd-promo-price-line {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
}
.pd-promo-badge {
  align-self: center;
  margin-right: 2px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(255, 253, 248, 0.22);
  color: #fffdf8;
  font-size: 11px;
  font-weight: 800;
  line-height: 15px;
}
.pd-promo-yen {
  font-size: 15px;
  font-weight: 800;
}
.pd-promo-num {
  font-size: 29px;
  font-weight: 900;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.5px;
}
.pd-promo-orig {
  margin-left: 3px;
  color: rgba(255, 250, 240, 0.78);
  font-size: 13px;
  text-decoration: line-through;
}
.pd-promo-subline {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pd-promo-chip {
  padding: 1px 7px;
  border-radius: 999px;
  background: #fff4dd;
  color: #b53a14;
  font-size: 10.5px;
  font-weight: 800;
}
.pd-promo-band.hot .pd-promo-chip {
  background: #e9f7ee;
  color: #164f37;
}
.pd-promo-save {
  color: rgba(255, 250, 240, 0.92);
  font-size: 11px;
  font-weight: 650;
}
.pd-promo-right {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  text-align: right;
}
.pd-promo-sold,
.pd-promo-rate {
  color: rgba(255, 252, 244, 0.92);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.pd-std-price-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.pd-std-price-main {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  color: #c2421c;
}
.pd-std-yen {
  font-size: 15px;
  font-weight: 850;
  margin-right: 1px;
}
.pd-std-num {
  font-size: 28px;
  font-weight: 900;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.4px;
}
.pd-std-range {
  margin-left: 4px;
  color: #9b7361;
  font-size: 12px;
  font-weight: 600;
}
.pd-std-stats {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
}
.pd-stat-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: #f5f0e4;
  color: #6b6355;
  font-size: 11px;
  font-weight: 700;
}
.pd-stat-chip.good {
  background: #eaf5ee;
  color: #1f6447;
}

.pd-title {
  display: block;
  color: #1b2620;
  font-size: 17.5px;
  font-weight: 800;
  line-height: 1.44;
  overflow-wrap: anywhere;
}
.pd-assurance {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
  padding: 8px 11px;
  border-radius: 11px;
  background: #f8f4ea;
  color: #5b5649;
  font-size: 11.5px;
  font-weight: 600;
}
.pd-assurance-item {
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.pd-assurance-dot {
  color: #b8842f;
  font-weight: 900;
}

/* 3. 规格 + 门店组合卡 */
.pd-combo-card {
  padding: 4px 14px;
}
.pd-combo-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 48px;
  margin: 0;
  padding: 10px 0;
  border: 0;
  background: transparent;
  text-align: left;
}
.pd-combo-row::after {
  border: 0;
}
.pd-row-k {
  flex: none;
  color: #8b8273;
  font-size: 12.5px;
  font-weight: 650;
}
.pd-row-v {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.pd-row-main {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1d2922;
  font-size: 13.5px;
  font-weight: 750;
}
.pd-row-qty {
  margin-left: 5px;
  color: #6f685a;
  font-weight: 650;
}
.pd-row-stock {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: #edf6f0;
  color: #1f6447;
  font-size: 10.5px;
  font-weight: 700;
}
.pd-row-stock.out {
  background: #fdebe7;
  color: #b43e2b;
}
.pd-row-arrow {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}
.pd-row-action {
  color: #8b8273;
  font-size: 11.5px;
  font-weight: 600;
}

/* 多规格轻量化快选条 */
.pd-quick-skus {
  width: 100%;
  margin: -2px 0 10px;
  white-space: nowrap;
}
.pd-quick-sku-track {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding-left: 34px;
}
.pd-quick-sku {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  margin: 0;
  padding: 0 10px;
  border: 1px solid #e6dfd0;
  border-radius: 9px;
  background: #f9f6ef;
  color: #413c32;
  font-size: 12px;
  font-weight: 650;
}
.pd-quick-sku::after {
  border: 0;
}
.pd-quick-sku.active {
  border-color: #1d4a36;
  background: #eaf4ee;
  color: #163d2d;
  font-weight: 750;
}
.pd-quick-sku.soldout {
  opacity: 0.45;
  text-decoration: line-through;
}
.pd-quick-sku-thumb {
  width: 20px;
  height: 20px;
  border-radius: 5px;
}
.pd-quick-sku-name {
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pd-combo-divider {
  height: 1px;
  background: #f0eadc;
}
.pd-store-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 12px 0;
  border: 0;
  background: transparent;
  text-align: left;
}
.pd-store-row::after {
  border: 0;
}
.pd-store-emblem {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  border: 1px solid #e7decb;
  background: linear-gradient(145deg, #fbf7ec 0%, #f1e8d3 100%);
}
.pd-store-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.pd-store-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1c2a22;
  font-size: 14px;
  font-weight: 800;
}
.pd-store-sub {
  color: #887f70;
  font-size: 11px;
}
.pd-store-btn {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 28px;
  padding: 0 11px;
  border: 1px solid rgba(29, 74, 54, 0.28);
  border-radius: 999px;
  background: #f3f8f5;
  color: #1d4a36;
  font-size: 11.5px;
  font-weight: 750;
}
.pd-store-chevron {
  font-size: 13px;
  line-height: 1;
}
.pd-provider-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 0;
}

/* 4. 商品评价卡片 */
.pd-reviews-card {
  padding: 14px 15px;
}
.pd-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.pd-review-head-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.pd-section-title {
  color: #1b2820;
  font-size: 15.5px;
  font-weight: 800;
}
.pd-review-total {
  color: #867e70;
  font-size: 12px;
  font-weight: 600;
}
.pd-overall-pill {
  margin-left: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #fbf3e2;
  color: #9e6b1d;
  font-size: 11px;
  font-weight: 800;
}
.pd-write-review-btn {
  margin: 0;
  min-height: 28px;
  padding: 0 12px;
  border: 1px solid #ded6c6;
  border-radius: 999px;
  background: #faf7ef;
  color: #2f4638;
  font-size: 12px;
  font-weight: 700;
  line-height: 26px;
}
.pd-write-review-btn::after {
  border: 0;
}

/* 五维评分精致进度条看板 */
.pd-score-board {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px 14px;
  margin-top: 12px;
  padding: 11px 12px;
  border-radius: 13px;
  background: #f9f6ee;
}
.pd-axis-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.pd-axis-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
}
.pd-axis-name {
  color: #625c50;
  font-weight: 600;
}
.pd-axis-val {
  color: #1f3327;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.pd-axis-track {
  height: 4px;
  border-radius: 999px;
  background: #e9e1d0;
  overflow: hidden;
}
.pd-axis-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #c5933e 0%, #dfb261 100%);
}

.pd-review-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 11px;
}
.pd-filter-chip {
  margin: 0;
  min-height: 28px;
  padding: 0 12px;
  border: 1px solid #e6dfd0;
  border-radius: 999px;
  background: #faf7ef;
  color: #5b5548;
  font-size: 11.5px;
  font-weight: 650;
  line-height: 26px;
}
.pd-filter-chip::after {
  border: 0;
}
.pd-filter-chip.active {
  border-color: #1d4a36;
  background: #1d4a36;
  color: #fffdf8;
  font-weight: 750;
}
.pd-filter-chip.good.active {
  border-color: #1f6447;
  background: #eaf5ee;
  color: #1a543c;
}
.pd-filter-chip.bad.active {
  border-color: #cf6b5a;
  background: #fdebe7;
  color: #a13426;
}

.pd-review-composer {
  margin-top: 12px;
  padding: 13px;
  border: 1px solid #e7decb;
  border-radius: 14px;
  background: #faf7ef;
}
.pd-attitude-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 10px;
}
.pd-attitude-btn {
  margin: 0;
  min-height: 36px;
  border: 1px solid #e4dccb;
  border-radius: 11px;
  background: #ffffff;
  color: #5c564b;
  font-size: 13px;
  font-weight: 700;
}
.pd-attitude-btn::after {
  border: 0;
}
.pd-attitude-btn.good.active {
  border-color: #2f7d5a;
  background: #eaf6ef;
  color: #1a583d;
}
.pd-attitude-btn.bad.active {
  border-color: #d87a6a;
  background: #fdebe8;
  color: #9e3123;
}
.pd-score-form {
  margin: 6px 0 10px;
  padding: 6px 10px;
  border-radius: 10px;
  background: #ffffff;
}
.pd-score-input {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 0;
}
.pd-score-input-label {
  color: #454036;
  font-size: 13px;
  font-weight: 600;
}
.pd-stars {
  display: flex;
  align-items: center;
}
.pd-star-btn {
  min-width: 28px;
  min-height: 28px;
  line-height: 28px;
  padding: 0;
  margin: 0;
  border: 0;
  background: transparent;
  color: #d4cdbe;
  font-size: 19px;
}
.pd-star-btn::after {
  border: 0;
}
.pd-star-btn.lit {
  color: #d19026;
}
.pd-review-textarea {
  width: 100%;
  box-sizing: border-box;
  min-height: 76px;
  padding: 10px 11px;
  border: 1px solid #e4dccb;
  border-radius: 11px;
  background: #ffffff;
  font-size: 13.5px;
  line-height: 1.5;
}
.pd-review-submit-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
}
.pd-review-sku-hint {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #847b6c;
  font-size: 11.5px;
}
.pd-review-submit-btn {
  flex: none;
  margin: 0;
  min-height: 34px;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: #1d4a36;
  color: #fffdf8;
  font-size: 12.5px;
  font-weight: 750;
  line-height: 34px;
}
.pd-review-submit-btn::after {
  border: 0;
}
.pd-review-submit-btn[disabled] {
  opacity: 0.48;
}

.pd-review-list {
  display: flex;
  flex-direction: column;
  margin-top: 8px;
}
.pd-review-item {
  padding: 12px 0;
  border-top: 1px solid #f0eadc;
}
.pd-review-item:first-child {
  border-top: 0;
  padding-top: 6px;
}
.pd-review-item-head {
  display: flex;
  align-items: center;
  gap: 9px;
}
.pd-review-avatar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: linear-gradient(145deg, #e7f0e9 0%, #dce8df 100%);
  color: #1f4d38;
  font-size: 13px;
  font-weight: 800;
}
.pd-review-author-meta {
  flex: 1;
  min-width: 0;
}
.pd-review-author-line {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pd-review-author {
  color: #1e2a23;
  font-size: 13px;
  font-weight: 750;
}
.pd-rating-tag {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 750;
}
.pd-rating-tag.good {
  background: #eaf5ee;
  color: #1e6245;
}
.pd-rating-tag.bad {
  background: #fdeae7;
  color: #a43628;
}
.pd-rev-score {
  color: #b47d24;
  font-size: 11px;
  font-weight: 750;
}
.pd-review-subline {
  display: block;
  margin-top: 2px;
  color: #938a7c;
  font-size: 11px;
}
.pd-review-content {
  display: block;
  margin-top: 8px;
  padding-left: 41px;
  color: #353129;
  font-size: 13.5px;
  line-height: 1.56;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.pd-review-item-foot {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  margin-top: 2px;
}
.pd-review-delete {
  margin: 0;
  min-height: 24px;
  padding: 0 6px;
  border: 0;
  background: transparent;
  color: #9a9183;
  font-size: 11.5px;
  font-weight: 600;
}
.pd-review-delete::after {
  border: 0;
}
.pd-review-more {
  width: 100%;
  margin: 6px 0 0;
  min-height: 36px;
  border: 1px solid #e8e1d2;
  border-radius: 999px;
  background: #faf7ef;
  color: #2f4638;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 34px;
}
.pd-review-more::after {
  border: 0;
}
.pd-review-empty {
  display: block;
  padding: 14px 0 4px;
  color: #948d80;
  font-size: 12.5px;
  text-align: center;
}
.pd-review-zero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #f9f6ee;
}
.pd-review-zero-text {
  color: #7c7467;
  font-size: 12px;
}
.pd-review-zero-go {
  flex: none;
  color: #1d4a36;
  font-size: 12px;
  font-weight: 750;
}

/* 5. 图文详情（杂志风无缝拼接） */
.pd-detail-card {
  padding: 16px 14px 14px;
}
.pd-detail-divider {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 14px;
}
.pd-divider-line {
  width: 34px;
  height: 1px;
  background: #ded6c4;
}
.pd-divider-gem {
  color: #c5933e;
  font-size: 10px;
}
.pd-divider-title {
  color: #1e2d24;
  font-size: 14.5px;
  font-weight: 800;
  letter-spacing: 1px;
}
.pd-description {
  display: block;
  margin-bottom: 14px;
  padding: 0 2px;
  color: #3f3a31;
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.pd-detail-gallery {
  display: flex;
  flex-direction: column;
  gap: 0;
  overflow: hidden;
  border-radius: 13px;
  background: #f3efe4;
}
.pd-detail-img {
  display: block;
  width: 100%;
}
.pd-detail-empty {
  display: block;
  padding: 14px 0 6px;
  color: #938b7d;
  font-size: 12.5px;
  text-align: center;
}

/* 页尾弱化反馈区 */
.pd-footnote {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 6px 8px;
}
.pd-footnote-note {
  color: #9b9283;
  font-size: 11.5px;
}

/* 6. 底部 SKU 抽屉 */
.pd-sheet-mask {
  position: fixed;
  z-index: 80;
  inset: 0;
  display: flex;
  align-items: flex-end;
  background: rgba(18, 28, 22, 0.48);
}
.pd-sheet {
  width: 100%;
  box-sizing: border-box;
  border-radius: 22px 22px 0 0;
  background: #fffdf8;
  padding: 16px 16px calc(14px + env(safe-area-inset-bottom, 0px));
}
.pd-sheet-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid #f0eadc;
}
.pd-sheet-thumb {
  width: 78px;
  height: 78px;
  flex: none;
  border-radius: 13px;
  border: 1px solid #e7decb;
  background: #f5f0e4;
}
.pd-sheet-thumb-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.pd-sheet-summary {
  flex: 1;
  min-width: 0;
  padding-top: 2px;
}
.pd-sheet-price-row {
  display: flex;
  align-items: baseline;
  gap: 3px;
  color: #c2421c;
}
.pd-sheet-yen {
  font-size: 14px;
  font-weight: 850;
}
.pd-sheet-price {
  font-size: 24px;
  font-weight: 900;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}
.pd-sheet-orig {
  margin-left: 5px;
  color: #9b9183;
  font-size: 12.5px;
  text-decoration: line-through;
}
.pd-sheet-stock {
  display: block;
  margin-top: 5px;
  color: #6b6355;
  font-size: 12px;
}
.pd-sheet-stock.out {
  color: #b43e2b;
}
.pd-sheet-picked {
  display: block;
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1e2a23;
  font-size: 12.5px;
  font-weight: 700;
}
.pd-sheet-close {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #f3eee2;
  color: #6b6355;
  font-size: 18px;
  line-height: 1;
}
.pd-sheet-close::after {
  border: 0;
}
.pd-sheet-scroll {
  max-height: 46vh;
}
.pd-sheet-section {
  padding: 14px 0 10px;
}
.pd-sheet-label {
  display: block;
  margin-bottom: 10px;
  color: #1f2d25;
  font-size: 13.5px;
  font-weight: 750;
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
  margin: 0;
  padding: 5px 12px;
  border: 1px solid #e5decf;
  border-radius: 11px;
  background: #f9f6ee;
  color: #363128;
  font-size: 13px;
  font-weight: 650;
}
.pd-sku-chip::after {
  border: 0;
}
.pd-sku-thumb {
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: 6px;
}
.pd-sku-chip.active {
  border-color: #1d4a36;
  background: #e9f4ee;
  color: #163d2d;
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

.pd-sheet-qty-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 0 14px;
  border-top: 1px solid #f0eadc;
}
.pd-sheet-qty-row .pd-sheet-label {
  margin-bottom: 0;
}
.pd-qty-stepper {
  display: inline-flex;
  align-items: center;
  border: 1px solid #e4dccb;
  border-radius: 10px;
  background: #faf7ef;
  overflow: hidden;
}
.pd-qty-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 30px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: #1f2e25;
  font-size: 16px;
  font-weight: 700;
}
.pd-qty-btn::after {
  border: 0;
}
.pd-qty-btn[disabled] {
  color: #c2b9a9;
}
.pd-qty-val {
  min-width: 34px;
  text-align: center;
  color: #1c2a22;
  font-size: 14px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.pd-sheet-foot {
  padding-top: 10px;
}
.pd-sheet-confirm {
  width: 100%;
  min-height: 44px;
  margin: 0;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #215942 0%, #163d2d 100%);
  color: #fffdf8;
  font-size: 14.5px;
  font-weight: 800;
  line-height: 44px;
}
.pd-sheet-confirm::after {
  border: 0;
}
.pd-sheet-confirm.promo-deal {
  background: linear-gradient(135deg, #dc592a 0%, #b83714 100%);
}

/* 7. 固定底部购买栏 */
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
  border-top: 1px solid #ede6d8;
  background: rgba(255, 253, 248, 0.98);
  box-shadow: 0 -6px 20px rgba(24, 42, 32, 0.06);
}
.pd-bar-icons {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.pd-icon-action {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 44px;
  margin: 0;
  padding: 2px 3px;
  border: 0;
  background: transparent;
  color: #4a453a;
  font-size: 10px;
  font-weight: 650;
  line-height: 1.2;
}
.pd-icon-action::after {
  border: 0;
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
  background: #d64522;
  color: #ffffff;
  font-size: 10px;
  font-weight: 800;
  line-height: 16px;
  text-align: center;
}

/* 连体双拼高对比度 CTA 胶囊 */
.pd-split-cta {
  display: flex;
  flex: 1;
  min-width: 0;
  height: 42px;
  border-radius: 999px;
  overflow: hidden;
  box-shadow: 0 6px 16px -8px rgba(22, 61, 45, 0.38);
}
.pd-cta-cart,
.pd-cta-buy {
  flex: 1;
  height: 42px;
  line-height: 42px;
  margin: 0;
  padding: 0 8px;
  border: 0;
  border-radius: 0;
  font-size: 13.5px;
  font-weight: 800;
  white-space: nowrap;
}
.pd-cta-cart::after,
.pd-cta-buy::after {
  border: 0;
}
.pd-cta-cart {
  background: linear-gradient(180deg, #f5eedb 0%, #eadec2 100%);
  color: #21362a;
}
.pd-cta-buy {
  background: linear-gradient(135deg, #215942 0%, #163d2d 100%);
  color: #fffdf8;
}
.pd-cta-buy.promo-deal {
  background: linear-gradient(135deg, #dd5b2b 0%, #b83714 100%);
}
.pd-cta-cart[disabled],
.pd-cta-buy[disabled] {
  opacity: 0.45;
}
</style>
