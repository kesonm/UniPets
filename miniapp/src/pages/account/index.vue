<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShareAppMessage } from '@dcloudio/uni-app'
import type { H5Order, WalletSummary } from '../../../../src/h5/business'
import type { BoundStore, PersonalContentCounts, PersonalContentTab } from '../../../../src/h5/types'
import { api, go, loggingIn, user } from '../../lib/client'
import { canUseCustomDeskPet, deskPetMembership, deskPetSlots } from '../../lib/desk-pet'
import { pageLoad } from '../../lib/page'
import { useTabPage } from '../../lib/tab-page'
import { orderShortcuts, type OrderFilter } from '../../lib/orders'
import AccountAvatar from '../../components/AccountAvatar.vue'
import LoginDialog from '../../components/LoginDialog.vue'
import UiIcon from '../../components/UiIcon.vue'

type StatItem = { id: string; label: string; value: number | string; icon?: string; run: () => void }
type FunctionItem = { id: string; title: string; icon?: string }

const tabLayout = useTabPage('pages/account/index')
const loginDialog = ref(false)
const points = ref(0)
const orders = ref<H5Order[]>([])
const emptyCounts: PersonalContentCounts = { published: 0, likes: 0, favorites: 0, receivedLikes: 0 }
const counts = ref<PersonalContentCounts>(emptyCounts)

const statItems = computed<StatItem[]>(() => [
  { id: 'points', label: '积分', value: points.value, icon: 'account-assets', run: () => go('rewards') },
  { id: 'published', label: '发布', value: counts.value.published, icon: 'account-published', run: () => openContent('published') },
  { id: 'received-likes', label: '获赞', value: counts.value.receivedLikes ?? '—', run: () => openContent('receivedLikes') },
])

const orderItems = computed(() => {
  const totals = { submitted: 0, confirmed: 0, completed: 0, support: 0 }
  for (const order of orders.value) {
    if (order.status === 'submitted') totals.submitted++
    else if (order.status === 'confirmed') totals.confirmed++
    else if (order.status === 'completed') totals.completed++
    if (order.status !== 'cancelled' && order.supportMessage && !order.supportResolved) totals.support++
  }
  return orderShortcuts.map(item => ({ ...item, count: totals[item.id] }))
})

const myStore = ref<BoundStore>()
const functionItems = computed<FunctionItem[]>(() => [
  { id: 'appointments', title: '预约记录', icon: 'account-appointments' },
  { id: 'learning', title: '我的课程', icon: 'account-learning' },
  { id: 'likes', title: '我的点赞' },
  { id: 'favorites', title: '我的收藏', icon: 'account-favorites' },
  { id: 'help', title: '帮助与客服', icon: 'account-help' },
  { id: 'institutions', title: myStore.value ? '商家门户' : '商家入驻', icon: 'entry-shop' },
])

const { error: loadError, refresh } = pageLoad(async () => {
  const owner = user.value?.id
  if (!owner) {
    points.value = 0
    orders.value = []
    counts.value = emptyCounts
    return
  }
  const [content, orderResult, wallet, stores] = await Promise.all([
    api<{ counts: PersonalContentCounts }>('/h5/posts/mine/counts'),
    api<{ orders: H5Order[] }>('/h5/orders').catch(() => ({ orders: [] as H5Order[] })),
    api<WalletSummary>('/h5/wallet').catch(() => null),
    api<{stores:BoundStore[]}>('/h5/catalog/stores/mine'),
  ])
  if (user.value?.id !== owner) return
  myStore.value = stores.stores[0]
  counts.value = content.counts
  orders.value = orderResult.orders
  points.value = wallet?.balances.points || 0
}, () => {
  myStore.value=undefined
  points.value = 0
  orders.value = []
  counts.value = emptyCounts
})

function requireLogin() {
  if (user.value) return true
  loginDialog.value = true
  return false
}

function editProfile() {
  if (requireLogin()) go('profile')
}

function openDeskPet() {
  if (requireLogin()) go('profile', { panel: 'desk-pet' })
}

const deskPetHint = computed(() => {
  if (canUseCustomDeskPet.value && deskPetSlots.value === 0) return '生成名额已用完，可切换已有桌宠'
  switch (deskPetMembership.value?.status) {
    case 'expired': return '会员已到期，已切回默认橘猫'
    case 'paid': return '用猫狗照片生成专属桌宠'
    case 'trial': return '3 个月免费试用中'
    default: return '新老用户均可免费试用 3 个月'
  }
})

