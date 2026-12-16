export interface OrderReview {
  id: string
  status: string
  orderStatus?: string
  businessId?: string
  resolved?: number | null
  cents?: number
  note?: string | null
  supportAt?: string | null
  refund?: string | null
  refundReview?: 'pending' | 'approved' | 'rejected' | null
  refundReason?: string | null
  canReviewRefund?: boolean
}

// A support message alone never authorizes a refund. The server also checks the reviewer and ticket.
export function canDecideRefund(tab: string, row: OrderReview) {
  if (row.refundReview !== 'pending' || !row.canReviewRefund || row.refund) return false
  if (tab === 'refunds') return row.status === 'review'
  return (tab === 'orders' || tab === 'support-orders') && row.resolved === 0
}

export function orderActions(tab: string, row: OrderReview) {
  if (canDecideRefund(tab, row)) return ['reject', 'approve']
  if (tab === 'refunds') return ['processing', 'exception'].includes(row.status) ? ['recheck'] : []
  if (row.refund || row.refundReview === 'pending' || row.refundReview === 'approved') return []
  if (tab === 'support-orders') return row.status === 'open' && !row.refundReview ? ['resolve'] : []
  if (tab !== 'orders' || row.resolved === 0) return []
  return row.status === 'submitted' ? ['confirm'] : row.status === 'confirmed' ? ['complete'] : []
}

export function refundDecision(tab: string, row: OrderReview, action: 'approve' | 'reject', reason: string) {
  if (!canDecideRefund(tab, row)) throw new Error('该退款申请已变化，请刷新重试')
  const url = tab === 'refunds' ? '/admin/commerce/refunds/' + row.id : '/admin/commerce/orders/' + row.id + '/refund'
  const body = { action, reason, supportAt: row.supportAt, message: row.note }
  return { url, body: action === 'approve' ? { ...body, cents: row.cents, orderStatus: row.orderStatus } : body }
}
