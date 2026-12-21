<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref, watch } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import {
  compactYuan,
  discountFoldText,
  loadOffers,
  offerImage,
  openOffer,
  placements,
  promoPriceLabels,
  saveAmountText,
  type Offer,
  type OfferKind,
  type Placement,
} from '../../lib/promotions'
import { message } from '../../lib/client'

const placement = ref<Placement>('deal')
const kind = ref<OfferKind | ''>('')
const kinds = [
  { id: '', label: '全部' },
  { id: 'product', label: '商品' },
  { id: 'service', label: '门店服务' },
] as const
const items = ref<Offer[]>([])
const busy = ref(false)
const error = ref('')
const more = ref(false)
let page = 1
let revision = 0

const priceLabel = computed(() => promoPriceLabels[placement.value])
const heroMeta = computed(() =>
  placement.value === 'deal'
    ? {
        eyebrow: 'LIMITED DEAL · 限时直降',
        title: '今日特惠',
        subtitle: '精选宠物商品与门店服务 · 专享特惠直降价',
        ribbon: '特惠',
      }
    : {
        eyebrow: 'BESTSELLER · 口碑热卖',
        title: '今日爆款',
        subtitle: '人气宠物商品与门店服务 · 爆款直享好价',
        ribbon: '爆款',
      },
)

function itemFold(item: Offer) {
  return discountFoldText(item.priceCents, item.referenceCents)
}
function itemSave(item: Offer) {
  return saveAmountText(item.priceCents, item.referenceCents)
}

async function load(reset = false) {
  if (!reset && busy.value) return
  const current = ++revision
  if (reset) { items.value = []; more.value = false; page = 1 }
  busy.value = true
  error.value = ''
  try {
    const result = await loadOffers(placement.value, kind.value || undefined, page)
    if (revision === current) { items.value.push(...result.items); more.value = result.hasMore; page++ }
  } catch (cause) { if (revision === current) error.value = message(cause) }
  finally { if (revision === current) busy.value = false }
}
onLoad(options => {
  placement.value = options?.placement === 'hot' ? 'hot' : 'deal'
  uni.setNavigationBarTitle({ title: placements[placement.value] })
  void load(true)
})
watch(kind, () => load(true))
onReachBottom(() => { if (more.value) void load() })

const share = publicShare('offers', () => ({ title: placements[placement.value], params: { placement: placement.value } }))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view :class="['screen', 'offers', placement]">
    <view :class="['offers-hero', placement]">
      <view class="offers-hero-copy">
        <text class="offers-eyebrow">{{ heroMeta.eyebrow }}</text>
        <text class="offers-hero-title">{{ heroMeta.title }}</text>
        <text class="offers-hero-sub">{{ heroMeta.subtitle }}</text>
      </view>
    </view>

    <view class="offers-toolbar">
      <view class="filters" role="group" aria-label="筛选商品或服务">
        <button
          v-for="filter in kinds"
          :key="filter.label"
          :class="['filter', { active: kind === filter.id }]"
          :aria-pressed="kind === filter.id"
          @tap="kind = filter.id"
        >{{ filter.label }}</button>
      </view>
      <text v-if="items.length" class="offers-count">共展示 {{ items.length }}{{ more ? '+' : '' }} 项</text>
    </view>

    <view v-if="items.length" class="catalog">
      <button v-for="item in items" :key="item.id" class="offer" hover-class="offer-pressed" @tap="openOffer(item)">
        <view class="cover-wrap">
          <image class="cover" :src="offerImage(item)" mode="aspectFill" lazy-load />
          <text :class="['cover-ribbon', placement]">{{ heroMeta.ribbon }}</text>
          <text :class="['cover-kind', item.kind]">{{ item.kind === 'product' ? '商品' : '服务' }}</text>
        </view>

        <view class="copy">
          <text class="item-title">{{ item.title }}</text>
          <text v-if="item.provider" class="provider">{{ item.provider }}</text>

          <view v-if="itemFold(item) || itemSave(item)" class="promo-badges">
            <text v-if="itemFold(item)" :class="['promo-chip', 'fold', placement]">{{ itemFold(item) }}</text>
            <text v-if="itemSave(item)" :class="['promo-chip', 'save', placement]">{{ itemSave(item) }}</text>
          </view>

          <view class="offer-foot">
            <view class="price-box">
              <template v-if="item.priceCents !== null">
                <view class="price-main-line">
                  <text :class="['price-tag', placement]">{{ priceLabel }}</text>
                  <text :class="['price-yen', placement]">¥</text>
                  <text :class="['price-val', placement]">{{ compactYuan(item.priceCents) }}</text>
                </view>
                <text v-if="item.referenceCents" class="original">原价 ¥{{ compactYuan(item.referenceCents) }}</text>
              </template>
              <text v-else class="price-inquiry">到店咨询</text>
            </view>

            <text :class="['buy-btn', placement]">{{ item.kind === 'product' ? '马上抢' : '去预约' }}</text>
          </view>
        </view>
      </button>
    </view>

    <view v-if="error || busy || !items.length" :class="['state', { inline: items.length }]">
      <image
        v-if="!items.length"
        class="state-art"
        :src="placement === 'deal' ? '/static/icons/channel-shop.png' : '/static/icons/channel-services.png'"
        mode="aspectFit"
      />
      <template v-if="error">
        <text class="state-title">{{ items.length ? '更多内容加载失败' : '暂时无法读取' + placements[placement] }}</text>
        <text class="state-detail">{{ error }}</text>
        <button class="state-action" @tap="load()">重新加载</button>
      </template>
      <text v-else-if="busy" class="state-title">正在读取…</text>
      <text v-else class="state-title">今天暂无{{ placements[placement].slice(2) }}{{ kind === 'service' ? '门店服务' : kind === 'product' ? '商品' : '项目' }}</text>
    </view>
    <button v-else-if="more" class="more" @tap="load()">查看更多</button>
  </view>
