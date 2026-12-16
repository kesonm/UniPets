<script setup lang="ts">
import { computed, ref } from 'vue'
import { dailyPoints as defaultPoints } from '../../../../shared/partners.mjs'
import { claimDailyPoints, setCheckedInToday } from '../../lib/companion'
import { api, confirm, go, productCover, toast, user } from '../../lib/client'
import { money, newOrderKey } from '../../lib/cart'
import { pageLoad, submitAction } from '../../lib/page'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'

interface Reward {
  id: string
  title: string
  provider: string
  points: number
  skuId: string | null
  skuName: string | null
  unitCents: number
}
interface Summary {
  dailyPoints?: number
  balance: number
  checkedIn: boolean
  items: Reward[]
}

const summary = ref<Summary | null>(null)
const dailyPoints = computed(() => summary.value?.dailyPoints ?? defaultPoints)
const failedCovers = ref<Record<string, boolean>>({})

const { error, loading, refresh } = pageLoad(
  async () => {
    const uid = user.value?.id
    summary.value = null
    if (uid) {
      const result = await api<Summary>('/h5/catalog/partners/rewards')
      if (uid !== user.value?.id) return
      summary.value = result
      setCheckedInToday(Boolean(summary.value.checkedIn))
      failedCovers.value = {}
    }
  },
  () => {
    submitError.value = ''
    summary.value = null
  },
)

const { error: submitError, busy, run } = submitAction()

function checkin() {
  const current = summary.value
  if (current) return run(() => claimDailyPoints(current))
}

function redeem(item: Reward) {
  return run(async () => {
    const owner = user.value?.id
    if (
      !owner ||
      !(await confirm(
        '兑换商品',
        '使用 ' + item.points + ' 积分兑换「' + item.title + (item.skuName ? ' · ' + item.skuName : '') + '」？',
      ))
    )
      return
    if (owner !== user.value?.id) return
    const key = ['petcloud.redeem', owner, item.id, item.skuId ?? '', item.points, item.unitCents].join('.')
    const requestKey = uni.getStorageSync(key) || newOrderKey()
    uni.setStorageSync(key, requestKey)
    await api('/h5/orders', 'POST', {
      requestKey,
      points: item.points,
      items: [{ itemId: item.id, skuId: item.skuId, quantity: 1, unitCents: item.unitCents }],
    })
    uni.removeStorageSync(key)
    toast('商品已兑换，可在订单中查看')
    await refresh()
  })
}

function openProduct(item: Reward) {
  go('directory', { module: 'shop', id: item.id })
}
</script>

