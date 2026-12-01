<script setup lang="ts">
import { computed, ref } from 'vue'
import { onHide, onShareAppMessage } from '@dcloudio/uni-app'
import type { H5Order, WalletSummary } from '../../../../src/h5/business'
import type { PersonalContentCounts, PersonalContentTab } from '../../../../src/h5/types'
import { applicationStatuses, qualifications, qualificationIds, type InstitutionApplication, type QualificationType } from '../../../../shared/institutions.mjs'
import { currentQualification, qualificationColors, qualificationLogo } from '../../lib/qualifications'
import { institutionsPath } from '../../lib/institutions'
import { api, go, user } from '../../lib/client'
import { pageLoad } from '../../lib/page'
import { useTabPage } from '../../lib/tab-page'
import { orderPanel } from '../../lib/cart'
import AccountAvatar from '../../components/AccountAvatar.vue'
import LoginDialog from '../../components/LoginDialog.vue'
import UiIcon from '../../components/UiIcon.vue'

type StatItem = { id: string; label: string; value: number | string; icon?: string; run: () => void }
type FunctionItem = { id: string; title: string; icon?: string }

const tabLayout = useTabPage('pages/account/index')
const loginDialog = ref(false)
const help = ref(false)
const points = ref(0)
const orders = ref<H5Order[]>([])
const emptyCounts: PersonalContentCounts = { published: 0, likes: 0, favorites: 0, receivedLikes: 0 }
const counts = ref<PersonalContentCounts>(emptyCounts)

const statItems = computed<StatItem[]>(() => [
  { id: 'points', label: '积分', value: points.value, icon: 'account-assets', run: () => openActivity('assets') },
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
  return [
    { id: 'submitted', label: '待确认', icon: 'account-orders', count: totals.submitted },
    { id: 'confirmed', label: '已确认', icon: 'account-appointments', count: totals.confirmed },
    { id: 'completed', label: '已完成', count: totals.completed },
    { id: 'support', label: '售后', icon: 'account-help', count: totals.support },
  ]
})

const functionItems: FunctionItem[] = [
  { id: 'appointments', title: '预约记录', icon: 'account-appointments' },
  { id: 'learning', title: '我的课程', icon: 'account-learning' },
  { id: 'likes', title: '我的点赞' },
  { id: 'favorites', title: '我的收藏', icon: 'account-favorites' },
  { id: 'help', title: '帮助与客服', icon: 'account-help' },
]

