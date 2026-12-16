import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise'
import { z } from 'zod'
import { hostPlans } from '../../shared/partners.mjs'
import { publicUserIdSql, purchaseSummary, recentOrders } from './admin-members.js'
import { requireAuth } from './auth.js'
import { catalogVisible, catalogStore, catalogProvider } from './catalog.js'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'

export const partnerRouter = Router()
export const partnerReviewRouter = Router()
const id = z.string().uuid()
const kind = z.enum(['franchise', 'creator', 'host'])
const tierName = z.enum(['star', 'platinum', 'diamond'])
const pageNo = z.coerce.number().int().min(1).max(100000).default(1)
const price = z.number().int().min(1).max(10_000_000)
const percent = z.number().int().min(1).max(100)
const profile = z
  .object({
    name: z.string().trim().min(1, '请填写联系人').max(80),
    phone: z
      .string()
      .trim()
      .regex(/^[+\d][\d ()-]{5,30}\d$/, '请填写有效联系电话'),
    note: z.string().trim().max(600),
    accounts: z
      .array(
        z
          .object({
            platform: z.string().trim().min(1, '请填写平台').max(40),
            handle: z.string().trim().min(1, '请填写平台账号').max(100),
            followers: z.number().int().min(0).max(2_000_000_000),
          })
          .strict(),
      )
      .max(10)
      .default([]),
    tier: tierName.optional(),
    expectedFee: price.optional(),
    expectedPercent: percent.optional(),
    giftContents: z.string().trim().max(500).optional(),
  })
  .strict()
const fields = `id,kind,name,phone,note,accounts,tier,fee_cents AS feeCents,discount_percent AS percent,
  status,review_note AS reviewNote,created_at AS createdAt,gift_contents AS giftContents,delivery_note AS deliveryNote`

const offers = () =>
  rows(`SELECT p.tier,p.fee_cents AS priceCents,p.discount_percent AS percent,p.revision,
  COALESCE(g.contents,'') AS contents FROM h5_partner_plans p LEFT JOIN h5_partner_gifts g ON g.tier=p.tier ORDER BY p.tier`)

async function logChange(conn: PoolConnection, applicationId: string, operator: string, action: string, reason = '') {
  await conn.execute(
    `INSERT INTO h5_partner_history
      (application_id,user_id,kind,action,status,tier,discount_percent,fee_cents,operator_id,reason)
    SELECT id,user_id,kind,?,status,tier,discount_percent,fee_cents,?,?
      FROM h5_partner_applications WHERE id=?`,
    [action, operator, reason, applicationId],
  )
}

partnerRouter.get('/gifts', async (_req, res) => {
  res.json({ items: await offers() })
})
partnerRouter.use(requireAuth)
partnerRouter.get('/application/:kind', async (req, res) => {
  const [application] = await rows(`SELECT ${fields} FROM h5_partner_applications WHERE user_id=? AND kind=?`, [
    req.user.id,
    kind.parse(req.params.kind),
  ])
  res.json({ application: application ?? null })
})

