import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orderSupportInfo } from '../../src/h5/business.ts'
import { matchesOrderFilter } from '../src/lib/orders.ts'

const paid = { status: 'submitted', wechatPaid: true, totalCents: 1, supportMessage: null }

test('微信商品订单从售后进入整单退款，不能直接取消', () => {
  for (const status of ['submitted', 'confirmed', 'completed']) {
    const order = { ...paid, status }
    const info = orderSupportInfo(order)
    assert.equal(matchesOrderFilter(order, 'support'), true)
    assert.equal(info.canCancel, false)
    assert.equal(info.canApply, true)
    assert.equal(info.canRefund, true)
    assert.equal(info.initialType, 'refund')
  }
})

test('待审和已批准的退款不能覆盖，拒绝后允许重新申请', () => {
  const request = { ...paid, supportMessage: '买错了', refundReview: 'pending' }
  assert.equal(orderSupportInfo(request).label, '退款待管理员审核')
  for (const refundReview of ['pending', 'approved']) {
    const info = orderSupportInfo({ ...request, refundReview })
    assert.equal(info.canApply, false)
    assert.equal(info.canCancel, false)
    assert.equal(info.canRefund, false)
  }
  const rejected = orderSupportInfo({ ...request, refundReview: 'rejected', supportResolved: true })
  assert.equal(rejected.label, '退款申请已拒绝')
  assert.equal(rejected.canRefund, true)
  assert.equal(rejected.initialType, 'refund')
})

test('退款处理中、完成及异常均保留在售后，不能重复退款', () => {
  for (const refundState of ['requested', 'processing', 'refunded', 'exception']) {
    const order = { ...paid, status: 'cancelled', refundState }
    assert.equal(matchesOrderFilter(order, 'support'), true)
    const info = orderSupportInfo(order)
    assert.equal(info.canApply, false)
    assert.equal(info.waiting, ['requested', 'processing'].includes(refundState))
    assert.equal(info.label.includes('已原路退款'), refundState === 'refunded')
  }
})

test('普通售后不预选退款，积分与历史待确认订单保留原取消操作', () => {
  assert.equal(orderSupportInfo({ ...paid, supportMessage: '咨询物流' }).initialType, 'service')
  for (const order of [{ ...paid, wechatPaid: false }, { status: 'submitted', pointsSpent: 5 }]) {
    const info = orderSupportInfo(order)
    assert.equal(info.canCancel, true)
    assert.equal(info.canRefund, false)
    assert.equal(info.initialType, 'service')
    assert.equal(matchesOrderFilter({ ...order, supportMessage: '查询订单' }, 'support'), true)
  }
  assert.equal(orderSupportInfo({ ...paid, wechatPaid: undefined }).canCancel, false)
})
