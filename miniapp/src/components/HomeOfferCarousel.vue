<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { go } from '../lib/client'
import {
  compactYuan,
  discountFoldText,
  loadPromotionSummary,
  promoPriceLabels,
  saveAmountText,
  type Placement,
  type PromotionSummary,
} from '../lib/promotions'
import type { HomeLayout } from '../../../shared/home-layout.mjs'

const props = defineProps<{ active: boolean; lanes: HomeLayout['lanes'] }>()

const summary = ref<PromotionSummary | null>(null)
let fetching = false

async function refreshSummary() {
  if (fetching) return
  fetching = true
  try {
    summary.value = await loadPromotionSummary()
  } catch {
    /* keep previous summary or fallback copy */
  } finally {
    fetching = false
  }
}

watch(
  () => props.active,
  active => {
    if (active) void refreshSummary()
  },
  { immediate: true },
)

interface OfferBanner {
  id: Placement
  title: string
  priceLabel: string
  minPriceText: string
  originalText: string
  discountBadge: string
  subNote: string
  fallbackSubtitle: string
  cta: string
  image: string
}

function buildCard(id: Placement, title: string, fallbackSubtitle: string, cta: string, image: string): OfferBanner {
  const lane = summary.value?.[id]
  const minCents = lane?.minPriceCents ?? null
  const refCents = lane?.referenceCents ?? null
  const fold = discountFoldText(minCents, refCents)
  const save = saveAmountText(minCents, refCents)
  return {
    id,
    title,
    priceLabel: promoPriceLabels[id],
    minPriceText: minCents != null ? compactYuan(minCents) : '',
    originalText: minCents != null && refCents != null && refCents > minCents ? compactYuan(refCents) : '',
    discountBadge: fold ? `低至${fold}` : save,
    subNote: save && fold ? save : lane?.count ? `精选${lane.count}款好物服务` : fallbackSubtitle,
    fallbackSubtitle,
    cta,
    image,
  }
}

const cards = computed<OfferBanner[]>(() => {
  const list: OfferBanner[] = []
  if (props.lanes.deal.enabled) {
    list.push(buildCard('deal', '今日特惠', '商品服务 · 限时直降', '去抢购 ›', '/static/home-offer-deal.webp'))
  }
  if (props.lanes.hot.enabled) {
    list.push(buildCard('hot', '今日爆款', '口碑好物 · 热卖榜单', '去看看 ›', '/static/home-offer-hot.webp'))
  }
  return list
})
</script>

<template>
  <view v-if="cards.length" :class="['offer-grid', { single: cards.length === 1 }]">
    <button
      v-for="card in cards"
      :key="card.id"
      :class="['offer-banner', card.id]"
      hover-class="offer-banner-pressed"
      :aria-label="card.title + (card.minPriceText ? '，' + card.priceLabel + ' ' + card.minPriceText + '元起' : '，' + card.fallbackSubtitle)"
      @tap="go('offers', { placement: card.id })"
    >
      <image class="offer-bg" :src="card.image" mode="aspectFill" aria-hidden="true" />
      <view :class="['offer-scrim', card.id]" aria-hidden="true" />
      <view class="offer-content">
        <view class="offer-top">
          <text :class="['offer-badge', card.id]">{{ card.title }}</text>
          <text v-if="card.discountBadge" :class="['offer-discount-chip', card.id]">{{ card.discountBadge }}</text>
        </view>

        <view v-if="card.minPriceText" class="offer-bottom offer-bottom-promo">
          <view class="offer-price-strip">
            <text :class="['offer-price-tag', card.id]">{{ card.priceLabel }}</text>
            <view class="offer-price-nums">
              <text class="offer-yen">¥</text>
              <text class="offer-price-val">{{ card.minPriceText }}</text>
              <text class="offer-price-unit">起</text>
            </view>
            <text v-if="card.originalText" class="offer-price-orig">¥{{ card.originalText }}</text>
          </view>
          <view class="offer-foot-row">
            <text class="offer-sub-note">{{ card.subNote }}</text>
            <text :class="['offer-cta-pill', card.id]">{{ card.cta }}</text>
          </view>
        </view>

        <view v-else class="offer-bottom">
          <text class="offer-sub">{{ card.fallbackSubtitle }}</text>
          <text class="offer-cta">{{ card.cta }}</text>
        </view>
      </view>
    </button>
  </view>
</template>

