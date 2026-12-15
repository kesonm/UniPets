import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { dailyPoints, hostPlans } from '../../shared/partners.mjs'
import { requireAuth } from './auth.js'
import { catalogVisible, catalogStore, catalogProvider } from './catalog.js'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'

export const partnerRouter = Router()
export const partnerReviewRouter = Router()
const id = z.string().uuid()
const kind = z.enum(['franchise','creator','host'])
const profile = z.object({
  name:z.string().trim().min(1,'请填写联系人').max(80),
  phone:z.string().trim().regex(/^[+\d][\d ()-]{5,30}\d$/,'请填写有效联系电话'),
  note:z.string().trim().max(600),
  accounts:z.array(z.object({
    platform:z.string().trim().min(1,'请填写平台').max(40),
    handle:z.string().trim().min(1,'请填写平台账号').max(100),
    followers:z.number().int().min(0).max(2_000_000_000),
  }).strict()).max(10).default([]),
  tier:z.enum(['star','platinum','diamond']).optional(),
  giftContents:z.string().trim().max(500).optional(),
}).strict()
const fields = `id,kind,name,phone,note,accounts,tier,fee_cents AS feeCents,discount_percent AS percent,
  status,review_note AS reviewNote,created_at AS createdAt,gift_contents AS giftContents,delivery_note AS deliveryNote`

partnerRouter.get('/gifts',async (_req,res) => {
  res.json({items:await rows('SELECT tier,contents FROM h5_partner_gifts')})
})
partnerRouter.use(requireAuth)
partnerRouter.get('/application/:kind',async (req,res) => {
  const [application] = await rows(`SELECT ${fields} FROM h5_partner_applications WHERE user_id=? AND kind=?`,
    [req.user.id,kind.parse(req.params.kind)])
  res.json({application:application ?? null})
})

