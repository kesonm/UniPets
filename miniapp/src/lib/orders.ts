import { orderSupportInfo, type H5Order } from '../../../src/h5/business.ts'

export const orderShortcuts = [
  { id: 'submitted', label: '待确认', icon: 'account-orders' },
  { id: 'confirmed', label: '已确认', icon: 'account-appointments' },
  { id: 'completed', label: '已完成', icon: '' },
  { id: 'support', label: '售后', icon: 'account-help' },
] as const

export const orderFilters = [{ id: 'all', label: '全部' }, ...orderShortcuts] as const
export type OrderFilter = typeof orderFilters[number]['id']

export function matchesOrderFilter(order: H5Order, filter: OrderFilter) {
  if (filter === 'all') return true
  if (filter === 'support') return Boolean(order.supportMessage || order.refundReview || order.refundState || orderSupportInfo(order).canRefund)
  return order.status === filter
}