<style scoped>
.offer-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.offer-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.offer-banner {
  position: relative;
  display: block;
  width: 100%;
  height: 146px;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid rgba(235, 227, 210, 0.92);
  border-radius: 20px;
  background: #27322a;
  text-align: left;
  box-shadow: 0 10px 24px -16px rgba(34, 44, 34, 0.34);
  transition: transform 0.16s ease;
}
.offer-banner::after {
  border: 0;
}
.offer-banner-pressed {
  transform: scale(0.98);
}

.offer-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.offer-scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.offer-scrim.deal {
  background: linear-gradient(
    180deg,
    rgba(46, 26, 12, 0.06) 0%,
    rgba(46, 24, 10, 0.14) 38%,
    rgba(58, 22, 8, 0.86) 80%,
    rgba(48, 17, 6, 0.94) 100%
  );
}
.offer-scrim.hot {
  background: linear-gradient(
    180deg,
    rgba(14, 38, 26, 0.06) 0%,
    rgba(14, 38, 26, 0.14) 38%,
    rgba(13, 42, 28, 0.86) 80%,
    rgba(10, 32, 21, 0.94) 100%
  );
}

.offer-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  width: 100%;
  height: 100%;
  padding: 9px 10px 10px;
  box-sizing: border-box;
}

.offer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}
.offer-badge {
  display: inline-block;
  flex: none;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.3px;
  line-height: 17px;
  color: #ffffff;
  box-shadow: 0 4px 10px -4px rgba(0, 0, 0, 0.35);
}
.offer-badge.deal {
  background: linear-gradient(135deg, #ea5f28 0%, #c43b16 100%);
  border: 1px solid rgba(255, 229, 194, 0.48);
}
.offer-badge.hot {
  background: linear-gradient(135deg, #258057 0%, #16593c 100%);
  border: 1px solid rgba(202, 242, 220, 0.44);
}

.offer-discount-chip {
  flex: none;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  line-height: 15px;
  letter-spacing: 0.2px;
  box-shadow: 0 4px 10px -4px rgba(0, 0, 0, 0.35);
}
.offer-discount-chip.deal {
  background: linear-gradient(135deg, #fff1c2 0%, #ffd57a 100%);
  color: #8f290a;
}
.offer-discount-chip.hot {
  background: linear-gradient(135deg, #fff2c6 0%, #f7cf6d 100%);
  color: #164830;
}

.offer-bottom {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  width: 100%;
}
.offer-bottom-promo {
  gap: 5px;
}

.offer-price-strip {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  width: 100%;
  font-variant-numeric: tabular-nums;
}
.offer-price-tag {
  flex: none;
  padding: 1.5px 5px;
  border-radius: 5px;
  font-size: 9.5px;
  font-weight: 800;
  line-height: 13px;
  align-self: center;
}
.offer-price-tag.deal {
  background: linear-gradient(135deg, #ff7038 0%, #e03d16 100%);
  color: #fffdf8;
}
.offer-price-tag.hot {
  background: linear-gradient(135deg, #f3c453 0%, #d99b26 100%);
  color: #21301b;
}

.offer-price-nums {
  display: inline-flex;
  align-items: baseline;
  color: #fff6db;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.42);
}
.offer-yen {
  font-size: 12px;
  font-weight: 800;
  margin-right: 0.5px;
}
.offer-price-val {
  font-size: 21px;
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.4px;
}
.offer-price-unit {
  margin-left: 1px;
  font-size: 10px;
  font-weight: 700;
  color: rgba(255, 244, 214, 0.9);
}
.offer-price-orig {
  font-size: 11px;
  font-weight: 600;
  color: rgba(255, 242, 224, 0.72);
  text-decoration: line-through;
  text-decoration-color: rgba(255, 226, 194, 0.85);
}

.offer-foot-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  width: 100%;
}
.offer-sub-note {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: rgba(255, 246, 232, 0.88);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 15px;
}
.offer-cta-pill {
  flex: none;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  line-height: 15px;
}
.offer-cta-pill.deal {
  background: rgba(255, 243, 224, 0.95);
  color: #b53612;
}
.offer-cta-pill.hot {
  background: rgba(244, 252, 246, 0.95);
  color: #16563a;
}

.offer-sub {
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 17px;
  letter-spacing: 0.1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.34);
}
.offer-cta {
  color: rgba(255, 250, 242, 0.88);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 14px;
}

@media (max-width: 350px) {
  .offer-banner {
    height: 136px;
  }
  .offer-badge {
    font-size: 10.5px;
    padding: 2px 8px;
  }
  .offer-price-val {
    font-size: 18px;
  }
  .offer-discount-chip {
    font-size: 9.5px;
    padding: 1.5px 5px;
  }
}
</style>