function openContent(tab: PersonalContentTab) {
  if (requireLogin()) go('my-content', { tab })
}

function openOrders(filter: OrderFilter) {
  if (requireLogin()) go('order-list', { filter })
}

function openInstitutionHub() {
  if (!requireLogin()) return
  if (myStore.value) go('storefront',{id:myStore.value.id,...(!myStore.value.enabled && {tab:'manage'})})
  else go('institution-hub')
}

function openActivity(panel: 'appointments' | 'learning' | 'assets') {
  if (requireLogin()) go('activity', { panel })
}

function openFunction(item: FunctionItem) {
  if (item.id === 'appointments') return openActivity('appointments')
  if (item.id === 'learning') return openActivity('learning')
  if (item.id === 'likes' || item.id === 'favorites') return openContent(item.id)
  if (item.id === 'institutions') return openInstitutionHub()
  if (item.id === 'help') go('support')
}

onShareAppMessage(() => ({
  title: '拼宠宠 · 记录和宠物的每一天',
  path: '/pages/home/index',
}))
</script>

<template>
  <view class="account-page tab-screen" :style="tabLayout">
    <view class="account-hero-bg" aria-hidden="true">
      <view class="hero-orb orb-left" />
      <view class="hero-orb orb-right" />
    </view>

    <view class="account-head">
      <view class="tab-leading account-profile">
        <button id="account-avatar" class="account-avatar-button" :aria-label="user ? '编辑资料' : '点击登录'" @tap="editProfile">
          <AccountAvatar :size="56" />
        </button>
        <button class="account-identity" @tap="editProfile">
          <text class="account-name">{{ user?.displayName || '未登录' }}</text>
          <text v-if="user?.publicId" class="account-id">ID {{ user.publicId }}</text>
          <text v-else-if="!user" class="account-id">登录后同步宠物档案</text>
        </button>
        <button v-if="!user" id="open-wechat-login" class="account-login" hover-class="tap-pressed" :loading="loggingIn" :disabled="loggingIn" @tap="loginDialog = true">登录 / 注册</button>
        <button v-else id="edit-account-profile" class="account-settings" hover-class="tap-pressed" aria-label="编辑资料与设置" @tap="editProfile">
          <UiIcon name="account-settings" :size="18" />
        </button>
      </view>

      <view class="account-stats">
        <button v-for="item in statItems" :id="'account-stat-' + item.id" :key="item.id" class="account-stat" hover-class="tap-pressed" :aria-label="item.label + ' ' + item.value" @tap="item.run">
          <text class="account-stat-value">{{ item.value }}</text>
          <view class="account-stat-meta">
            <UiIcon v-if="item.icon" :name="item.icon" :size="13" />
            <text v-else class="account-stat-heart" aria-hidden="true">♡</text>
            <text class="account-stat-label">{{ item.label }}</text>
          </view>
        </button>
      </view>
    </view>

    <view class="account-content">
      <view v-if="loadError" class="account-error">
        <text class="error">{{ loadError }}</text>
        <button class="text-button" @tap="refresh">重试</button>
      </view>

      <button id="account-desk-pet" class="account-card desk-pet-link" hover-class="tap-pressed" @tap="openDeskPet">
        <image class="desk-pet-cover" src="/static/desk-pets/system-tabby-cat-avatar.png" mode="aspectFit" />
        <view class="grow">
          <text class="account-section-title">AI 桌宠</text>
          <text class="sub">{{ deskPetHint }}</text>
        </view>
        <text>{{ deskPetMembership?.status === 'expired' ? '查看会员' : deskPetSlots === 0 ? '我的桌宠' : '去定制' }}</text>
        <UiIcon name="right" :size="11" />
      </button>

      <view class="account-card account-orders">
        <view class="account-section-head">
          <view class="section-title-wrap">
            <view class="section-accent" aria-hidden="true" />
            <text class="account-section-title">我的订单</text>
          </view>
          <button id="account-order-all" class="account-section-more" hover-class="tap-pressed" @tap="openOrders('all')">
            <text>{{ orders.length ? '全部 ' + orders.length + ' 笔' : '全部订单' }}</text>
            <UiIcon name="right" :size="10" />
          </button>
        </view>
        <view class="account-order-grid">
          <button v-for="item in orderItems" :id="'account-order-' + item.id" :key="item.id" class="account-order-item" hover-class="tap-pressed" :aria-label="item.label + ' ' + item.count + ' 笔，查看订单'" @tap="openOrders(item.id)">
            <view class="account-order-icon">
              <UiIcon v-if="item.icon" :name="item.icon" :size="20" />
              <text v-else class="account-order-done" aria-hidden="true">✓</text>
              <text v-if="item.count" class="account-order-count">{{ item.count > 99 ? '99+' : item.count }}</text>
            </view>
            <text class="account-order-label">{{ item.label }}</text>
          </button>
        </view>
      </view>

      <view class="account-card account-functions">
        <view class="account-section-head">
          <view class="section-title-wrap">
            <view class="section-accent" aria-hidden="true" />
            <text class="account-section-title">常用工具</text>
          </view>
        </view>
        <view class="account-function-grid">
          <button
            v-for="item in functionItems"
            :id="'account-function-' + item.id"
            :key="item.id"
            class="account-function-item"
            hover-class="tap-pressed"
            @tap="openFunction(item)"
          >
            <view class="account-function-icon" :class="'tool-' + item.id">
              <UiIcon v-if="item.icon" :name="item.icon" :size="21" />
              <text v-else class="account-tool-heart" aria-hidden="true">♡</text>
            </view>
            <text class="account-function-title">{{ item.title }}</text>
          </button>
        </view>
      </view>
    </view>

    <LoginDialog v-if="loginDialog" @close="loginDialog = false" />
  </view>