<template>
  <view class="rewards-page">
    <view v-if="!user" class="rewards-guest">
      <view class="guest-hero">
        <text class="hero-kicker">✦ DAILY REWARDS</text>
        <text class="guest-title">每日签到 · 积分兑好礼</text>
        <text class="guest-sub">登录后每天签到可领积分，直接兑换精选宠物商品</text>
      </view>
      <LoginCard />
    </view>

    <template v-else>
      <LoadState :loading="loading && !summary" :error="error" @retry="refresh" />

      <template v-if="summary">
        <!-- 顶部深墨绿 + 暖金积分签到主卡 -->
        <view class="checkin-hero">
          <view class="hero-glow" aria-hidden="true" />
          <view class="hero-ring ring-one" aria-hidden="true" />
          <view class="hero-ring ring-two" aria-hidden="true" />

          <view class="hero-top">
            <text class="hero-kicker">✦ DAILY REWARDS</text>
            <button class="hero-order-pill" hover-class="tap-pressed" @tap="go('order-list')">
              <text>我的订单 ›</text>
            </button>
          </view>

          <view class="hero-main">
            <view class="balance-wrap">
              <text class="balance-label">我的可用积分</text>
              <view class="balance-row">
                <text class="balance-num">{{ summary.balance }}</text>
                <text class="balance-unit">分</text>
              </view>
            </view>

            <button
              :class="['hero-checkin-btn', { done: summary.checkedIn }]"
              hover-class="tap-pressed"
              :loading="busy"
              :disabled="busy || summary.checkedIn"
              @tap="checkin"
            >
              {{ summary.checkedIn ? '今日已签到 ✓' : '签到 +' + dailyPoints }}
            </button>
          </view>

          <view class="hero-rule-bar">
            <text class="hero-rule-dot">✦</text>
            <text class="hero-rule-text">每日签到可得 {{ dailyPoints }} 积分 · 积分可直接全额兑换下方好物</text>
          </view>
        </view>

        <text v-if="submitError" class="submit-error">{{ submitError }}</text>

        <!-- 积分兑商品列表 -->
        <view class="rewards-section">
          <view class="section-head">
            <view class="section-title-wrap">
              <view class="section-accent" aria-hidden="true" />
              <text class="section-title">积分兑商品</text>
            </view>
            <text class="section-badge">{{ summary.items.length }} 款可兑</text>
          </view>

          <view v-if="!summary.items.length" class="empty-card">
            <text class="empty-icon" aria-hidden="true">🎁</text>
            <text class="empty-title">暂无可兑换商品</text>
            <text class="empty-sub">先坚持每日签到攒积分，好物上新后即可立即兑换</text>
          </view>

          <view v-else class="reward-list">
            <view
              v-for="item in summary.items"
              :key="item.id + ':' + (item.skuId || '')"
              class="reward-card"
            >
              <view class="reward-thumb-wrap" @tap="openProduct(item)">
                <image
                  v-if="!failedCovers[item.id]"
                  class="reward-thumb"
                  :src="productCover(item.id)"
                  mode="aspectFill"
                  lazy-load
                  @error="failedCovers[item.id] = true"
                />
                <view v-else class="reward-thumb reward-fallback">🎁</view>
              </view>

              <view class="reward-body" @tap="openProduct(item)">
                <text class="reward-title">{{ item.title }}</text>
                <view class="reward-meta">
                  <text v-if="item.provider" class="reward-provider">{{ item.provider }}</text>
                  <text v-if="item.skuName" class="reward-sku">{{ item.skuName }}</text>
                </view>
                <view class="reward-price-row">
                  <view class="reward-points-wrap">
                    <text class="reward-points">{{ item.points }}</text>
                    <text class="reward-points-unit">积分</text>
                  </view>
                  <text v-if="item.unitCents > 0" class="reward-ref">价值 {{ money(item.unitCents).replace(/\.00$/, '') }}</text>
                </view>
              </view>

              <button
                :class="['redeem-btn', { insufficient: summary.balance < item.points }]"
                hover-class="tap-pressed"
                :disabled="busy || summary.balance < item.points"
                @tap.stop="redeem(item)"
              >
                {{ summary.balance < item.points ? '积分不足' : '立即兑换' }}
              </button>
            </view>
          </view>
        </view>
      </template>
    </template>
  </view>
</template>

<style scoped>
.rewards-page {
  min-height: 100vh;
  padding: 14px 16px calc(40px + env(safe-area-inset-bottom, 0px));
  background: #faf8f2;
  color: #213026;
  box-sizing: border-box;
}

