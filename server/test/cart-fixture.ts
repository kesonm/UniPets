import assert from 'node:assert/strict'
import { rows, transaction } from '../src/db.js'
import { checkoutCart } from '../src/h5-orders.js'

// Simulate the verified payment handoff for tests of downstream order behaviour.
export async function paidCartFixture(userId: string, input: { requestKey: string }, verifiedCents: number) {
  const pending = await rows('SELECT id FROM h5_orders WHERE user_id=? AND request_key=?', [userId, input.requestKey])
  assert.deepEqual(pending, [], 'Unpaid cart must not create an order')
  // These fixtures exercise fulfillment alone. The WeChat integration tests cover the seller checks.
  const order = await transaction(conn => checkoutCart(conn, userId, input, { verifiedCents, checkStore: () => {} }))
  assert.ok(order.id)
  assert.equal(order.totalCents, verifiedCents)
  return order
}