partnerRouter.post('/application/:kind', async (req, res) => {
  const type = kind.parse(req.params.kind)
  const input = profile.parse(req.body)
  const plan = hostPlans.find((p) => p.id === input.tier)
  if (type === 'host' && !plan) throw new HttpError(400, '请选择主理人礼包')
  if (type === 'creator' && !input.accounts.length) throw new HttpError(400, '请至少填写一个平台账号')
  const keys = input.accounts.map((a) => JSON.stringify([a.platform.toLowerCase(), a.handle.toLowerCase()]))
  if (new Set(keys).size !== keys.length) throw new HttpError(400, '请勿重复填写同一个平台账号')
  const owner = req.user.id
  await transaction(async (conn) => {
    await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [owner])
    const [[old]] = await conn.execute<RowDataPacket[]>(
      'SELECT status FROM h5_partner_applications WHERE user_id=? AND kind=? FOR UPDATE',
      [owner, type],
    )
    if (old && old.status !== 'rejected') throw new HttpError(409, '已有申请，请查看当前进度')
    let contents = ''
    let fee = 0,
      discount = 100
    if (type === 'host' && plan) {
      const [[gift]] = await conn.execute<RowDataPacket[]>(
        `SELECT p.fee_cents AS fee,p.discount_percent AS percent,g.contents
        FROM h5_partner_plans p LEFT JOIN h5_partner_gifts g ON g.tier=p.tier WHERE p.tier=? FOR SHARE`,
        [plan.id],
      )
      // Legacy clients know the original prices only. Never charge a revised offer silently.
      if (
        !gift ||
        (gift.contents ?? '') !== (input.giftContents ?? '') ||
        gift.fee !== (input.expectedFee ?? plan.priceCents) ||
        gift.percent !== (input.expectedPercent ?? plan.percent)
      )
        throw new HttpError(409, '礼包内容或权益已更新，请刷新后重新确认')
      contents = gift.contents ?? ''
      fee = gift.fee
      discount = gift.percent
    }
    const applicationId = randomUUID()
    const values = [
      input.name,
      input.phone,
      input.note,
      JSON.stringify(type === 'creator' ? input.accounts : []),
      type === 'host' ? plan!.id : null,
      fee,
      discount,
      contents,
    ]
    if (old) {
      await conn.execute(
        `UPDATE h5_partner_applications SET id=?,name=?,phone=?,note=?,accounts=?,tier=?,fee_cents=?,
        discount_percent=?,gift_contents=?,status='pending',review_note='',reviewed_at=NULL,reviewer_id=NULL,created_at=UTC_TIMESTAMP(3) WHERE user_id=? AND kind=?`,
        [applicationId, ...values, owner, type],
      )
    } else {
      await conn.execute(
        `INSERT INTO h5_partner_applications(id,user_id,kind,name,phone,note,accounts,tier,fee_cents,discount_percent,gift_contents)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [applicationId, owner, type, ...values],
      )
    }
    await logChange(conn, applicationId, owner, old ? '重新申请' : '申请入驻')
  })
  res.status(201).json({ ok: true })
})

const userCode = publicUserIdSql('u.public_number')
partnerReviewRouter.get('/applications', async (req, res) => {
  const status = z
    .enum(['pending', 'approved', 'rejected', 'paused', 'revoked', 'all'])
    .default('pending')
    .parse(req.query.status)
  const type = z
    .union([kind, z.literal('cooperation')])
    .optional()
    .parse(req.query.kind)
  const tier = tierName.optional().parse(req.query.tier)
  const q = z.string().trim().max(120).default('').parse(req.query.q)
  const page = pageNo.parse(req.query.page)
  const clauses = ['TRUE']
  const params: (string | number)[] = []
  if (status !== 'all') {
    clauses.push('a.status=?')
    params.push(status)
  }
  if (type === 'cooperation') clauses.push("a.kind IN ('creator','franchise')")
  else if (type) {
    clauses.push('a.kind=?')
    params.push(type)
  }
  if (tier) {
    clauses.push('a.tier=?')
    params.push(tier)
  }
  if (q) {
    clauses.push(`LOCATE(?,CONCAT_WS(' ',a.name,a.phone,u.display_name,u.username,${userCode},a.payment_reference))>0`)
    params.push(q)
  }
  const list = await rows(
    `SELECT a.*,u.display_name AS nickname,${userCode} AS publicId,
      reviewer.display_name AS reviewer
    FROM (SELECT ${fields},user_id,reviewer_id,payment_reference,reviewed_at AS reviewedAt,
      fulfilled_at AS fulfilledAt FROM h5_partner_applications) a
    JOIN users u ON u.id=a.user_id LEFT JOIN users reviewer ON reviewer.id=a.reviewer_id
    WHERE ${clauses.join(' AND ')} ORDER BY (a.status='pending') DESC,a.createdAt DESC,a.id DESC LIMIT 31 OFFSET ?`,
    [...params, (page - 1) * 30],
  )
  res.json({ items: list.slice(0, 30), hasMore: list.length > 30 })
})

partnerReviewRouter.get('/applications/:id/history', async (req, res) => {
  const [record] = await rows('SELECT user_id,kind FROM h5_partner_applications WHERE id=?', [id.parse(req.params.id)])
  if (!record) throw new HttpError(404, '申请不存在或已更新')
  const page = pageNo.parse(req.query.page)
  const events = await rows(
    `SELECT e.action,e.reason,e.status,e.fee_cents AS feeCents,e.discount_percent AS percent,e.tier,
    e.created_at AS createdAt,operator.display_name AS operator FROM h5_partner_history e
    LEFT JOIN users operator ON operator.id=e.operator_id
    WHERE e.user_id=? AND e.kind=? ORDER BY e.id DESC LIMIT 31 OFFSET ?`,
    [record.user_id, record.kind, (page - 1) * 30],
  )
  res.json({
    items: events.slice(0, 30),
    hasMore: events.length > 30,
    summary: record.kind === 'host' ? await purchaseSummary(record.user_id) : null,
    orders: record.kind === 'host' ? await recentOrders(record.user_id) : [],
  })
})

partnerReviewRouter.put('/gifts/:tier', async (req, res) => {
  const tier = tierName.parse(req.params.tier)
  const data = z
    .object({
      contents: z.string().trim().max(500),
      priceCents: price.optional(),
      percent: percent.optional(),
      revision: z.number().int().positive().optional(),
    })
    .strict()
    .parse(req.body)
  if ((data.priceCents !== undefined || data.percent !== undefined) && !data.revision)
    throw new HttpError(400, '请重新加载等级配置')
  await transaction(async (conn) => {
    const [result] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_partner_plans SET revision=revision+1,
      fee_cents=COALESCE(?,fee_cents),discount_percent=COALESCE(?,discount_percent) WHERE tier=? AND (? IS NULL OR revision=?)`,
      [data.priceCents ?? null, data.percent ?? null, tier, data.revision ?? null, data.revision ?? null],
    )
    if (!result.affectedRows) throw new HttpError(409, '等级配置已修改，请刷新后重试')
    await conn.execute('INSERT INTO h5_partner_gifts (tier,contents) VALUES (?,?) ON DUPLICATE KEY UPDATE contents=?', [
      tier,
      data.contents,
      data.contents,
    ])
  })
  res.json({ ok: true })
})
partnerReviewRouter.get('/gifts', async (_req, res) => {
  res.json({ items: await offers() })
})

