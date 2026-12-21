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
    benefits: [`${discountLabel}购好物`, '赠大礼包', '1v1顾问'],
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
    :aria-label="'主理人入驻，' + firstPlan.label + ' ¥' + firstPlan.priceText + '起，' + firstPlan.benefits.join('、') + '，点击查看全部' + firstPlan.tierCount + '档套餐'"
    @tap="openPartner"
  >
    <image class="vip-bg" src="/static/home-partner-host.webp" mode="aspectFill" aria-hidden="true" />
    <view class="vip-scrim" aria-hidden="true" />

    <view class="vip-content">
      <view class="vip-eyebrow-row">
        <view class="vip-badge">
          <text class="vip-badge-star">✦</text>
          <text class="vip-badge-text">主理人入驻</text>
        </view>
        <text class="vip-tier-meta">{{ firstPlan.tierCount }}档权益</text>
      </view>

      <view class="vip-center">
        <text class="vip-title">{{ firstPlan.label }}</text>
        <view class="vip-price-cta">
          <view class="vip-price-wrap">
            <text class="vip-yen">¥</text>
            <text class="vip-price">{{ firstPlan.priceText }}</text>
            <text class="vip-unit">起</text>
          </view>
          <text class="vip-cta">去开通 ›</text>
        </view>
      </view>

      <view class="vip-perks-bar">
        <template v-for="(perk, idx) in firstPlan.benefits" :key="perk">
          <text v-if="idx > 0" class="vip-perk-sep">·</text>
          <text class="vip-perk-item">{{ perk }}</text>
        </template>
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
  border: 1px solid #e6dac2;
  border-radius: 20px;
  background: #f5eee0;
  text-align: left;
  box-shadow: 0 12px 26px -18px rgba(84, 62, 28, 0.28);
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

/* 左侧暖阳香槟奶油柔光承托深色字，右侧完全通透展示丝带礼盒与拉丝金爪印主理人卡 */
.vip-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    94deg,
    rgba(255, 250, 240, 0.92) 0%,
    rgba(255, 249, 237, 0.84) 40%,
    rgba(255, 249, 237, 0.34) 56%,
    rgba(255, 249, 237, 0) 72%
  );
  pointer-events: none;
}

.vip-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
  width: 62%;
  height: 100%;
  padding: 12px 8px 12px 14px;
  box-sizing: border-box;
}

.vip-eyebrow-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.vip-badge {
  display: inline-flex;
  align-items: center;
  gap: 3.5px;
  padding: 2.5px 9px;
  border-radius: 999px;
  background: linear-gradient(135deg, #1d4a36 0%, #143627 100%);
  box-shadow: 0 4px 10px -6px rgba(18, 52, 36, 0.55);
}
.vip-badge-star {
  color: #f6d78e;
  font-size: 9px;
  line-height: 1;
}
.vip-badge-text {
  color: #fae5b1;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.3px;
  line-height: 15px;
}
.vip-tier-meta {
  color: #7d6844;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 15px;
}

.vip-center {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.vip-title {
  color: #193729;
  font-size: 19px;
  font-weight: 900;
  letter-spacing: -0.2px;
  line-height: 1.15;
}
.vip-price-cta {
  display: flex;
  align-items: center;
  gap: 8px;
}
.vip-price-wrap {
  display: inline-flex;
  align-items: baseline;
  color: #a9510c;
  font-variant-numeric: tabular-nums;
}
.vip-yen {
  font-size: 13px;
  font-weight: 800;
  margin-right: 0.5px;
}
.vip-price {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 25px;
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.6px;
}
.vip-unit {
  margin-left: 1.5px;
  font-size: 10.5px;
  font-weight: 700;
  color: #8f5c2d;
}
.vip-cta {
  padding: 3.5px 10px;
  border-radius: 999px;
  background: linear-gradient(135deg, #21523c 0%, #153929 100%);
  color: #fbe4ab;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 15px;
  box-shadow: 0 5px 12px -6px rgba(18, 52, 36, 0.52);
}

.vip-perks-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 3.5px 8px;
  border-radius: 9px;
  background: rgba(255, 252, 245, 0.82);
  border: 1px solid rgba(196, 165, 108, 0.34);
  white-space: nowrap;
}
.vip-perk-item {
  color: #463924;
  font-size: 10px;
  font-weight: 750;
  line-height: 14px;
}
.vip-perk-sep {
  color: #b59254;
  font-size: 10px;
  font-weight: 900;
  line-height: 14px;
}

@media (max-width: 350px) {
  .partner-vip-card {
    height: 144px;
  }
  .vip-content {
    width: 64%;
    padding: 10px 6px 10px 12px;
  }
  .vip-title {
    font-size: 17px;
  }
  .vip-price {
    font-size: 22px;
  }
  .vip-perk-item {
    font-size: 9.5px;
  }
}
</style>
