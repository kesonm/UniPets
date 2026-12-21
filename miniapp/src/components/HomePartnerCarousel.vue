<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { defaultOffers, getHostOffers } from '../lib/partner-offers'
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

const firstPlan = computed(() => {
  const plan = offers.value[0] ?? defaultOffers[0]
  const priceYuan = plan.priceCents / 100
  const priceText = Number.isInteger(priceYuan) ? String(priceYuan) : priceYuan.toFixed(2).replace(/0$/, '')
  const discountLabel = (plan.percent / 10).toFixed(1).replace(/\.0$/, '') + '折'
  return {
    ...plan,
    priceText,
    discountLabel,
    tierCount: offers.value.length,
    benefits: [
      `全场商品享 ${discountLabel}`,
      '赠专属产品大礼包',
      '专属 1v1 顾问服务',
    ],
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
    :aria-label="'主理人入驻，' + firstPlan.label + ' ¥' + firstPlan.priceText + '起，' + firstPlan.benefits.join('，') + '，点击查看全部' + firstPlan.tierCount + '档套餐'"
    @tap="openPartner"
  >
    <image class="vip-bg" src="/static/home-partner-host.webp" mode="aspectFill" aria-hidden="true" />
    <view class="vip-scrim" aria-hidden="true" />

    <view class="vip-content">
      <view class="vip-top">
        <view class="vip-badge">
          <text class="vip-badge-star">✦</text>
          <text class="vip-badge-text">主理人入驻</text>
        </view>
        <text class="vip-tier-hint">共 {{ firstPlan.tierCount }} 档套餐 ›</text>
      </view>

      <view class="vip-main">
        <view class="vip-copy">
          <view class="vip-title-row">
            <text class="vip-title">{{ firstPlan.label }}</text>
            <view class="vip-price-wrap">
              <text class="vip-yen">¥</text>
              <text class="vip-price">{{ firstPlan.priceText }}</text>
              <text class="vip-unit">起</text>
            </view>
          </view>

          <view class="vip-benefits">
            <view v-for="perk in firstPlan.benefits" :key="perk" class="vip-perk-line">
              <text class="vip-check">✓</text>
              <text class="vip-perk-text">{{ perk }}</text>
            </view>
          </view>
        </view>

        <text class="vip-cta">立即开通 ›</text>
      </view>
    </view>
  </button>
</template>

<style scoped>
.partner-vip-card {
  position: relative;
  display: block;
  width: 100%;
  height: 152px;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid rgba(235, 206, 146, 0.56);
  border-radius: 20px;
  background: #142a1f;
  text-align: left;
  box-shadow: 0 14px 28px -18px rgba(14, 34, 24, 0.52);
  transition: transform 0.16s ease;
}
.partner-vip-card::after {
  border: 0;
}
.partner-vip-pressed {
  transform: scale(0.985);
}

.vip-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

/* 左侧柔暗遮罩承托文字，右侧通透展现丝绒礼盒与黑金爪印主理人卡 */
.vip-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    96deg,
    rgba(11, 27, 19, 0.9) 0%,
    rgba(13, 31, 22, 0.82) 44%,
    rgba(15, 34, 24, 0.36) 66%,
    rgba(15, 34, 24, 0.05) 100%
  );
  pointer-events: none;
}

.vip-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  width: 100%;
  height: 100%;
  padding: 10px 12px 11px;
  box-sizing: border-box;
}

.vip-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.vip-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2.5px 9px;
  border-radius: 999px;
  background: linear-gradient(135deg, rgba(235, 192, 108, 0.94) 0%, rgba(196, 144, 58, 0.94) 100%);
  border: 1px solid rgba(255, 239, 199, 0.52);
  box-shadow: 0 4px 10px -4px rgba(0, 0, 0, 0.4);
}
.vip-badge-star {
  color: #2b1a04;
  font-size: 9.5px;
  line-height: 1;
}
.vip-badge-text {
  color: #261603;
  font-size: 11px;
  font-weight: 850;
  letter-spacing: 0.3px;
  line-height: 16px;
}
.vip-tier-hint {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(12, 28, 20, 0.56);
  border: 1px solid rgba(244, 217, 158, 0.28);
  color: rgba(250, 236, 204, 0.92);
  font-size: 10px;
  font-weight: 700;
  line-height: 15px;
}

.vip-main {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}
.vip-copy {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 62%;
  min-width: 0;
}
.vip-title-row {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
}
.vip-title {
  color: #fffaf0;
  font-size: 17px;
  font-weight: 900;
  letter-spacing: 0.2px;
  line-height: 1.15;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
}
.vip-price-wrap {
  display: inline-flex;
  align-items: baseline;
  color: #f9db92;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
}
.vip-yen {
  font-size: 12px;
  font-weight: 800;
  margin-right: 0.5px;
}
.vip-price {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 23px;
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.5px;
}
.vip-unit {
  margin-left: 1.5px;
  font-size: 10px;
  font-weight: 700;
  color: rgba(249, 219, 146, 0.88);
}

.vip-benefits {
  display: flex;
  flex-direction: column;
  gap: 2.5px;
}
.vip-perk-line {
  display: flex;
  align-items: center;
  gap: 4px;
}
.vip-check {
  flex: none;
  color: #f6d381;
  font-size: 10px;
  font-weight: 900;
  line-height: 15px;
}
.vip-perk-text {
  color: rgba(248, 244, 234, 0.92);
  font-size: 11px;
  font-weight: 600;
  line-height: 15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
}

.vip-cta {
  flex: none;
  padding: 4px 11px;
  border-radius: 999px;
  background: linear-gradient(135deg, #fbe2a4 0%, #dfb052 100%);
  color: #281904;
  font-size: 11px;
  font-weight: 850;
  line-height: 16px;
  box-shadow: 0 6px 14px -6px rgba(0, 0, 0, 0.55);
}

@media (max-width: 350px) {
  .partner-vip-card {
    height: 144px;
  }
  .vip-title {
    font-size: 15.5px;
  }
  .vip-price {
    font-size: 20px;
  }
  .vip-perk-text {
    font-size: 10.5px;
  }
  .vip-cta {
    padding: 3.5px 9px;
    font-size: 10.5px;
  }
}
</style>