</template>

<style scoped>
.account-page {
  position: relative;
  max-width: 500px;
  min-height: 100vh;
  margin: auto;
  overflow-x: hidden;
  background: #faf8f2;
  color: #213026;
}

.account-hero-bg {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 230px;
  overflow: hidden;
  background: linear-gradient(180deg, #eaf3e2 0%, #f4f7ec 55%, #faf8f2 100%);
  pointer-events: none;
}
.hero-orb {
  position: absolute;
  border-radius: 50%;
}
.orb-left {
  top: -54px;
  left: -38px;
  width: 190px;
  height: 190px;
  background: radial-gradient(circle, rgba(167, 206, 138, 0.34) 0%, rgba(167, 206, 138, 0) 70%);
}
.orb-right {
  top: -28px;
  right: -36px;
  width: 175px;
  height: 175px;
  background: radial-gradient(circle, rgba(244, 210, 140, 0.3) 0%, rgba(244, 210, 140, 0) 70%);
}

.account-head {
  position: relative;
  z-index: 2;
  padding: var(--tab-start, 10px) 16px 0;
}
.account-profile {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 2px;
}
.account-avatar-button {
  flex: none;
  margin: 0;
  padding: 3px;
  border: 0;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 8px 20px -10px rgba(34, 58, 38, 0.28), 0 0 0 1px rgba(212, 224, 198, 0.7);
}
.account-avatar-button::after { border: 0; }
.account-identity {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 48px;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 4px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
}
.account-identity::after { border: 0; }
.account-name, .account-id {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-name {
  color: #1e2d23;
  font-size: 21px;
  font-weight: 850;
  letter-spacing: -0.3px;
  line-height: 1.25;
}
.account-id {
  color: #6b7668;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
}
.account-login {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  margin: 0;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #2d5943 0%, #1f4232 100%);
  color: #fffdf6;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.2px;
  white-space: nowrap;
  box-shadow: 0 8px 18px -10px rgba(26, 58, 42, 0.65);
}
.account-login::after { border: 0; }
.account-settings {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(212, 222, 200, 0.9);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: 0 4px 12px -6px rgba(34, 56, 38, 0.16);
}
.account-settings::after { border: 0; }

.account-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: 16px;
  padding: 14px 4px;
  border: 1px solid #ebe6d8;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 12px 26px -20px rgba(34, 54, 38, 0.22);
}
.account-stat {
  position: relative;
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  margin: 0;
  padding: 2px 4px;
  border: 0;
  border-radius: 12px;
  background: transparent;
}
.account-stat::after { border: 0; }
.account-stat + .account-stat::before {
  content: '';
  position: absolute;
  left: 0;
  top: 20%;
  bottom: 20%;
  width: 1px;
  background: linear-gradient(180deg, rgba(224, 219, 204, 0) 0%, #e4dfd1 50%, rgba(224, 219, 204, 0) 100%);
}
.account-stat-value {
  max-width: 100%;
  color: #1e2f24;
  font-size: 21px;
  font-weight: 850;
  line-height: 1.15;
  letter-spacing: -0.4px;
  font-variant-numeric: tabular-nums;
}
.account-stat-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.account-stat-label {
  color: #747c6f;
  font-size: 11.5px;
  font-weight: 550;
  line-height: 1.2;
}
.account-stat-heart {
  height: 13px;
  color: #3f6a4d;
  font-size: 14px;
  line-height: 13px;
}

.account-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px 20px;
}
.account-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid #f0d3cb;
  border-radius: 14px;
  background: #fdf1ee;
}

