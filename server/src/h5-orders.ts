import { requirePayment, type PaymentPhase } from './checkout.js'
import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { requireAuth } from './auth.js'
import { catalogProvider, catalogStore, catalogVisible } from './catalog.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { storePublicId } from './store-identity.js'

export const h5OrdersRouter = Router()
const uuid = z.string().uuid()
const orderInput = z
  .object({
    requestKey: uuid,
    points: z.number().int().positive().max(1_000_000).optional(),
    expectedPercent: z.number().int().min(1).max(100).optional(),
    items: z
      .array(
        z
          .object({
            itemId: uuid,
            skuId: uuid.nullable().optional(),
            quantity: z.number().int().min(1).max(99),
            unitCents: z.number().int().min(1).max(10000000),
          })
          .strict(),
      )
      .min(1)
      .max(40)
      .refine(
        (items) => new Set(items.map((item) => `${item.itemId}:${item.skuId ?? ''}`)).size === items.length,
        '购物车有重复商品规格',
      ),
  })
  .strict()

interface Ticket extends RowDataPacket {
  id: string
  status: 'submitted' | 'confirmed' | 'completed' | 'cancelled'
  totalCents: number
}
interface OrderLine extends RowDataPacket {
  orderId: string
  itemId: string
  skuId: string | null
  skuName: string | null
  title: string
  provider: string
  unitCents: number
  quantity: number
}
const lineFields =
  'order_id AS orderId,item_id AS itemId,sku_id AS skuId,sku_name AS skuName,title,provider,unit_cents AS unitCents,quantity'

export async function withOrderItems<T extends { id: string }>(orders: T[]) {
  const lines = orders.length
    ? await rows<OrderLine>(
        `SELECT ${lineFields} FROM h5_order_items
    WHERE order_id IN (${orders.map(() => '?').join(',')}) ORDER BY provider,title,item_id`,
        orders.map((item) => item.id),
      )
    : []
  const byOrder = new Map<string, OrderLine[]>()
  for (const line of lines) {
    const items = byOrder.get(line.orderId) ?? []
    items.push(line)
    byOrder.set(line.orderId, items)
  }
  return orders.map((order) => ({ ...order, items: byOrder.get(order.id) ?? [] }))
}

h5OrdersRouter.get('/orders', requireAuth, async (req, res) => {
  const orders = await rows<Ticket>(
    `SELECT o.id,o.status,o.total_cents AS totalCents,o.points_spent AS pointsSpent,
    o.discount_percent AS discountPercent,o.created_at AS createdAt,
    EXISTS(SELECT 1 FROM h5_wechat_receipts w WHERE w.kind='cart' AND w.business_id=o.id AND w.user_id=o.user_id) AS wechatPaid,
    (SELECT w.refund_state FROM h5_wechat_receipts w WHERE w.kind='cart' AND w.business_id=o.id AND w.user_id=o.user_id LIMIT 1) AS refundState,
    s.message AS supportMessage,s.resolved AS supportResolved,s.refund_review AS refundReview,s.refund_reason AS refundReason
    FROM h5_orders o LEFT JOIN h5_order_support s ON s.order_id=o.id WHERE o.user_id=?
    ORDER BY o.created_at DESC,o.id LIMIT 100`,
    [req.user.id],
  )
  res.json({ orders: await withOrderItems(orders.map(order => ({ ...order, wechatPaid: !!order.wechatPaid }))) })
})

h5OrdersRouter.post('/orders', requireAuth, async (req, res) => {
  const order = await transaction((conn) => checkoutCart(conn, req.user.id, req.body))
  res.json({ order })
})

