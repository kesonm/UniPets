<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { orderSupportInfo, supportOptions, type H5Order, type OrderSupportType } from '../../../../src/h5/business'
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
const supportType = ref<OrderSupportType>('service')
const drafts = ref({ refund: '', service: '' })
const supportMessage = computed({
  get: () => drafts.value[supportType.value],
  set: (value: string) => { drafts.value[supportType.value] = value },
})
const { run, busy, error: actionError } = submitAction()
const visibleOrders = computed(() => orders.value
  .filter(order => matchesOrderFilter(order, filter.value))
  .map(order => ({ ...order, support: orderSupportInfo(order) })))
const emptyLabel = computed(() => {
  if (filter.value === 'all') return '暂无订单'
  if (filter.value === 'support') return '暂无可申请退款的订单或售后记录'
  return '暂无' + statusName[filter.value] + '订单'
})

onLoad(options => {
  filter.value = orderFilters.find(item => item.id === options?.filter)?.id ?? 'all'
})

function closeEditor() {
  editing.value = ''
  drafts.value = { refund: '', service: '' }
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
  if (request === latestRequest && user.value?.id === owner) {
    orders.value = result.orders
    if (editing.value && !visibleOrders.value.some(order => order.id === editing.value && order.support.canApply)) closeEditor()
  }
}, () => {
  orders.value = []
  closeEditor()
  actionError.value = ''
})

function cancelOrder(order: H5Order) {
  return run(async () => {
    const owner = user.value?.id
    if (!owner || !orderSupportInfo(order).canCancel || !(await confirm('取消订单', '确认取消这笔订单？')) || user.value?.id !== owner) return
    await api('/h5/orders/' + order.id + '/cancel', 'POST')
    if (user.value?.id !== owner) return
    toast('订单已取消')
    await refresh()
  })
}
function editSupport(order: H5Order) {
  const support = orderSupportInfo(order)
  if (busy.value || !support.canApply) return
  actionError.value = ''
  editing.value = order.id
  supportType.value = support.initialType
  drafts.value = { refund: '', service: order.supportResolved ? '' : order.supportMessage ?? '' }
}
function submitSupport(order: H5Order) {
  return run(async () => {
    const owner = user.value?.id
    const type = supportType.value
    const info = orderSupportInfo(order)
    const message = supportMessage.value.trim()
    if (!owner || !message || order.id !== editing.value || !info.canApply || (type === 'refund' && !info.canRefund)) return
    await api('/h5/orders/' + order.id + '/support', 'PUT', { message, type })
    if (owner !== user.value?.id) return
    const submitted = orders.value.find(item => item.id === order.id)
    if (submitted && type === 'refund') {
      submitted.refundReview = 'pending'
      submitted.refundReason = null
      submitted.supportMessage = message
      submitted.supportResolved = false
    }
    closeEditor()
    toast(type === 'refund' ? '已提交，待管理员审核' : '已提交售后')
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
        <view v-if="order.support.label" class="order-support-note">
          <view class="spread">
            <text class="order-state" :class="{ declined: order.refundReview === 'rejected' || order.refundState === 'exception' }">{{ order.support.label }}</text>
            <button v-if="order.support.waiting" class="text-button" :disabled="loading || busy" @tap="refresh">刷新进度</button>
          </view>
          <text v-if="order.refundReason" class="sub">审核说明 · {{ order.refundReason }}</text>
          <text v-if="order.supportMessage" class="sub">{{ order.refundReview ? '申请原因' : '售后诉求' }} · {{ order.supportMessage }}</text>
        </view>
        <view v-if="order.support.canApply && editing !== order.id" class="actions order-actions">
          <button v-if="order.support.canCancel" class="small order-cancel" :disabled="busy" @tap="cancelOrder(order)">取消订单</button>
          <button class="small order-support" :disabled="busy" @tap="editSupport(order)">{{ order.support.action }}</button>
        </view>
        <view v-if="editing === order.id && order.support.canApply" class="order-editor">
          <view v-if="order.support.canRefund" class="row">
            <button v-for="option in supportOptions" :key="option.id" :aria-pressed="supportType === option.id"
              class="small grow" :class="{ selected: supportType === option.id }" :disabled="busy" @tap="supportType = option.id">{{ option.label }}</button>
          </view>
          <view v-if="supportType === 'refund'" class="order-support-note">
            <view class="spread"><text>整单退款</text><text class="order-amount">{{ money(order.totalCents) }}</text></view>
            <text class="sub">管理员审核通过后，实付金额将由微信原路退回。</text>
          </view>
          <text class="label">{{ supportType === 'refund' ? '退款原因' : '售后诉求' }}</text>
          <textarea v-model="supportMessage" maxlength="500" :disabled="busy" :placeholder="supportType === 'refund' ? '请说明申请退款的原因' : '请填写需要处理的问题'" />
          <view class="actions order-actions">
            <button class="small" :disabled="busy" @tap="closeEditor">收起</button>
            <button class="small primary order-support-submit" :disabled="busy || !supportMessage.trim()" @tap="submitSupport(order)">{{ supportType === 'refund' ? '提交退款申请' : '提交售后' }}</button>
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
.order-support-note .sub { display: block; margin-top: 4px; }
.order-state.declined { color: #973b2e; }
.order-editor { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); }
.order-editor .selected { color: var(--accent-ink); background: var(--accent-soft); border-color: var(--accent-strong); }
</style>