const { error: loadError, refresh } = pageLoad(async () => {
  const owner = user.value?.id
  if (!owner) {
    points.value = 0
    orders.value = []
    counts.value = emptyCounts
    return
  }
  const [content, orderResult, wallet] = await Promise.all([
    api<{ counts: PersonalContentCounts }>('/h5/posts/mine/counts'),
    api<{ orders: H5Order[] }>('/h5/orders').catch(() => ({ orders: [] as H5Order[] })),
    api<WalletSummary>('/h5/wallet').catch(() => null),
  ])
  if (user.value?.id !== owner) return
  counts.value = content.counts
  orders.value = orderResult.orders
  points.value = wallet?.balances.points || 0
}, () => {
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

function openContent(tab: PersonalContentTab) {
  if (requireLogin()) go('my-content', { tab })
}

function openOrders() {
  if (!requireLogin()) return
  orderPanel.value = 'orders'
  go('orders')
}

const applications = ref<InstitutionApplication[]>([])
const qualificationsLoaded = ref(false)
const nextQualification = ref<QualificationType>()
const { error: qualificationError, refresh: refreshQualifications } = pageLoad(async () => {
  const owner = user.value?.id
  if (!owner) return
  const result = await api<{items: InstitutionApplication[]}>(institutionsPath + '/workspace')
  if (owner === user.value?.id) {
    applications.value = result.items
    qualificationsLoaded.value = true
  }
}, () => { applications.value = []; qualificationsLoaded.value = false })
const entries = computed(() => qualificationIds.map(type => {
  const record = currentQualification(applications.value, type)
  return { type, ...qualifications[type], ...qualificationColors[type], approved: record?.status === 'approved' && !!record.available,
    logo: record?.status === 'approved' && record.available ? qualificationLogo(record.id,record.logoVersion) : '',
    status: !user.value ? '去申请' : !qualificationsLoaded.value ? '' : record ? (record.status === 'approved' && !record.available ? '已暂停' : applicationStatuses[record.status]) : '去申请' }
}))
function openQualification(type: QualificationType) {
  if (!user.value) { nextQualification.value = type; loginDialog.value = true; return }
  const grant = currentQualification(applications.value, type)
  go('qualification', grant?.status === 'approved' && grant.available ? {id: grant.id} : {type})
}
function closeLogin() {
  loginDialog.value = false
  const type = nextQualification.value
  nextQualification.value = undefined
  if (user.value && type) openQualification(type)
}

function openActivity(panel: 'appointments' | 'learning' | 'assets') {
  if (requireLogin()) go('activity', { panel })
}

function openFunction(item: FunctionItem) {
  if (item.id === 'appointments') return openActivity('appointments')
  if (item.id === 'learning') return openActivity('learning')
  if (item.id === 'likes' || item.id === 'favorites') return openContent(item.id)
  if (item.id === 'help') {
    help.value = true
  }
}

onHide(() => {
  help.value = false
})
onShareAppMessage(() => ({
  title: '拼宠宠 · 记录和宠物的每一天',
  path: '/pages/home/index',
}))
</script>

<template>
  <view class="account-page tab-screen" :style="tabLayout">
    <view class="account-head">
      <view class="tab-leading account-profile">
        <button id="account-avatar" class="account-avatar-button" :aria-label="user ? '编辑资料' : '点击登录'" @tap="editProfile">
          <AccountAvatar :size="54" />
        </button>
        <button class="account-identity" @tap="editProfile">
          <text class="account-name">{{ user?.displayName || '未登录' }}</text>
          <text v-if="user?.publicId" class="account-id">ID {{ user.publicId }}</text>
          <text v-else-if="!user" class="account-id">登录后同步宠物档案</text>
        </button>
        <button v-if="!user" id="open-wechat-login" class="small primary account-login" @tap="loginDialog = true">登录 / 注册</button>
        <button v-else id="edit-account-profile" class="account-settings" aria-label="编辑资料与设置" @tap="editProfile">
          <UiIcon name="account-settings" :size="20" />
        </button>
      </view>

      <view class="account-stats">
        <button v-for="item in statItems" :id="'account-stat-' + item.id" :key="item.id" class="account-stat" :aria-label="item.label + ' ' + item.value" @tap="item.run">
          <text class="account-stat-label">{{ item.label }}</text>
          <UiIcon v-if="item.icon" :name="item.icon" :size="14" />
          <text v-else class="account-stat-heart" aria-hidden="true">♡</text>
          <text class="account-stat-value">{{ item.value }}</text>
        </button>
      </view>
    </view>

    <view class="account-content">
      <view v-if="loadError" class="account-error">
        <text class="error">{{ loadError }}</text>
        <button class="text-button" @tap="refresh">重试</button>
      </view>

      <view class="account-card account-orders">
        <view class="account-section-head">
          <text class="account-section-title">我的订单</text>
          <button class="account-section-more" @tap="openOrders">
            <text>{{ orders.length ? '全部 ' + orders.length + ' 笔' : '全部订单' }}</text>
            <UiIcon name="right" :size="11" />
          </button>
        </view>
        <view class="account-order-grid">
          <button v-for="item in orderItems" :id="'account-order-' + item.id" :key="item.id" class="account-order-item" :aria-label="item.label + ' ' + item.count + ' 笔，查看订单'" @tap="openOrders">
            <view class="account-order-icon">
              <UiIcon v-if="item.icon" :name="item.icon" :size="22" />
              <text v-else class="account-order-done" aria-hidden="true">✓</text>
              <text v-if="item.count" class="account-order-count">{{ item.count > 99 ? '99+' : item.count }}</text>
            </view>
            <text class="account-order-label">{{ item.label }}</text>
          </button>
        </view>
      </view>

      <view class="account-card qualification-panel">
        <view class="account-section-head">
          <text class="account-section-title">我的机构</text>
          <button v-if="qualificationError" class="text-button" @tap="refreshQualifications">重新加载资质</button>
        </view>
        <view class="qualification-grid">
          <button v-for="entry in entries" :key="entry.type" :id="'account-qualification-' + entry.type"
            class="qualification-entry" :aria-label="entry.label + '，' + entry.status" @tap="openQualification(entry.type)">
            <view class="qualification-mark" :style="{backgroundColor:entry.tint}"><image v-if="entry.logo" class="qualification-logo" :src="entry.logo" mode="aspectFill" /><UiIcon v-else :name="entry.icon" :size="21" /></view>
            <text class="qualification-label">{{ entry.label }}</text>
            <text class="qualification-status" :class="{ certified:entry.approved }">{{ entry.status }}</text>
          </button>
        </view>
      </view>

      <view class="account-card account-functions">
        <view class="account-section-head">
          <text class="account-section-title">常用工具</text>
        </view>
        <view class="account-function-grid">
          <button
            v-for="item in functionItems"
            :id="'account-function-' + item.id"
            :key="item.id"
            class="account-function-item"
            @tap="openFunction(item)"
          >
            <view class="account-function-icon" :class="'tool-' + item.id">
              <UiIcon v-if="item.icon" :name="item.icon" :size="20" />
              <text v-else class="account-tool-heart" aria-hidden="true">♡</text>
            </view>
            <text class="account-function-title">{{ item.title }}</text>
          </button>
        </view>
      </view>
    </view>

    <LoginDialog v-if="loginDialog" @close="closeLogin" />
    <view v-if="help" class="modal-scrim" @tap="help = false">
      <view class="modal-panel" role="dialog" aria-label="帮助与客服" @tap.stop>
        <view class="spread"><text class="heading">帮助与客服</text><button class="text-button" @tap="help = false">关闭</button></view>
        <text class="label">购物和售后</text>
        <text class="body">平台订单可在「我的订单」查询，商家外链的订单由商家处理。</text>
        <text class="label">宠物资料</text>
        <text class="body">上传的照片、健康记录和纪念馆默认仅账号内可见。公开动态、交友档案和创作由你确认发布。</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.account-page {
  max-width: 500px;
  min-height: 100vh;
  margin: auto;
  background: linear-gradient(180deg, var(--accent-header) 0, var(--accent-soft) 95px, var(--canvas) 230px);
}
.account-head { padding: var(--tab-start, 8px) 14px 0; }
.account-profile { display: flex; align-items: center; gap: 11px; }
.account-avatar-button {
  flex: none;
  padding: 2px;
  border: 0;
  border-radius: 50%;
  background: var(--accent-wash);
}
.account-identity {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 44px;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
}
.account-name, .account-id {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-name { color: var(--ink); font-size: 22px; font-weight: 750; line-height: 1.25; }
.account-id { color: var(--muted); font-size: 12px; font-weight: 500; line-height: 1.4; font-variant-numeric: tabular-nums; }
.account-login { flex: none; white-space: nowrap; }
.account-settings {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
}

.account-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: 14px;
  padding: 10px 2px;
  border-radius: 16px;
  background: var(--accent-wash);
}
.account-stat {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 1px 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.account-stat + .account-stat { border-left: 1px solid var(--border); }
.account-stat-label { color: #665c48; font-size: 12px; font-weight: 550; line-height: 1.3; }
.account-stat-heart { height: 14px; color: var(--accent-ink); font-size: 16px; line-height: 14px; }
.account-stat-value { max-width: 100%; color: var(--ink); font-size: 20px; font-weight: 750; line-height: 1.1; font-variant-numeric: tabular-nums; }

.account-content { display: flex; flex-direction: column; gap: 12px; padding: 12px 14px 16px; }
.account-error { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 12px; background: #fdf1ee; }

.account-card { padding: 12px 16px 14px; border: 1px solid var(--border); border-radius: 16px; background: var(--paper); }
.account-section-head { display: flex; min-height: 36px; align-items: center; justify-content: space-between; gap: 8px; }
.account-section-title { color: var(--ink); font-size: 16px; font-weight: 750; line-height: 1.35; }
.account-section-more {
  display: flex;
  min-height: 40px;
  align-items: center;
  gap: 4px;
  padding: 0 0 0 8px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.account-order-grid, .account-function-grid { display: grid; }
.account-order-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.account-order-item, .account-function-item {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 2px;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
  font-weight: 550;
  line-height: 1.4;
}
.account-order-icon { position: relative; display: flex; width: 30px; height: 30px; align-items: center; justify-content: center; }
.account-order-done {
  width: 18px;
  height: 18px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  color: var(--accent-ink);
  font-size: 13px;
  line-height: 15px;
  text-align: center;
}
.account-order-count {
  position: absolute;
  top: -3px;
  left: 19px;
  min-width: 16px;
  padding: 0 4px;
  border: 1px solid #fff;
  border-radius: 10px;
  background: #a54b25;
  color: #fff;
  font-size: 10px;
  line-height: 15px;
  text-align: center;
  white-space: nowrap;
}
.account-function-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 10px; margin-top: 6px; }
.account-function-icon {
  display: flex;
  width: 36px;
  height: 36px;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  background: var(--accent-soft);
}
.tool-learning { background: #e9edf6; }
.tool-favorites { background: var(--accent-soft); }
.tool-likes { background: #fae9ef; }
.account-tool-heart { color: #a34663; font-size: 23px; line-height: 1; }
.tool-help { background: #eeedf4; }
.qualification-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 14px 4px; padding: 7px 0 3px; }
.qualification-entry { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 2px 0; border: 0; border-radius: 9px; background: transparent; line-height: 1.35; }
.qualification-mark { display: flex; width: 36px; height: 36px; align-items: center; justify-content: center; margin-bottom: 2px; border-radius: 12px; }
.qualification-label { color: var(--ink); font-size: 13px; font-weight: 650; }
.qualification-logo { width:100%; height:100%; border-radius:12px; }
.qualification-status { min-height: 15px; color: var(--muted); font-size: 11px; font-weight: 400; }
.qualification-status.certified { color: #37705b; }
</style>