export async function checkoutCart(conn: PoolConnection, userId: string, input: unknown, phase?: PaymentPhase) {
  const { requestKey, items, points, expectedPercent } = orderInput.parse(input)
  if (points && (items.length !== 1 || items[0].quantity !== 1)) throw new HttpError(400, '请逐件兑换商品')

  await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [userId])
  const [[previous]] = await conn.execute<Ticket[]>(
    'SELECT id,status,total_cents AS totalCents,points_spent AS pointsSpent FROM h5_orders WHERE user_id=? AND request_key=?',
    [userId, requestKey],
  )
  if (previous) {
    if (phase && phase.verifiedCents !== 'quote') throw new HttpError(409, '已结算过这组商品')
    const [lines] = await conn.execute<OrderLine[]>(`SELECT ${lineFields} FROM h5_order_items WHERE order_id=?`, [
      previous.id,
    ])
    const matching =
      lines.length === items.length &&
      items.every((item) =>
        lines.some(
          (line) =>
            line.itemId === item.itemId &&
            (!item.skuId || line.skuId === item.skuId) &&
            line.quantity === item.quantity &&
            line.unitCents === item.unitCents,
        ),
      )
    if (!matching || previous.pointsSpent !== (points ?? 0)) throw new HttpError(409, '此结算编号已用于另一笔订单')
    return { id: previous.id, status: previous.status, totalCents: previous.totalCents }
  }

  const sorted = items
    .slice()
    .sort((a, b) => `${a.itemId}:${a.skuId ?? ''}`.localeCompare(`${b.itemId}:${b.skuId ?? ''}`))
  const snapshots: Array<
    (typeof items)[number] & { skuId: string | null; skuName: string | null; title: string; provider: string }
  > = []
  for (const item of sorted) {
    const [[product]] = await conn.execute<RowDataPacket[]>(
      `SELECT i.title,${storePublicId('store.public_number')} AS storeNumber,${catalogProvider} AS provider,i.price_cents AS unitCents,i.stock,i.reward_points AS points
      FROM h5_catalog_items i ${catalogStore} WHERE i.id=? AND ${catalogVisible} AND i.kind='product' FOR UPDATE OF i`,
      [item.itemId],
    )
    if (!product) throw new HttpError(409, '购物车内有商品已下架，请重新选择')
    phase?.checkStore(product.storeNumber)
    if (points && product.points !== points) throw new HttpError(409, '所需积分已更新，请重新确认兑换')

    let resolvedSkuId: string | null = item.skuId ?? null
    let resolvedSkuName: string | null = null

    if (resolvedSkuId) {
      const [[sku]] = await conn.execute<RowDataPacket[]>(
        'SELECT id, name, price_cents AS priceCents, stock FROM h5_product_skus WHERE id=? AND item_id=? FOR UPDATE',
        [resolvedSkuId, item.itemId],
      )
      if (!sku) throw new HttpError(409, `${product.title}的所选规格已下架，请重新选择`)
      if (Number(sku.priceCents) !== item.unitCents)
        throw new HttpError(409, `${product.title}（${sku.name}）价格已更新，请刷新后再提交`)
      if (Number(sku.stock) < item.quantity) throw new HttpError(409, `${product.title}（${sku.name}）库存不足`)
      resolvedSkuName = String(sku.name)
    } else {
      const [productSkus] = await conn.execute<RowDataPacket[]>(
        'SELECT id, name, price_cents AS priceCents, stock FROM h5_product_skus WHERE item_id=? ORDER BY position ASC LIMIT 2 FOR UPDATE',
        [item.itemId],
      )
      if (productSkus.length > 1) {
        throw new HttpError(409, `请先为「${product.title}」选择商品规格`)
      }
      if (productSkus.length === 1) {
        const sku = productSkus[0]
        if (Number(sku.priceCents) !== item.unitCents)
          throw new HttpError(409, `${product.title}的价格已更新，请刷新后再提交`)
        if (Number(sku.stock) < item.quantity) throw new HttpError(409, `${product.title}库存不足`)
        resolvedSkuId = String(sku.id)
        resolvedSkuName = String(sku.name)
      } else {
        if (product.unitCents !== item.unitCents)
          throw new HttpError(409, `${product.title}的价格已更新，请刷新后再提交`)
        if (product.stock === null || product.stock < item.quantity)
          throw new HttpError(409, `${product.title}库存不足`)
      }
    }
    snapshots.push({
      ...item,
      skuId: resolvedSkuId,
      skuName: resolvedSkuName,
      title: product.title,
      provider: product.provider,
    })
  }
  const [[host]] = await conn.execute<RowDataPacket[]>(
    `SELECT discount_percent AS percent FROM h5_partner_applications
    WHERE user_id=? AND kind='host' AND status='approved'`,
    [userId],
  )
  const percent = points ? 100 : Number(host?.percent ?? 100)
  if (expectedPercent !== undefined && expectedPercent !== percent)
    throw new HttpError(409, '会员折扣已更新，请重新确认结算')
  const subtotal = snapshots.reduce((total, item) => total + item.quantity * item.unitCents, 0)
  const totalCents = points ? 0 : Math.round((subtotal * percent) / 100)
  if (new Set(snapshots.map((line) => line.itemId + ':' + line.skuId)).size !== snapshots.length) {
    throw new HttpError(400, '购物车有重复商品规格')
  }
  if (!points && totalCents < 1) throw new HttpError(409, '商品结算金额异常')
  if (phase?.verifiedCents === 'quote')
    return { priceCents: totalCents, description: snapshots[0].title + (snapshots.length > 1 ? '等商品' : '') }
  requirePayment(totalCents, phase)
  if (points) {
    const [[account]] = await conn.execute<RowDataPacket[]>(
      "SELECT COALESCE(SUM(quantity),0) AS balance FROM h5_wallet_entries WHERE user_id=? AND currency='points'",
      [userId],
    )
    if (Number(account.balance) < points) throw new HttpError(409, '当前积分不足')
    await conn.execute("INSERT INTO h5_wallet_entries(id,user_id,currency,quantity,label) VALUES (?,?,'points',?,?)", [
      randomUUID(),
      userId,
      -points,
      '兑换 ' + snapshots[0].title.slice(0, 110),
    ])
  }
  const orderId = randomUUID()
  await conn.execute(
    'INSERT INTO h5_orders (id,user_id,request_key,total_cents,points_spent,discount_percent) VALUES (?,?,?,?,?,?)',
    [orderId, userId, requestKey, totalCents, points ?? 0, percent],
  )
  for (const item of snapshots) {
    await conn.execute(
      `INSERT INTO h5_order_items (order_id,item_id,sku_key,sku_id,sku_name,title,provider,unit_cents,quantity)
      VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        orderId,
        item.itemId,
        item.skuId ?? '',
        item.skuId,
        item.skuName,
        item.title,
        item.provider,
        item.unitCents,
        item.quantity,
      ],
    )
    if (item.skuId) {
      await conn.execute('UPDATE h5_product_skus SET stock=stock-? WHERE id=?', [item.quantity, item.skuId])
    }
    await conn.execute('UPDATE h5_catalog_items SET stock=GREATEST(0, COALESCE(stock,0)-?) WHERE id=?', [
      item.quantity,
      item.itemId,
    ])
  }
  return { id: orderId, totalCents, status: 'submitted' }
}

// The caller holds the order lock. Even an older client must not cancel a paid order.
async function cartReceipts(conn: PoolConnection, id: string, userId: string) {
  const [records] = await conn.execute<RowDataPacket[]>(
    `SELECT total_cents AS cents,refund_state AS state FROM h5_wechat_receipts
     WHERE kind='cart' AND business_id=? AND user_id=? FOR UPDATE`,
    [id, userId],
  )
  return records
}

h5OrdersRouter.post('/orders/:id/cancel', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  await transaction(async (conn) => {
    await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [req.user.id])
    const [[order]] = await conn.execute<Ticket[]>(
      'SELECT status,points_spent AS pointsSpent FROM h5_orders WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!order) throw new HttpError(404, '订单不存在')
    if (order.status === 'cancelled') return
    if (order.status !== 'submitted') throw new HttpError(409, '请通过售后申请处理这笔订单')
    if ((await cartReceipts(conn, id, req.user.id)).length)
      throw new HttpError(409, '订单已付款，请在售后中申请退款，等待管理员审核')
    const [lines] = await conn.execute<OrderLine[]>(
      `SELECT ${lineFields} FROM h5_order_items WHERE order_id=? ORDER BY item_id, sku_key`,
      [id],
    )
    for (const line of lines) {
      if (line.skuId) {
        await conn.execute('UPDATE h5_product_skus SET stock=stock+? WHERE id=?', [line.quantity, line.skuId])
      }
      await conn.execute('UPDATE h5_catalog_items SET stock=COALESCE(stock,0)+? WHERE id=?', [
        line.quantity,
        line.itemId,
      ])
    }
    await conn.execute("UPDATE h5_orders SET status='cancelled' WHERE id=?", [id])
    if (order.pointsSpent) {
      await conn.execute(
        "INSERT INTO h5_wallet_entries(id,user_id,currency,quantity,label) VALUES (?,?,'points',?,'取消兑换退还积分')",
        [randomUUID(), req.user.id, order.pointsSpent],
      )
    }
  })
  res.json({ ok: true, refund: false })
})

h5OrdersRouter.put('/orders/:id/support', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const { message, type } = z
    .object({
      type: z.enum(['service', 'refund']).default('service'),
      message: z.string().trim().min(1, '请填写售后诉求').max(500),
    })
    .strict()
    .parse(req.body)
  await transaction(async (conn) => {
    const [[order]] = await conn.execute<Ticket[]>(
      'SELECT status,total_cents AS totalCents,points_spent AS points FROM h5_orders WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!order) throw new HttpError(404, '订单不存在')
    if (order.status === 'cancelled') throw new HttpError(409, '这笔订单已取消')
    const [[ticket]] = await conn.execute<RowDataPacket[]>(
      'SELECT refund_review AS review FROM h5_order_support WHERE order_id=? FOR UPDATE', [id],
    )
    if (ticket?.review === 'pending') throw new HttpError(409, '退款申请正在审核，请勿重复提交')
    if (type === 'refund') {
      const receipts = await cartReceipts(conn, id, req.user.id)
      if (order.points || receipts.length !== 1 || receipts[0].state ||
          receipts[0].cents !== order.totalCents || order.totalCents < 1)
        throw new HttpError(409, '当前订单无法申请微信退款，请联系客服核实')
    }
    const review = type === 'refund' ? 'pending' : null
    await conn.execute(
      `INSERT INTO h5_order_support (order_id,message,refund_review) VALUES (?,?,?)
      ON DUPLICATE KEY UPDATE message=?,resolved=FALSE,refund_review=?,refund_reason=NULL,
        created_at=GREATEST(UTC_TIMESTAMP(3),created_at + INTERVAL 1000 MICROSECOND)`,
      [id, message, review, message, review],
    )
  })
  res.json({ ok: true })
})
