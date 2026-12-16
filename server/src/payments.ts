import { randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Router, type Request, type Response } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { requireAuth } from './auth.js'
import { type PaymentPhase } from './checkout.js'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { checkoutActivity } from './h5-activities.js'
import { checkoutCourse } from './h5-education.js'
import { checkoutCart } from './h5-orders.js'
import { wechatPay } from './wechat-pay.js'
import { selfOperatedStore } from './wechat-pay-config.js'

const tradeKey = z.string().regex(/^pc[a-f0-9]{30}$/)
const inputSchema = z
  .object({
    kind: z.enum(['cart', 'activity', 'course']),
    targetId: z.string().uuid().optional(),
    amount: z.number().int().min(1).max(100000000),
    input: z.record(z.unknown()),
  })
  .strict()
type Checkout = z.infer<typeof inputSchema>
type Context = Checkout & { openid: string; description: string; storeNumber: string }
type Cache = { trade: string; userId: string; context: Context; expires: Date }
const cacheFields = 'trade_no AS trade,user_id AS userId,context,expires_at AS expires'
const receiptFields =
  'user_id AS userId,transaction_id AS transactionId,total_cents AS amount,result,refund_state AS refund'
const notFound = () => new HttpError(404, '本次支付已失效，请重新确认')
type Merchant = ReturnType<typeof wechatPay>

function directPayment(storeNumber: string, verifiedCents: PaymentPhase['verifiedCents']): PaymentPhase {
  return {
    verifiedCents,
    checkStore(actual) {
      if (!actual || actual !== storeNumber) throw new HttpError(409, '当前仅支持自营门店在线支付，请单独结算自营商品或项目')
    },
  }
}

async function checkout(conn: PoolConnection, uid: string, data: Checkout, phase: PaymentPhase) {
  if (data.kind === 'cart') return checkoutCart(conn, uid, data.input, phase)
  if (!data.targetId) throw new HttpError(400, '请选择要报名的项目')
  return data.kind === 'course'
    ? checkoutCourse(conn, uid, data.targetId, data.input, phase)
    : checkoutActivity(conn, uid, data.targetId, data.input, phase)
}

export const paymentsRouter = Router()
paymentsRouter.post('/prepare', requireAuth, async (req, res) => {
  const pay = wechatPay()
  let storeNumber: string
  try {
    storeNumber = selfOperatedStore(process.env)
  } catch {
    throw new HttpError(503, '微信支付暂未开放，请稍后再试')
  }
  const data = inputSchema.parse(req.body)
  const uid = req.user.id
  // Serialize retries per owner. The temporary data is also needed when the app is killed during payment.
  const prepared = await transaction(async (conn) => {
    const [[account]] = await conn.execute<RowDataPacket[]>(
      'SELECT wechat_openid AS openid FROM users WHERE id=? AND wechat_appid=? FOR UPDATE',
      [uid, pay.appid],
    )
    if (!account?.openid) throw new HttpError(403, '请使用当前小程序的微信账号登录后支付')
    const quote = await checkout(conn, uid, data, directPayment(storeNumber, 'quote'))
    if (quote.id) return { existing: quote }
    if (quote.priceCents !== data.amount) throw new HttpError(409, '价格有变化，请刷新后重新确认')
    const scope =
      data.kind === 'cart'
        ? 'cart:' + data.input.requestKey
        : data.kind + ':' + data.targetId + ('subjectKey' in quote ? ':' + quote.subjectKey : '')
    const context: Context = { ...data, openid: account.openid, description: quote.description!, storeNumber }
    const [[prev]] = await conn.execute<(RowDataPacket & Cache)[]>(
      'SELECT ' + cacheFields + ' FROM h5_checkout_cache WHERE user_id=? AND scope_key=? FOR UPDATE',
      [uid, scope],
    )
    if (prev) {
      if (!isDeepStrictEqual(prev.context, context))
        throw new HttpError(409, '上次付款尚未确认，暂不能更改内容，请稍后重试')
      return { cache: prev, retry: true }
    }
    const trade = 'pc' + randomBytes(15).toString('hex')
    const expires = new Date(Math.floor(Date.now() / 1000) * 1000 + 5 * 60_000)
    await conn.execute(
      'INSERT INTO h5_checkout_cache(trade_no,user_id,scope_key,context,expires_at,check_after) VALUES(?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 60 SECOND))',
      [trade, uid, scope, JSON.stringify(context), expires],
    )
    return { cache: { trade, userId: uid, context, expires }, retry: false }
  })
  if (prepared.existing) {
    if ('status' in prepared.existing && prepared.existing.status === 'cancelled') {
      return res.json({ state: 'cancelled' })
    }
    return res.json({ state: 'success', result: prepared.existing })
  }
  const { trade, context, expires } = prepared.cache
  const ending = expires.getTime() < Date.now() + 60_000
  if (prepared.retry || ending) {
    const result = await reconcile(pay, trade, uid, ending)
    if (result.state === 'closed') throw notFound()
    if (ending || result.state !== 'pending') return res.json(result)
  }
  const payment = await pay.prepare(trade, context.openid, context.amount, context.description, expires)
  res.json({ state: 'ready', trade, payment })
})