.account-card {
  padding: 14px 16px 16px;
  border: 1px solid #eee9dc;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: 0 10px 26px -20px rgba(42, 56, 44, 0.18);
}
.desk-pet-link {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 16px 10px 12px;
  background: linear-gradient(110deg, #fff6de, #fffdf7);
  text-align: left;
}
.desk-pet-cover { width: 46px; height: 46px; }
.desk-pet-link .sub { margin-top: 2px; font-weight: 500; }
.account-section-head {
  display: flex;
  min-height: 30px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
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
.account-section-title {
  color: #1f2e24;
  font-size: 15.5px;
  font-weight: 800;
  letter-spacing: -0.2px;
  line-height: 1.3;
}
.account-section-more {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 26px;
  margin: 0;
  padding: 0 10px;
  border: 0;
  border-radius: 999px;
  background: #f5f3ec;
  color: #6a7265;
  font-size: 11.5px;
  font-weight: 600;
}
.account-section-more::after { border: 0; }

.account-order-grid, .account-function-grid { display: grid; }
.account-order-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}
.account-order-item, .account-function-item {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  margin: 0;
  padding: 8px 2px 6px;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: #2c382f;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
}
.account-order-item::after, .account-function-item::after { border: 0; }

.account-order-icon {
  position: relative;
  display: flex;
  width: 40px;
  height: 40px;
  align-items: center;
  justify-content: center;
  border-radius: 14px;
  background: #f5f8f1;
  border: 1px solid #e9efe1;
}
.account-order-done {
  width: 20px;
  height: 20px;
  border: 1.6px solid #2e5942;
  border-radius: 50%;
  color: #2e5942;
  font-size: 12px;
  font-weight: 800;
  line-height: 17px;
  text-align: center;
}
.account-order-count {
  position: absolute;
  top: -5px;
  right: -5px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  box-sizing: border-box;
  border: 1.5px solid #ffffff;
  border-radius: 999px;
  background: #c94828;
  color: #ffffff;
  font-size: 9.5px;
  font-weight: 750;
  line-height: 14px;
  text-align: center;
  white-space: nowrap;
}

.account-function-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 6px;
}
.account-function-icon {
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  border-radius: 15px;
  border: 1px solid rgba(40, 60, 44, 0.06);
  background: linear-gradient(145deg, #edf5e6 0%, #e1edd6 100%);
  box-shadow: 0 6px 14px -10px rgba(40, 64, 44, 0.35);
}
.tool-appointments {
  background: linear-gradient(145deg, #ecf5e7 0%, #dfedd7 100%);
}
.tool-learning {
  background: linear-gradient(145deg, #eef2fb 0%, #dfe7f7 100%);
}
.tool-likes {
  background: linear-gradient(145deg, #fdf0f4 0%, #f8dfe8 100%);
}
.tool-favorites {
  background: linear-gradient(145deg, #fdf6e4 0%, #f7e9c7 100%);
}
.tool-help {
  background: linear-gradient(145deg, #f1effa 0%, #e4e0f5 100%);
}
.tool-institutions {
  background: linear-gradient(145deg, #fbf0e5 0%, #f5e1cc 100%);
}
.account-tool-heart {
  color: #b54566;
  font-size: 22px;
  line-height: 1;
}
.account-function-title {
  color: #303a32;
  font-size: 12px;
  font-weight: 600;
}

.tap-pressed {
  opacity: 0.78;
  transform: scale(0.97);
}
</style>