.rewards-guest {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.guest-hero {
  padding: 20px 18px;
  border-radius: 22px;
  background: linear-gradient(135deg, #1b382c 0%, #2a5341 60%, #1d3c2f 100%);
  color: #fffaf0;
}
.guest-title {
  display: block;
  margin-top: 8px;
  font-size: 20px;
  font-weight: 850;
}
.guest-sub {
  display: block;
  margin-top: 5px;
  color: rgba(235, 243, 228, 0.82);
  font-size: 12px;
  line-height: 1.5;
}

/* 顶部签到主卡 */
.checkin-hero {
  position: relative;
  overflow: hidden;
  padding: 18px 18px 14px;
  border: 1px solid rgba(235, 205, 140, 0.36);
  border-radius: 22px;
  background: linear-gradient(132deg, #1b382c 0%, #2a5543 56%, #183227 100%);
  color: #fffaf0;
  box-shadow: 0 16px 30px -20px rgba(20, 44, 33, 0.6);
}
.hero-glow {
  position: absolute;
  top: -40px;
  right: 20px;
  width: 150px;
  height: 150px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(246, 212, 138, 0.28) 0%, rgba(246, 212, 138, 0) 70%);
  pointer-events: none;
}
.hero-ring {
  position: absolute;
  border-radius: 50%;
  border: 1px solid rgba(246, 216, 154, 0.14);
  pointer-events: none;
}
.ring-one { right: -34px; bottom: -56px; width: 158px; height: 158px; }
.ring-two { right: -2px; bottom: -26px; width: 98px; height: 98px; border-color: rgba(246, 216, 154, 0.22); }

.hero-top {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.hero-kicker {
  display: inline-block;
  padding: 2px 8px;
  border: 1px solid rgba(247, 217, 152, 0.38);
  border-radius: 999px;
  background: rgba(247, 217, 152, 0.14);
  color: #f8dfa0;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.6px;
}
.hero-order-pill {
  display: inline-flex;
  align-items: center;
  height: 26px;
  margin: 0;
  padding: 0 11px;
  border: 1px solid rgba(255, 250, 240, 0.22);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  color: #f6efe0;
  font-size: 11px;
  font-weight: 650;
}
.hero-order-pill::after { border: 0; }

.hero-main {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
}
.balance-wrap {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.balance-label {
  color: rgba(235, 243, 228, 0.78);
  font-size: 12px;
  font-weight: 550;
}
.balance-row {
  display: flex;
  align-items: baseline;
  gap: 4px;
}
.balance-num {
  color: #fae1a4;
  font-size: 38px;
  font-weight: 850;
  line-height: 1.05;
  letter-spacing: -1px;
  font-variant-numeric: tabular-nums;
}
.balance-unit {
  color: rgba(250, 225, 164, 0.82);
  font-size: 13px;
  font-weight: 700;
}

.hero-checkin-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 38px;
  margin: 0;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #f8e2aa 0%, #e1b55d 100%);
  color: #2b2310;
  font-size: 13.5px;
  font-weight: 850;
  white-space: nowrap;
  box-shadow: 0 8px 18px -8px rgba(0, 0, 0, 0.45);
}
.hero-checkin-btn::after { border: 0; }
.hero-checkin-btn.done {
  background: rgba(255, 255, 255, 0.16);
  color: #dceee0;
  border: 1px solid rgba(220, 238, 224, 0.28);
  box-shadow: none;
}

.hero-rule-bar {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 14px;
  padding-top: 11px;
  border-top: 1px solid rgba(247, 217, 152, 0.16);
}
.hero-rule-dot {
  color: #f6d68e;
  font-size: 10px;
}
.hero-rule-text {
  color: rgba(235, 243, 228, 0.78);
  font-size: 11px;
  line-height: 1.4;
}

.submit-error {
  display: block;
  margin-top: 12px;
  padding: 9px 12px;
  border: 1px solid #f0d0c7;
  border-radius: 12px;
  background: #fdf1ee;
  color: #a63d28;
  font-size: 12px;
}

/* 兑换列表区 */
.rewards-section {
  margin-top: 18px;
}
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  padding: 0 2px;
}
.section-title-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
}
.section-accent {
  width: 3.5px;
  height: 15px;
  border-radius: 999px;
  background: linear-gradient(180deg, #3b6b4c 0%, #86b064 100%);
}
.section-title {
  color: #1f2e24;
  font-size: 16px;
  font-weight: 800;
}
.section-badge {
  padding: 2px 9px;
  border-radius: 999px;
  background: #eef3e8;
  color: #426448;
  font-size: 11px;
  font-weight: 650;
}

.empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 40px 20px;
  border: 1px solid #eee9dc;
  border-radius: 20px;
  background: #ffffff;
  text-align: center;
}
.empty-icon { font-size: 34px; line-height: 1; }
.empty-title { color: #26362b; font-size: 15px; font-weight: 750; }
.empty-sub { color: #7b8376; font-size: 12px; line-height: 1.5; }

.reward-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.reward-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: 1px solid #eee9dc;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 10px 24px -20px rgba(42, 56, 44, 0.18);
}
.reward-thumb-wrap {
  flex: none;
  width: 72px;
  height: 72px;
  overflow: hidden;
  border-radius: 13px;
  background: #f3efe6;
}
.reward-thumb {
  display: block;
  width: 100%;
  height: 100%;
}
.reward-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 26px;
}

.reward-body {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.reward-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  color: #1f2d24;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.35;
}
.reward-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}
.reward-provider {
  color: #777f72;
  font-size: 11px;
}
.reward-sku {
  padding: 1px 6px;
  border-radius: 6px;
  background: #f4f2ea;
  color: #666c5f;
  font-size: 10px;
  font-weight: 600;
}
.reward-price-row {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-top: 2px;
}
.reward-points-wrap {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  color: #c24b1d;
}
.reward-points {
  font-size: 17px;
  font-weight: 850;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.reward-points-unit {
  font-size: 10.5px;
  font-weight: 750;
}
.reward-ref {
  color: #93988c;
  font-size: 10.5px;
  text-decoration: line-through;
}

.redeem-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  margin: 0;
  padding: 0 13px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #2d5943 0%, #1f4232 100%);
  color: #fffdf6;
  font-size: 11.5px;
  font-weight: 750;
  white-space: nowrap;
  box-shadow: 0 6px 14px -8px rgba(26, 58, 42, 0.6);
}
.redeem-btn::after { border: 0; }
.redeem-btn.insufficient {
  background: #f0eee6;
  color: #93988c;
  box-shadow: none;
}

.tap-pressed {
  opacity: 0.8;
  transform: scale(0.97);
}
</style>