partnerReviewRouter.post('/applications/:id/fulfill', async (req, res) => {
  const applicationId = id.parse(req.params.id)
  const { note } = z
    .object({ note: z.string().trim().min(1, '请填写快递单号或交付说明').max(180) })
    .strict()
    .parse(req.body)
  await transaction(async (conn) => {
    const [updated] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_partner_applications SET delivery_note=?,fulfilled_at=UTC_TIMESTAMP(3)
        WHERE id=? AND kind='host' AND status='approved' AND fulfilled_at IS NULL`,
      [note, applicationId],
    )
    if (!updated.affectedRows) throw new HttpError(409, '请刷新确认当前礼包交付状态')
    await logChange(conn, applicationId, req.user.id, '礼包交付', note)
  })
  res.json({ ok: true })
})

partnerReviewRouter.post('/applications/:id/manage', async (req, res) => {
  const applicationId = id.parse(req.params.id)
  const data = z
    .object({
      action: z.enum(['pause', 'restore', 'revoke', 'tier']),
      reason: z.string().trim().min(1, '请填写操作原因').max(300),
      expectedStatus: z.enum(['approved', 'paused', 'revoked']),
      expectedTier: tierName.nullable(),
      tier: tierName.optional(),
      revision: z.number().int().positive().optional(),
    })
    .strict()
    .parse(req.body)
  const actionNames = { pause: '暂停权益', restore: '恢复权益', revoke: '撤销身份', tier: '调整等级' }
  const status = { pause: 'paused', restore: 'approved', revoke: 'revoked', tier: 'approved' }[data.action]
  await transaction(async (conn) => {
    const [[app]] = await conn.execute<RowDataPacket[]>(
      'SELECT user_id,kind,status,tier,discount_percent FROM h5_partner_applications WHERE id=? FOR UPDATE',
      [applicationId],
    )
    if (!app || app.status !== data.expectedStatus || app.tier !== data.expectedTier)
      throw new HttpError(409, '身份已变更，请刷新后重试')
    if (
      (data.action === 'pause' && app.status !== 'approved') ||
      (data.action === 'restore' && app.status === 'approved') ||
      (data.action === 'revoke' && app.status === 'revoked')
    )
      throw new HttpError(409, '当前状态不可执行该操作')
    if (data.action === 'tier') {
      if (app.kind !== 'host' || app.status !== 'approved' || !data.tier || !data.revision)
        throw new HttpError(400, '请对已通过的主理人选择新等级')
      const [[plan]] = await conn.execute<RowDataPacket[]>(
        'SELECT discount_percent FROM h5_partner_plans WHERE tier=? AND revision=? FOR SHARE',
        [data.tier, data.revision],
      )
      if (!plan) throw new HttpError(409, '等级权益已变更，请刷新后重新确认')
      // The original receipt and delivery belong to the purchased gift, not to the later benefit level.
      await conn.execute('UPDATE h5_partner_applications SET tier=?,discount_percent=? WHERE id=?', [
        data.tier,
        plan.discount_percent,
        applicationId,
      ])
    } else {
      await conn.execute('UPDATE h5_partner_applications SET status=?,review_note=? WHERE id=?', [
        status,
        data.reason,
        applicationId,
      ])
      if (app.kind === 'creator')
        await conn.execute('UPDATE h5_creators SET published=? WHERE user_id=?', [status === 'approved', app.user_id])
    }
    await logChange(conn, applicationId, req.user.id, actionNames[data.action], data.reason)
  })
  res.json({ ok: true })
})

partnerReviewRouter.post('/applications/:id', async (req, res) => {
  const applicationId = id.parse(req.params.id)
  const decision = z
    .object({
      status: z.enum(['approved', 'rejected']),
      note: z.string().trim().max(300),
      reference: z.string().trim().max(120).optional(),
    })
    .strict()
    .parse(req.body)
  await transaction(async (conn) => {
    const [[record]] = await conn.execute<RowDataPacket[]>(
      'SELECT user_id,kind,status,note FROM h5_partner_applications WHERE id=? FOR UPDATE',
      [applicationId],
    )
    if (!record || record.status !== 'pending') throw new HttpError(409, '申请已处理或不存在')
    const paid = record.kind === 'host' && decision.status === 'approved'
    if (paid && !decision.reference) throw new HttpError(400, '请核实已收到对应礼包的全额款项并填写收款流水号')
    if (decision.status === 'rejected' && !decision.note) throw new HttpError(400, '请填写退回原因')
    try {
      await conn.execute(
        `UPDATE h5_partner_applications SET status=?,review_note=?,payment_reference=?,reviewer_id=?,reviewed_at=UTC_TIMESTAMP(3)
        WHERE id=?`,
        [decision.status, decision.note, paid ? decision.reference! : null, req.user.id, applicationId],
      )
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new HttpError(409, '该收款流水号已用于另一份申请')
      throw error
    }
    await logChange(
      conn,
      applicationId,
      req.user.id,
      decision.status === 'approved' ? '审核通过' : '退回申请',
      decision.note,
    )
    if (record.kind === 'creator' && decision.status === 'approved') {
      await conn.execute(
        `INSERT INTO h5_creators(id,user_id,bio,published) VALUES (?,?,?,TRUE)
        ON DUPLICATE KEY UPDATE published=TRUE`,
        [randomUUID(), record.user_id, record.note],
      )
    }
  })
  res.json({ ok: true })
})

partnerReviewRouter.get('/points', async (req, res) => {
  const page = pageNo.parse(req.query.page)
  const q = z.string().trim().max(120).default('').parse(req.query.q)
  const [rule] = await rows('SELECT daily_points AS dailyPoints FROM h5_points_rule WHERE id=1')
  const ledger = await rows(
    `SELECT w.created_at AS createdAt,w.label,w.quantity,u.display_name AS nickname,
    ${userCode} AS publicId FROM h5_wallet_entries w JOIN users u ON u.id=w.user_id
    WHERE w.currency='points' AND LOCATE(?,CONCAT_WS(' ',u.display_name,u.username,${userCode},w.label))>0
    ORDER BY w.created_at DESC,w.id DESC LIMIT 31 OFFSET ?`,
    [q, (page - 1) * 30],
  )
  res.json({ ...rule, items: ledger.slice(0, 30), hasMore: ledger.length > 30 })
})
partnerReviewRouter.put('/points', async (req, res) => {
  const points = z.number().int().min(1).max(100000)
  const data = z.object({ dailyPoints: points, previous: points }).strict().parse(req.body)
  const [result] = await db.execute<ResultSetHeader>(
    'UPDATE h5_points_rule SET daily_points=? WHERE id=1 AND daily_points=?',
    [data.dailyPoints, data.previous],
  )
  if (!result.affectedRows) throw new HttpError(409, '积分规则已修改，请重新加载')
  res.json({ ok: true })
})

const today = 'DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)'
partnerRouter.get('/rewards', async (req, res) => {
  const owner = req.user.id
  if (req.query.statusOnly === '1') {
    const [status] = await rows(
      `SELECT EXISTS(SELECT 1 FROM h5_daily_checkins WHERE user_id=? AND day=${today}) AS checkedIn`,
      [owner],
    )
    return res.json({ checkedIn: Boolean(status.checkedIn) })
  }
  const [[summary], items, monthDays] = await Promise.all([
    rows(
      `SELECT DATE_FORMAT(${today},'%Y-%m-%d') AS day, (SELECT daily_points FROM h5_points_rule WHERE id=1) AS dailyPoints,
      COALESCE((SELECT SUM(quantity) FROM h5_wallet_entries WHERE user_id=? AND currency='points'),0) AS balance,
      EXISTS(SELECT 1 FROM h5_daily_checkins WHERE user_id=? AND day=${today}) AS checkedIn`,
      [owner, owner],
    ),
    rows(`SELECT i.id,i.title,${catalogProvider} AS provider,i.reward_points AS points,sku.id AS skuId,sku.name AS skuName,
      COALESCE(sku.price_cents,i.price_cents) AS unitCents
      FROM h5_catalog_items i ${catalogStore} LEFT JOIN h5_product_skus sku ON sku.item_id=i.id
      WHERE ${catalogVisible} AND i.kind='product' AND i.reward_points>0 AND COALESCE(sku.stock,i.stock)>0
      ORDER BY i.reward_points,i.title,i.id,sku.position`),
    rows<{ day: string }>(
      `SELECT DATE_FORMAT(day,'%Y-%m-%d') AS day FROM h5_daily_checkins
      WHERE user_id=? AND DATE_FORMAT(day,'%Y-%m')=DATE_FORMAT(${today},'%Y-%m') ORDER BY day`,
      [owner],
    ),
  ])
  res.json({
    day: summary.day,
    dailyPoints: summary.dailyPoints,
    balance: Number(summary.balance),
    checkedIn: Boolean(summary.checkedIn),
    checkedDays: monthDays.map((r) => r.day),
    items,
  })
})
partnerRouter.post('/checkin', async (req, res) => {
  const result = await transaction(async (conn) => {
    const owner = req.user.id
    await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [owner])
    // Bind the day once so a request crossing midnight remains idempotent.
    const [[clock]] = await conn.execute<RowDataPacket[]>(`SELECT DATE_FORMAT(${today},'%Y-%m-%d') AS day,
      daily_points AS dailyPoints FROM h5_points_rule WHERE id=1 FOR SHARE`)
    const dailyPoints = Number(clock.dailyPoints)
    const [[already]] = await conn.execute<RowDataPacket[]>('SELECT day FROM h5_daily_checkins WHERE user_id=? AND day=?', [
      owner,
      clock.day,
    ])
    if (!already) {
      await conn.execute('INSERT INTO h5_daily_checkins(user_id,day) VALUES (?,?)', [owner, clock.day])
      await conn.execute(
        "INSERT INTO h5_wallet_entries(id,user_id,currency,quantity,label) VALUES (?,?,'points',?,'每日签到')",
        [randomUUID(), owner, dailyPoints],
      )
    }
    const [[wallet]] = await conn.execute<RowDataPacket[]>(
      "SELECT COALESCE(SUM(quantity),0) AS balance FROM h5_wallet_entries WHERE user_id=? AND currency='points'",
      [owner],
    )
    return { day: clock.day, awardedPoints: already ? 0 : dailyPoints, balance: Number(wallet.balance) }
  })
  res.json({ ok: true, ...result })
})

partnerReviewRouter.get('/goods', async (req, res) => {
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page)
  const q = z.string().trim().max(120).default('').parse(req.query.q)
  const items = await rows(
    `SELECT i.id,i.title,${catalogProvider} AS provider,i.reward_points AS points
    FROM h5_catalog_items i ${catalogStore} WHERE ${catalogVisible} AND i.kind='product' AND LOCATE(?,i.title)>0
    ORDER BY i.reward_points IS NULL,i.title,i.id LIMIT 31 OFFSET ?`,
    [q, (page - 1) * 30],
  )
  res.json({ items: items.slice(0, 30), hasMore: items.length > 30 })
})
partnerReviewRouter.put('/goods/:id', async (req, res) => {
  const { points } = z
    .object({ points: z.number().int().min(1).max(1_000_000).nullable() })
    .strict()
    .parse(req.body)
  const [result] = await db.execute<import('mysql2/promise').ResultSetHeader>(
    "UPDATE h5_catalog_items SET reward_points=? WHERE id=? AND kind='product'",
    [points, id.parse(req.params.id)],
  )
  if (!result.affectedRows) throw new HttpError(404, '商品不存在')
  res.json({ ok: true })
})
