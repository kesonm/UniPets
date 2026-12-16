import assert from 'node:assert/strict'
import test from 'node:test'
import { orderActions, refundDecision } from '../order-refunds.ts'

const order = {
  id: 'order-1', status: 'confirmed', orderStatus: 'confirmed', cents: 1,
  resolved: 0, note: '收到的商品与订单不符', supportAt: '2026-12-16T03:20:00.020Z',
  refundReview: 'pending', canReviewRefund: true,
}
const support = { ...order, status: 'open' }
const receipt = { ...order, id: 'trade-1', businessId: order.id, status: 'review' }

test('pending refunds require reviewer permission and cannot be closed as ordinary support', () => {
  for (const [tab, row] of [['orders', order], ['support-orders', support], ['refunds', receipt]]) {
    assert.deepEqual(orderActions(tab, row), ['reject', 'approve'])
    for (const canReviewRefund of [false, undefined]) {
      const restricted = { ...row, canReviewRefund }
      assert.deepEqual(orderActions(tab, restricted), [])
      assert.throws(() => refundDecision(tab, restricted, 'approve', '审核通过'))
    }
  }
  assert.deepEqual(orderActions('orders', { ...order, refundReview: null }), [])
  assert.deepEqual(orderActions('support-orders', { ...support, refundReview: null }), ['resolve'])
  assert.deepEqual(orderActions('refunds', { ...receipt, refundReview: null }), [])
})

test('order and payment pages send the exact application and amount to their respective review endpoints', () => {
  const review = { reason: '已核对商品', message: order.note, supportAt: order.supportAt }
  for (const [tab, row] of [['orders', order], ['support-orders', support], ['refunds', receipt]]) {
    const url = tab === 'refunds' ? '/admin/commerce/refunds/trade-1' : '/admin/commerce/orders/order-1/refund'
    assert.deepEqual(refundDecision(tab, row, 'approve', review.reason), {
      url, body: { ...review, action: 'approve', cents: 1, orderStatus: 'confirmed' },
    })
    assert.deepEqual(refundDecision(tab, row, 'reject', review.reason), {
      url, body: { ...review, action: 'reject' },
    })
  }
})

test('rejection restores fulfilment actions and accepted requests cannot be refunded twice', () => {
  const closed = { ...order, resolved: 1, refundReview: 'rejected' }
  assert.deepEqual(orderActions('orders', closed), ['complete'])
  assert.deepEqual(orderActions('orders', { ...closed, status: 'submitted' }), ['confirm'])
  assert.deepEqual(orderActions('orders', { ...closed, refundReview: 'approved', refund: 'requested' }), [])
  assert.deepEqual(orderActions('refunds', { ...receipt, status: 'refunded', refundReview: 'approved' }), [])
  assert.deepEqual(orderActions('refunds', { ...receipt, status: 'processing', refundReview: 'approved' }), ['recheck'])
  assert.deepEqual(orderActions('refunds', { ...receipt, status: 'exception', refundReview: 'approved' }), ['recheck'])
})
