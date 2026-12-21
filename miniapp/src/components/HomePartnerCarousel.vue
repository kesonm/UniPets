<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { defaultOffers, getHostOffers } from '../lib/partner-offers'
import type { HostTier } from '../../../shared/partners.mjs'
import { go } from '../lib/client'

const props = defineProps<{ active: boolean }>()
const offers = ref(defaultOffers)

watch(
  () => props.active,
  active => {
    if (active) void getHostOffers().then(value => { offers.value = value }).catch(() => {})
  },
  { immediate: true },
)

const tierBadge: Record<HostTier, string> = {
  star: 'STAR',
  platinum: 'PLATINUM',
  diamond: 'DIAMOND',
}

const firstPlan = computed(() => {
  const plan = offers.value[0] ?? defaultOffers[0]
  const priceYuan = plan.priceCents / 100
  const priceText = Number.isInteger(priceYuan) ? String(priceYuan) : priceYuan.toFixed(2).replace(/0$/, '')
  const discountLabel = (plan.percent / 10).toFixed(1).replace(/\.0$/, '') + '折'
  return {
    ...plan,
    priceText,
    discountLabel,
    badge: tierBadge[plan.id] ?? 'STAR',
    tierCount: offers.value.length,
  }
})

function openPartner() {
  go('partner', { type: 'host', tier: firstPlan.value.id })
}
</script>

<template>
  <button
    class="partner-vip-card"
    hover-class="partner-vip-pressed"
    :aria-label="'主理人入驻，' + firstPlan.label + ' ¥' + firstPlan.priceText + '，买商品享' + firstPlan.discountLabel + '，点击查看全部' + firstPlan.tierCount + '档套餐'"
    @tap="openPartner"
  >
    <view class="vip-glow-tr" aria-hidden="true" />
    <view class="vip-glow-bl" aria-hidden="true" />
    <view class="vip-ring" aria-hidden="true" />

    <view class="vip-inner">
      <view class="vip-head">
        <view class="vip-kicker">
          <text class="vip-star">✦</text>
          <text class="vip-kicker-text">主理人入驻 · {{ firstPlan.badge }}</text>
        </view>
        <text class="vip-more">共 {{ firstPlan.tierCount }} 档套餐 ›</text>
      </view>

      <view class="vip-body">
        <view class="vip-left">
          <text class="vip-title">{{ firstPlan.label }}</text>
          <view class="vip-perks">
            <text class="vip-perk-highlight">买商品享 {{ firstPlan.discountLabel }}</text>
            <text class="vip-perk-dot">·</text>
            <text class="vip-perk-sub">赠主理人产品礼包</text>
          </view>
        </view>

        <view class="vip-right">
          <view class="vip-price-wrap">
            <text class="vip-yen">¥</text>
            <text class="vip-price">{{ firstPlan.priceText }}</text>
            <text class="vip-unit">起</text>
          </view>
          <text class="vip-cta">立即开通 ›</text>
        </view>
      </view>
    </view>
  </button>
</template>

<style scoped>
.partner-vip-card {
  position: relative;
  display: block;
  width: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid rgba(235, 206, 146, 0.56);
  border-radius: 20px;
  background: linear-gradient(132deg, #1b382b 0%, #244a39 52%, #183126 100%);
  text-align: left;
  box-shadow: 0 14px 28px -18px rgba(18, 42, 30, 0.55);
  transition: transform 0.16s ease;
}
.partner-vip-card::after {
  border: 0;
}
.partner-vip-pressed {
  transform: scale(0.985);
}

.vip-glow-tr {
  position: absolute;
  top: -38px;
  right: -24px;
  width: 156px;
  height: 156px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(247, 211, 134, 0.34) 0%, rgba(247, 211, 134, 0.08) 46%, rgba(247, 211, 134, 0) 72%);
  pointer-events: none;
}
.vip-glow-bl {
  position: absolute;
  bottom: -46px;
  left: -20px;
  width: 132px;
  height: 132px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(124, 198, 158, 0.18) 0%, rgba(124, 198, 158, 0) 70%);
  pointer-events: none;
}
.vip-ring {
  position: absolute;
  right: 16px;
  bottom: -28px;
  width: 96px;
  height: 96px;
  border-radius: 50%;
  border: 1px solid rgba(245, 214, 148, 0.16);
  pointer-events: none;
}

.vip-inner {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 13px 15px 14px;
  box-sizing: border-box;
}

.vip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.vip-kicker {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2.5px 9px;
  border-radius: 999px;
  background: linear-gradient(135deg, rgba(244, 211, 139, 0.22) 0%, rgba(215, 169, 86, 0.16) 100%);
  border: 1px solid rgba(244, 211, 139, 0.36);
}
.vip-star {
  color: #f6d58b;
  font-size: 10px;
  line-height: 1;
}
.vip-kicker-text {
  color: #f9e2ab;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.4px;
  line-height: 15px;
}
.vip-more {
  color: rgba(246, 232, 200, 0.8);
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
}

.vip-body {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}
.vip-left {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1;
}
.vip-title {
  color: #fffaf0;
  font-size: 19px;
  font-weight: 900;
  letter-spacing: 0.2px;
  line-height: 1.2;
}
.vip-perks {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}
.vip-perk-highlight {
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(246, 213, 139, 0.18);
  color: #fae1a4;
  font-size: 11px;
  font-weight: 750;
  line-height: 15px;
}
.vip-perk-dot {
  color: rgba(246, 224, 178, 0.45);
  font-size: 11px;
}
.vip-perk-sub {
  color: rgba(235, 245, 238, 0.82);
  font-size: 11px;
  font-weight: 500;
  line-height: 15px;
}

.vip-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  flex: none;
}
.vip-price-wrap {
  display: flex;
  align-items: baseline;
  color: #f8d88d;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
}
.vip-yen {
  font-size: 13px;
  font-weight: 800;
  margin-right: 1px;
}
.vip-price {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 27px;
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.6px;
}
.vip-unit {
  margin-left: 2px;
  font-size: 10.5px;
  font-weight: 700;
  color: rgba(248, 216, 141, 0.85);
}
.vip-cta {
  padding: 4px 11px;
  border-radius: 999px;
  background: linear-gradient(135deg, #f7d992 0%, #dfb052 100%);
  color: #2c1e08;
  font-size: 11px;
  font-weight: 850;
  line-height: 16px;
  box-shadow: 0 6px 14px -8px rgba(0, 0, 0, 0.45);
}

@media (max-width: 350px) {
  .vip-inner {
    padding: 12px 13px;
  }
  .vip-title {
    font-size: 17px;
  }
  .vip-price {
    font-size: 23px;
  }
}
</style>
