<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { H5Order } from '../../../../src/h5/business'
import { api, confirm, toast, user } from '../../lib/client'
import { money, statusName } from '../../lib/cart'
import { matchesOrderFilter, orderFilters, type OrderFilter } from '../../lib/orders'
import { pageLoad, submitAction } from '../../lib/page'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import UiIcon from '../../components/UiIcon.vue'

const filter = ref<OrderFilter>('all')
const orders = ref<H5Order[]>([])
const editing = ref('')
const supportMessage = ref('')
const { run, busy, error: actionError } = submitAction()
const visibleOrders = computed(() => orders.value.filter(order => matchesOrderFilter(order, filter.value)))
const emptyLabel = computed(() => {
  if (filter.value === 'all') return '暂无订单'
  if (filter.value === 'support') return '暂无售后记录'
  return '暂无' + statusName[filter.value] + '订单'
})

onLoad(options => {
  filter.value = orderFilters.find(item => item.id === options?.filter)?.id ?? 'all'
})

function closeEditor() {
  editing.value = ''
  supportMessage.value = ''
}
function selectFilter(next: OrderFilter) {
  if (filter.value === next) return
  filter.value = next
  closeEditor()
  actionError.value = ''
}

let latestRequest = 0
const { refresh, loading, error } = pageLoad(async () => {
  const request = ++latestRequest
  const owner = user.value?.id
  if (!owner) return
  const result = await api<{ orders: H5Order[] }>('/h5/orders')
  if (request === latestRequest && user.value?.id === owner) orders.value = result.orders
}, () => {
  orders.value = []
  closeEditor()
  actionError.value = ''
})

function cancelOrder(id: string) {
  return run(async () => {
    const owner = user.value?.id
    if (!owner || !(await confirm('取消订单', '确认取消这笔订单？')) || user.value?.id !== owner) return
    const { refund } = await api<{ refund: boolean }>('/h5/orders/' + id + '/cancel', 'POST')
    if (refund) toast('订单已取消，已申请原路退款')
    if (editing.value === id) closeEditor()
    await refresh()
  })
}
function editSupport(order: H5Order) {
  editing.value = order.id
  supportMessage.value = order.supportMessage ?? ''
}
function submitSupport(id: string) {
  return run(async () => {
    const message = supportMessage.value.trim()
    if (!message || id !== editing.value) return
    await api('/h5/orders/' + id + '/support', 'PUT', { message })
    closeEditor()
    toast('已提交售后')
    await refresh()
  })
}
function orderTime(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false })
}
</script>

<template>
  <view class="screen order-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <view class="order-filters" role="tablist" aria-label="订单状态">
        <button v-for="item in orderFilters" :id="'order-filter-' + item.id" :key="item.id" role="tab"
          :aria-selected="filter === item.id" :class="['order-filter', { active: filter === item.id }]"
          @tap="selectFilter(item.id)">{{ item.label }}</button>
      </view>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <view v-if="!loading && !error && !visibleOrders.length" class="card empty-card">
        <UiIcon name="account-orders" :size="25" /><text>{{ emptyLabel }}</text>
      </view>
      <view v-for="order in visibleOrders" :id="'order-' + order.id" :key="order.id" class="card order-card">
        <view class="spread order-head">
          <text class="order-state">{{ statusName[order.status] }}</text>
          <text class="sub">{{ orderTime(order.createdAt) }}</text>
        </view>
        <view v-for="line in order.items" :key="line.itemId + ':' + (line.skuId || '')" class="order-line">
          <view class="grow">
            <text class="order-title">{{ line.title }}</text>
            <text v-if="line.provider || line.skuName" class="sub">{{ [line.provider, line.skuName].filter(Boolean).join(' · ') }}</text>
          </view>
          <view class="order-units"><text>{{ money(line.unitCents) }}</text><text class="sub">× {{ line.quantity }}</text></view>
        </view>
        <view class="order-total"><text>{{ order.pointsSpent ? '兑换' : order.discountPercent && order.discountPercent<100 ? '主理人 '+order.discountPercent/10+' 折' : '合计' }}</text><text class="order-amount">{{ order.pointsSpent ? order.pointsSpent+' 积分' : money(order.totalCents) }}</text></view>
        <text v-if="order.refundState" class="order-support-note">{{ order.refundState === 'refunded' ? '微信已原路退款' : order.refundState === 'exception' ? '退款异常，请联系客服' : '微信原路退款处理中' }}</text>
        <text v-if="order.supportMessage" class="order-support-note">售后{{ order.supportResolved ? '已处理' : '处理中' }} · {{ order.supportMessage }}</text>
        <view v-if="order.status !== 'cancelled' && editing !== order.id" class="actions order-actions">
          <button v-if="order.status === 'submitted'" class="small order-cancel" :disabled="busy" @tap="cancelOrder(order.id)">取消订单</button>
          <button class="small order-support" :disabled="busy" @tap="editSupport(order)">{{ order.supportMessage ? '更新售后' : '申请售后' }}</button>
        </view>
        <view v-if="editing === order.id && order.status !== 'cancelled'">
          <text class="label">售后诉求</text>
          <textarea v-model="supportMessage" maxlength="500" placeholder="请填写需要处理的问题" />
          <view class="actions order-actions">
            <button class="small" :disabled="busy" @tap="closeEditor">收起</button>
            <button class="small primary order-support-submit" :disabled="busy || !supportMessage.trim()" @tap="submitSupport(order.id)">提交售后</button>
          </view>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.order-page { padding-top: 0; padding-bottom: calc(24px + env(safe-area-inset-bottom, 0px)); }
.order-filters {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  padding: 4px 0 10px;
  background: var(--canvas);
}
.order-filter {
  flex: 1;
  min-width: 0;
  min-height: 39px;
  padding: 5px 0;
  border: 0;
  border-radius: 20px;
  background: transparent;
  color: var(--muted);
  font-weight: 550;
}
.order-filter.active { background: var(--accent-soft); color: var(--accent-ink); font-weight: 750; }
.order-state, .order-title, .order-amount { font-weight: 750; }
.order-state { color: var(--accent-ink); }
.order-head { padding-bottom: 9px; border-bottom: 1px solid var(--border); }
.order-line { display: flex; align-items: flex-start; gap: 10px; padding: 10px 0 0; }
.order-title, .order-support-note { overflow-wrap: anywhere; }
.order-units { flex: none; text-align: right; }
.order-total, .order-actions { display: flex; justify-content: flex-end; }
.order-total { align-items: baseline; gap: 6px; margin-top: 10px; font-size: 12px; }
.order-amount { font-size: 17px; }
.order-support-note { display: block; margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: var(--accent-wash); }
</style>