const successSchema = z.object({
  out_trade_no: tradeKey,
  transaction_id: z.string().min(1).max(64),
  trade_state: z.literal('SUCCESS'),
  trade_type: z.literal('JSAPI'),
  appid: z.string(),
  mchid: z.string(),
  amount: z.object({ total: z.number().int().positive(), currency: z.literal('CNY') }),
  payer: z.object({ openid: z.string().min(1) }),
})

function receiptResponse(row: RowDataPacket) {
  return row.refund ? { state: 'refund', refund: row.refund } : { state: 'success', result: row.result }
}

// Called exclusively with a verified API response or an authenticated, decrypted notification.
async function settle(pay: Merchant, raw: unknown) {
  const data = successSchema.parse(raw)
  const trade = data.out_trade_no
  if (pay.appid !== data.appid || pay.mchid !== data.mchid) throw new HttpError(400, '微信支付商户不匹配')
  const [owner] = await rows('SELECT user_id AS uid FROM h5_checkout_cache WHERE trade_no=?', [trade])
  return transaction(async (conn) => {
    // Lock the account before the context, in the same order as prepare.
    if (owner) await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [owner.uid])
    const [[cached]] = await conn.execute<(RowDataPacket & Cache)[]>(
      'SELECT ' + cacheFields + ' FROM h5_checkout_cache WHERE trade_no=? FOR UPDATE',
      [trade],
    )
    if (!cached) {
      const [[previous]] = await conn.execute<RowDataPacket[]>(
        'SELECT ' + receiptFields + ' FROM h5_wechat_receipts WHERE trade_no=? FOR UPDATE',
        [trade],
      )
      if (!previous || previous.transactionId !== data.transaction_id || previous.amount !== data.amount.total)
        throw notFound()
      return receiptResponse(previous)
    }
    const { userId, context } = cached
    if (context.openid !== data.payer.openid || context.amount !== data.amount.total)
      throw new HttpError(400, '微信支付信息与结算信息不一致')
    let result
    await conn.query('SAVEPOINT fulfillment')
    try {
      // Recheck the seller against the original server-side quote, even if new sales have been paused.
      result = await checkout(conn, userId, context, directPayment(context.storeNumber, data.amount.total))
      if (!result.id) throw new Error('未生成业务记录')
    } catch (error) {
      // Payment succeeded, but a final seat, SKU, or course may no longer be available.
      // Database/transient errors must roll back and retry rather than issuing a refund.
      if (!(error instanceof HttpError) || error.status >= 500) throw error
      await conn.query('ROLLBACK TO SAVEPOINT fulfillment')
      result = null
    }
    await conn.execute(
      'INSERT INTO h5_wechat_receipts(trade_no,transaction_id,user_id,kind,business_id,total_cents,result,refund_state,check_after) VALUES(?,?,?,?,?,?,?,?,?)',
      [
        trade,
        data.transaction_id,
        userId,
        context.kind,
        result?.id ?? null,
        context.amount,
        JSON.stringify(result ?? {}),
        result ? null : 'requested',
        result ? null : new Date(),
      ],
    )
    await conn.execute('DELETE FROM h5_checkout_cache WHERE trade_no=?', [trade])
    return result ? { state: 'success', result } : { state: 'refund', refund: 'requested' }
  })
}