partnerRouter.post('/application/:kind',async (req,res) => {
  const type = kind.parse(req.params.kind)
  const input = profile.parse(req.body)
  const plan = hostPlans.find(p => p.id===input.tier)
  if (type==='host' && !plan) throw new HttpError(400,'请选择主理人礼包')
  if (type==='creator' && !input.accounts.length) throw new HttpError(400,'请至少填写一个平台账号')
  const keys = input.accounts.map(a => JSON.stringify([a.platform.toLowerCase(),a.handle.toLowerCase()]))
  if (new Set(keys).size !== keys.length) throw new HttpError(400,'请勿重复填写同一个平台账号')
  const owner = req.user.id
  await transaction(async conn => {
    await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[owner])
    const [[old]] = await conn.execute<RowDataPacket[]>(
      'SELECT status FROM h5_partner_applications WHERE user_id=? AND kind=? FOR UPDATE',[owner,type])
    if (old && old.status !== 'rejected') throw new HttpError(409,'已有申请，请查看当前进度')
    let contents = ''
    if (type==='host') {
      const [[gift]] = await conn.execute<RowDataPacket[]>('SELECT contents FROM h5_partner_gifts WHERE tier=? FOR SHARE',[plan!.id])
      contents=gift?.contents ?? ''
      if (contents!==(input.giftContents ?? '')) throw new HttpError(409,'礼包商品明细已更新，请刷新后重新确认')
    }
    const values = [input.name,input.phone,input.note,JSON.stringify(type==='creator' ? input.accounts : []),
      type==='host' ? plan!.id : null,type==='host' ? plan!.priceCents : 0,type==='host' ? plan!.percent : 100,contents]
    if (old) {
      await conn.execute(`UPDATE h5_partner_applications SET id=?,name=?,phone=?,note=?,accounts=?,tier=?,fee_cents=?,
        discount_percent=?,gift_contents=?,status='pending',review_note='',reviewed_at=NULL,reviewer_id=NULL,created_at=UTC_TIMESTAMP(3) WHERE user_id=? AND kind=?`,
        [randomUUID(),...values,owner,type])
    } else {
      await conn.execute(`INSERT INTO h5_partner_applications(id,user_id,kind,name,phone,note,accounts,tier,fee_cents,discount_percent,gift_contents)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,[randomUUID(),owner,type,...values])
    }
  })
  res.status(201).json({ok:true})
})

partnerReviewRouter.get('/applications',async (req,res) => {
  const status = z.enum(['pending','approved','rejected']).default('pending').parse(req.query.status)
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page)
  const list = await rows(`SELECT ${fields} FROM h5_partner_applications WHERE status=? ORDER BY created_at,id LIMIT 31 OFFSET ?`,[status,(page-1)*30])
  res.json({items:list.slice(0,30),hasMore:list.length>30})
})
partnerReviewRouter.put('/gifts/:tier',async (req,res) => {
  const tier = z.enum(['star','platinum','diamond']).parse(req.params.tier)
  const {contents} = z.object({contents:z.string().trim().max(500)}).strict().parse(req.body)
  await db.execute('INSERT INTO h5_partner_gifts (tier,contents) VALUES (?,?) ON DUPLICATE KEY UPDATE contents=?',[tier,contents,contents])
  res.json({ok:true})
})
partnerReviewRouter.get('/gifts',async (_req,res) => {
  res.json({items:await rows('SELECT tier,contents FROM h5_partner_gifts')})
})
partnerReviewRouter.post('/applications/:id/fulfill',async (req,res) => {
  const {note} = z.object({note:z.string().trim().min(1,'请填写快递单号或交付说明').max(180)}).strict().parse(req.body)
  const [updated] = await db.execute<import('mysql2/promise').ResultSetHeader>(
    `UPDATE h5_partner_applications SET delivery_note=?,fulfilled_at=UTC_TIMESTAMP(3)
      WHERE id=? AND kind='host' AND status='approved' AND fulfilled_at IS NULL`,[note,id.parse(req.params.id)])
  if (!updated.affectedRows) throw new HttpError(409,'请刷新确认当前礼包交付状态')
  res.json({ok:true})
})
partnerReviewRouter.post('/applications/:id',async (req,res) => {
  const applicationId = id.parse(req.params.id)
  const decision = z.object({status:z.enum(['approved','rejected']), note:z.string().trim().max(300),
    reference:z.string().trim().max(120).optional()}).strict().parse(req.body)
  await transaction(async conn => {
    const [[record]] = await conn.execute<RowDataPacket[]>('SELECT user_id,kind,status,note FROM h5_partner_applications WHERE id=? FOR UPDATE',[applicationId])
    if (!record || record.status!=='pending') throw new HttpError(409,'申请已处理或不存在')
    const paid = record.kind==='host' && decision.status==='approved'
    if (paid && !decision.reference) throw new HttpError(400,'请核实已收到对应礼包的全额款项并填写收款流水号')
    if (decision.status==='rejected' && !decision.note) throw new HttpError(400,'请填写退回原因')
    try {
      await conn.execute(`UPDATE h5_partner_applications SET status=?,review_note=?,payment_reference=?,reviewer_id=?,reviewed_at=UTC_TIMESTAMP(3)
        WHERE id=?`,[decision.status,decision.note,paid ? decision.reference! : null,req.user.id,applicationId])
    } catch (error) {
      if ((error as {code?:string}).code==='ER_DUP_ENTRY') throw new HttpError(409,'该收款流水号已用于另一份申请')
      throw error
    }
    if (record.kind==='creator' && decision.status==='approved') {
      await conn.execute(`INSERT INTO h5_creators(id,user_id,bio,published) VALUES (?,?,?,TRUE)
        ON DUPLICATE KEY UPDATE published=TRUE`,[randomUUID(),record.user_id,record.note])
    }
  })
  res.json({ok:true})
})

const today = 'DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)'
partnerRouter.get('/rewards',async (req,res) => {
  const owner = req.user.id
  if (req.query.statusOnly === '1') {
    const [status] = await rows(`SELECT EXISTS(SELECT 1 FROM h5_daily_checkins WHERE user_id=? AND day=${today}) AS checkedIn`,[owner])
    return res.json({checkedIn:Boolean(status.checkedIn)})
  }
  const [[summary],items,monthDays] = await Promise.all([
    rows(`SELECT DATE_FORMAT(${today},'%Y-%m-%d') AS day,
      COALESCE((SELECT SUM(quantity) FROM h5_wallet_entries WHERE user_id=? AND currency='points'),0) AS balance,
      EXISTS(SELECT 1 FROM h5_daily_checkins WHERE user_id=? AND day=${today}) AS checkedIn`,[owner,owner]),
    rows(`SELECT i.id,i.title,${catalogProvider} AS provider,i.reward_points AS points,sku.id AS skuId,sku.name AS skuName,
      COALESCE(sku.price_cents,i.price_cents) AS unitCents
      FROM h5_catalog_items i ${catalogStore} LEFT JOIN h5_product_skus sku ON sku.item_id=i.id
      WHERE ${catalogVisible} AND i.kind='product' AND i.reward_points>0 AND COALESCE(sku.stock,i.stock)>0
      ORDER BY i.reward_points,i.title,i.id,sku.position`),
    rows<{day:string}>(`SELECT DATE_FORMAT(day,'%Y-%m-%d') AS day FROM h5_daily_checkins
      WHERE user_id=? AND DATE_FORMAT(day,'%Y-%m')=DATE_FORMAT(${today},'%Y-%m') ORDER BY day`,[owner]),
  ])
  res.json({
    day:summary.day,
    balance:Number(summary.balance),
    checkedIn:Boolean(summary.checkedIn),
    checkedDays:monthDays.map(r => r.day),
    items,
  })
})
partnerRouter.post('/checkin',async (req,res) => {
  const result = await transaction(async conn => {
    const owner = req.user.id
    await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[owner])
    // Bind the day once so a request crossing midnight remains idempotent.
    const [[clock]] = await conn.execute<RowDataPacket[]>(`SELECT DATE_FORMAT(${today},'%Y-%m-%d') AS day`)
    const [[already]] = await conn.execute<RowDataPacket[]>('SELECT day FROM h5_daily_checkins WHERE user_id=? AND day=?',[owner,clock.day])
    if (!already) {
      await conn.execute('INSERT INTO h5_daily_checkins(user_id,day) VALUES (?,?)',[owner,clock.day])
      await conn.execute("INSERT INTO h5_wallet_entries(id,user_id,currency,quantity,label) VALUES (?,?,'points',?,'每日签到')",
        [randomUUID(),owner,dailyPoints])
    }
    const [[wallet]] = await conn.execute<RowDataPacket[]>(
      "SELECT COALESCE(SUM(quantity),0) AS balance FROM h5_wallet_entries WHERE user_id=? AND currency='points'", [owner])
    return {day: clock.day, awardedPoints: already ? 0 : dailyPoints, balance: Number(wallet.balance)}
  })
  res.json({ok:true,...result})
})

partnerReviewRouter.get('/goods',async (req,res) => {
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page)
  const q = z.string().trim().max(120).default('').parse(req.query.q)
  const items = await rows(`SELECT i.id,i.title,${catalogProvider} AS provider,i.reward_points AS points
    FROM h5_catalog_items i ${catalogStore} WHERE ${catalogVisible} AND i.kind='product' AND LOCATE(?,i.title)>0
    ORDER BY i.reward_points IS NULL,i.title,i.id LIMIT 31 OFFSET ?`,[q,(page-1)*30])
  res.json({items:items.slice(0,30),hasMore:items.length>30})
})
partnerReviewRouter.put('/goods/:id',async (req,res) => {
  const {points} = z.object({points:z.number().int().min(1).max(1_000_000).nullable()}).strict().parse(req.body)
  const [result] = await db.execute<import('mysql2/promise').ResultSetHeader>(
    "UPDATE h5_catalog_items SET reward_points=? WHERE id=? AND kind='product'",[points,id.parse(req.params.id)])
  if (!result.affectedRows) throw new HttpError(404,'商品不存在')
  res.json({ok:true})
})