</template>

<style scoped>
.offers {
  min-height: 100vh;
  padding: 14px 14px calc(70px + env(safe-area-inset-bottom));
  background: #faf7f1;
  color: #26362d;
}

.offers-hero {
  position: relative;
  overflow: hidden;
  margin-bottom: 14px;
  padding: 16px 16px 15px;
  border-radius: 20px;
  color: #fffdf8;
  box-shadow: 0 12px 26px -18px rgba(48, 25, 10, 0.45);
}
.offers-hero.deal {
  background: linear-gradient(135deg, #df5c24 0%, #b83714 62%, #8e240b 100%);
}
.offers-hero.hot {
  background: linear-gradient(135deg, #257a54 0%, #195c3f 62%, #11402c 100%);
}
.offers-hero-copy {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.offers-eyebrow {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 1px;
  color: rgba(255, 240, 206, 0.88);
}
.offers-hero-title {
  font-size: 22px;
  font-weight: 900;
  line-height: 1.2;
  letter-spacing: 0.4px;
}
.offers-hero-sub {
  margin-top: 2px;
  font-size: 12px;
  font-weight: 500;
  color: rgba(255, 249, 238, 0.88);
}

.offers-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin: 0 0 14px;
}
.filters {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 3px;
  border: 1px solid #e6e0d4;
  border-radius: 999px;
  background: #f1ede4;
}
.filter {
  min-width: 56px;
  min-height: 32px;
  margin: 0;
  padding: 4px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: #65695f;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 22px;
}
.filter::after { border: 0; }
.deal .filter.active {
  background: linear-gradient(135deg, #e05922 0%, #bf3b15 100%);
  color: #fffdf8;
  font-weight: 700;
}
.hot .filter.active {
  background: linear-gradient(135deg, #247852 0%, #17573b 100%);
  color: #fffdf8;
  font-weight: 700;
}
.offers-count {
  color: #888175;
  font-size: 11.5px;
  font-weight: 600;
}

.catalog {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.offer {
  display: flex;
  align-items: stretch;
  gap: 12px;
  width: 100%;
  min-width: 0;
  min-height: 124px;
  margin: 0;
  padding: 10px;
  text-align: left;
  border: 1px solid #ece5d8;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 8px 20px -16px rgba(42, 34, 24, 0.25);
  transition: transform 0.14s ease;
}
.offer::after { border: 0; }
.offer-pressed {
  transform: scale(0.985);
}

.cover-wrap {
  flex: none;
  width: 104px;
  height: 104px;
  align-self: center;
  border-radius: 14px;
  overflow: hidden;
  position: relative;
  background: #ece9df;
}
.cover {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.cover-ribbon {
  position: absolute;
  top: 0;
  left: 0;
  padding: 2px 7px 3px 6px;
  border-radius: 14px 0 10px 0;
  font-size: 10px;
  font-weight: 800;
  line-height: 14px;
  color: #fffdf8;
}
.cover-ribbon.deal {
  background: linear-gradient(135deg, #ea5d26 0%, #c43612 100%);
}
.cover-ribbon.hot {
  background: linear-gradient(135deg, #258057 0%, #16593c 100%);
}
.cover-kind {
  position: absolute;
  left: 5px;
  bottom: 5px;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(24, 30, 26, 0.72);
  color: #fffdf8;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 14px;
}

.copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  padding: 1px 2px 1px 0;
}
.item-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 15px;
  line-height: 1.35;
  font-weight: 800;
  color: #1f2e26;
}
.provider {
  max-width: 100%;
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #7c7a71;
  font-size: 11.5px;
  font-weight: 500;
}

.promo-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 6px;
}
.promo-chip {
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 800;
  line-height: 15px;
}
.promo-chip.fold.deal {
  background: #fff0e8;
  border: 1px solid rgba(214, 72, 28, 0.3);
  color: #c63814;
}
.promo-chip.save.deal {
  background: #fff8df;
  border: 1px solid rgba(214, 152, 24, 0.34);
  color: #9e6208;
}
.promo-chip.fold.hot {
  background: #eaf7f0;
  border: 1px solid rgba(35, 126, 86, 0.3);
  color: #196242;
}
.promo-chip.save.hot {
  background: #fff7df;
  border: 1px solid rgba(212, 152, 24, 0.34);
  color: #945c08;
}

.offer-foot {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin-top: auto;
  padding-top: 8px;
}
.price-box {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  font-variant-numeric: tabular-nums;
}
.price-main-line {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 3px;
}
.price-tag {
  padding: 1.5px 5px;
  border-radius: 5px;
  color: #fffdf8;
  font-size: 9.5px;
  font-weight: 800;
  line-height: 13px;
  align-self: center;
}
.price-tag.deal {
  background: linear-gradient(135deg, #eb5d27 0%, #c83814 100%);
}
.price-tag.hot {
  background: linear-gradient(135deg, #268259 0%, #175c3e 100%);
}
.price-yen {
  font-size: 12px;
  font-weight: 800;
  color: #c93914;
}
.price-val {
  font-size: 21px;
  font-weight: 900;
  line-height: 1;
  color: #c93914;
  letter-spacing: -0.3px;
}
.price-yen.hot,
.price-val.hot {
  color: #bf4416;
}
.original {
  margin-top: 2px;
  font-size: 11px;
  color: #968e82;
  font-weight: 500;
  text-decoration: line-through;
}
.price-inquiry {
  font-size: 13.5px;
  font-weight: 700;
  color: #8f6336;
}

.buy-btn {
  flex: none;
  padding: 6px 13px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
  line-height: 16px;
  color: #fffdf8;
  box-shadow: 0 6px 14px -8px rgba(180, 56, 18, 0.65);
}
.buy-btn.deal {
  background: linear-gradient(135deg, #ee652a 0%, #c83814 100%);
}
.buy-btn.hot {
  background: linear-gradient(135deg, #27845a 0%, #175d3e 100%);
  box-shadow: 0 6px 14px -8px rgba(22, 92, 62, 0.55);
}

.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 9px;
  min-height: 235px;
  padding: 30px 20px;
  border: 1px solid #e6e3d8;
  border-radius: 20px;
  background: #fffcf6;
}
.state.inline { min-height: 70px; margin-top: 12px; }
.state-art { width: 58px; height: 58px; margin-bottom: 4px; }
.state-title { color: #394c41; font-size: 15px; font-weight: 650; }
.state-detail { max-width: 100%; overflow-wrap: anywhere; font-size: 12px; color: #766b5e; }
.state-action, .more { border-radius: 20px; font-size: 13px; }
.state-action { min-height: 36px; margin-top: 6px; padding: 7px 18px; border: 0; color: #fffaf0; background: #395543; }
.more { margin: 12px auto; background: transparent; color: #4c624e; border-color: #d9ddd0; }
</style>