async function reconcile(pay: Merchant, trade: string, uid: string, cancel = false) {
  const [cached] = await rows<Cache>(
    'SELECT ' + cacheFields + ' FROM h5_checkout_cache WHERE trade_no=? AND user_id=?',
    [trade, uid],
  )
  if (!cached) {
    const [receipt] = await rows(
      'SELECT ' + receiptFields + ' FROM h5_wechat_receipts WHERE trade_no=? AND user_id=?',
      [trade, uid],
    )
    if (!receipt) throw notFound()
    return receiptResponse(receipt)
  }
  const order = await pay.query(trade)
  const expired = cached.expires.getTime() <= Date.now()
  if (
    order.trade_state !== 'MISSING' &&
    (order.out_trade_no !== trade || order.mchid !== pay.mchid || order.appid !== pay.appid)
  ) {
    throw new HttpError(502, '微信查单结果不匹配')
  }
  if (order.trade_state === 'SUCCESS') return settle(pay, order)
  if (order.trade_state === 'NOTPAY' && (expired || cancel)) {
    await pay.close(trade)
  } else if (
    !['CLOSED', 'REVOKED', 'PAYERROR'].includes(order.trade_state) &&
    !(expired && order.trade_state === 'MISSING')
  ) {
    return { state: 'pending' }
  }
  await db.execute('DELETE FROM h5_checkout_cache WHERE trade_no=? AND user_id=?', [trade, uid])
  return { state: 'closed' }
}

paymentsRouter.post('/confirm', requireAuth, async (req, res) => {
  const { trade, cancel } = z.object({ trade: tradeKey, cancel: z.boolean().optional() }).strict().parse(req.body)
  res.json(await reconcile(wechatPay(), trade, req.user.id, cancel))
})

export async function notifyWechatPay(req: Request, res: Response) {
  try {
    const pay = wechatPay()
    const event = pay.notification(req.body.toString('utf8'), (key) => req.get(key))
    await settle(pay, event)
    res.status(204).end()
  } catch (error) {
    console.warn('微信支付通知未确认', error instanceof HttpError ? error.status : 'invalid or unavailable')
    res.status(500).json({ code: 'FAIL', message: '未确认' })
  }
}

async function processRefund(pay: Merchant, row: RowDataPacket) {
  const info = await pay.refund(row.trade, row.total, row.refund === 'processing')
  if (
    info.out_refund_no !== row.trade ||
    info.out_trade_no !== row.trade ||
    info.transaction_id !== row.transactionId ||
    info.amount?.total !== row.total ||
    info.amount?.refund !== row.total
  )
    throw new Error('退款结果不匹配')
  const status = info.status === 'SUCCESS' ? 'refunded' : info.status === 'PROCESSING' ? 'processing' : 'exception'
  if (status === 'exception') console.error('微信原路退款需要人工复核', row.trade)
  await db.execute('UPDATE h5_wechat_receipts SET refund_state=?,check_after=? WHERE trade_no=? AND refund_state=?', [
    status,
    status === 'processing' ? new Date(Date.now() + 60_000) : null,
    row.trade,
    row.refund,
  ])
}

// The same trade number doubles as an idempotent full-refund number.
export async function recoverPayments(owner?: string) {
  const pay = wechatPay()
  const scope = owner ? ' AND user_id=?' : ''
  const args = owner ? [owner] : []
  const due = await rows(
    'SELECT trade_no AS trade,user_id AS uid FROM h5_checkout_cache WHERE check_after<=UTC_TIMESTAMP(3)' +
      scope +
      ' ORDER BY check_after LIMIT 20',
    args,
  )
  const refunds = await rows(
    'SELECT trade_no AS trade,transaction_id AS transactionId,total_cents AS total,refund_state AS refund FROM h5_wechat_receipts WHERE check_after<=UTC_TIMESTAMP(3)' +
      scope +
      ' ORDER BY check_after LIMIT 20',
    args,
  )
  for (const row of [...refunds, ...due]) {
    const table = row.refund ? 'h5_wechat_receipts' : 'h5_checkout_cache'
    const [claim] = await db.execute<import('mysql2/promise').ResultSetHeader>(
      'UPDATE ' +
        table +
        ' SET check_after=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 60 SECOND) WHERE trade_no=? AND check_after<=UTC_TIMESTAMP(3)',
      [row.trade],
    )
    if (!claim.affectedRows) continue
    try {
      if (row.refund) await processRefund(pay, row)
      else await reconcile(pay, row.trade, row.uid)
    } catch {
      console.warn('微信支付需再次核对', row.trade)
    }
  }
}

export function startPaymentRecovery() {
  if (!process.env.WECHAT_PAY_MCH_ID) return () => {}
  let running = false
  const timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      await recoverPayments()
    } catch {
      console.warn('微信支付对账暂不可用，请检查配置和数据库迁移')
    } finally {
      running = false
    }
  }, 15_000)
  timer.unref()
  return () => clearInterval(timer)
}
