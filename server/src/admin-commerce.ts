import { Router } from 'express'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { publicUserIdSql } from './admin-members.js'
import { queueRefund } from './checkout.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { withOrderItems } from './h5-orders.js'
import { wechatPay } from './wechat-pay.js'

// Order operators can see applications but only staff with refund authority can decide them.
export const commerceRouter = Router({ caseSensitive: true })
const canReview = (level: string) => level === 'admin' || level === 'finance'
const uuid = z.string().uuid()
const publicId = publicUserIdSql('u.public_number')
const trade = z.string().regex(/^pc[a-f0-9]{30}$/)
const filter = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  q: z.string().trim().max(120).default(''),
  status: z.string().max(32).default(''),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
}).strict()

const orderList = (support: boolean) => `
  SELECT o.id,o.user_id AS uid,o.total_cents AS cents,o.discount_percent AS discountPercent,o.points_spent AS points,
    o.status AS orderStatus,${support ? "IF(s.resolved,'resolved','open')" : 'o.status'} AS status,
    ${support ? 's.created_at' : 'o.created_at'} AS createdAt, s.message AS note, s.resolved,
    s.created_at AS supportAt, o.created_at AS orderedAt, s.refund_review AS refundReview, s.refund_reason AS refundReason,
    (SELECT GROUP_CONCAT(DISTINCT title ORDER BY title SEPARATOR '、') FROM h5_order_items WHERE order_id=o.id) AS title,
    (SELECT GROUP_CONCAT(DISTINCT provider ORDER BY provider SEPARATOR '、') FROM h5_order_items WHERE order_id=o.id) AS provider,
    (SELECT w.refund_state FROM h5_wechat_receipts w
      WHERE w.kind='cart' AND w.business_id=o.id AND w.user_id=o.user_id LIMIT 1) AS refund
  FROM h5_orders o ${support ? '' : 'LEFT'} JOIN h5_order_support s ON s.order_id=o.id`

const receiptList = (reviews: boolean) => `
  SELECT w.trade_no AS id, w.user_id AS uid, w.kind, w.transaction_id AS transactionId,
    w.total_cents AS cents, w.business_id AS businessId, w.created_at AS createdAt,
    CASE w.kind WHEN 'cart' THEN '商品订单' WHEN 'course' THEN '课程订单' ELSE '活动订单' END AS title,
    CASE WHEN w.refund_state IS NOT NULL THEN w.refund_state
      WHEN s.refund_review='pending' AND s.resolved=FALSE AND o.status<>'cancelled' THEN 'review'
      WHEN s.refund_review='rejected' THEN 'rejected' ELSE 'paid' END AS status,
    o.status AS orderStatus, s.message AS note, s.created_at AS supportAt,
    s.refund_review AS refundReview, s.refund_reason AS refundReason
  FROM h5_wechat_receipts w
    LEFT JOIN h5_orders o ON w.kind='cart' AND o.id=w.business_id AND o.user_id=w.user_id
    LEFT JOIN h5_order_support s ON s.order_id=o.id
  ${reviews ? "WHERE w.refund_state IS NOT NULL OR s.refund_review IN ('pending','rejected')" : ''}`

// Don't join through the public feeds. Fulfilment records must survive delisting and expired qualifications.
const lists = {
  orders: orderList(false),
  'support-orders': orderList(true),
  payments: receiptList(false),
  refunds: receiptList(true),
  travel: `SELECT b.id,b.user_id AS uid,b.item_id AS businessId,b.status,b.created_at AS createdAt,
    b.phone,b.details AS note,b.pet_name AS petName,i.title,COALESCE(s.name,i.provider) AS provider,
    DATE_FORMAT(b.travel_day,'%Y-%m-%d') AS travelDay,DATE_FORMAT(b.checkout_day,'%Y-%m-%d') AS checkoutDay
    FROM h5_travel_bookings b JOIN h5_catalog_items i ON i.id=b.item_id LEFT JOIN h5_stores s ON s.id=i.store_id`,
  engagements: `SELECT r.id,r.user_id AS uid,r.item_id AS businessId,r.status,r.created_at AS createdAt,
    i.title,i.kind,COALESCE(s.name,i.provider) AS provider,i.starts_at AS startsAt,
    COALESCE(i.venue,s.address) AS venue,r.note,p.name AS petName,r.checked_in_at AS checkedAt
    FROM h5_engagements r JOIN h5_catalog_items i ON i.id=r.item_id LEFT JOIN h5_stores s ON s.id=i.store_id
    LEFT JOIN pets p ON p.id=r.pet_id AND p.user_id=r.user_id`,
  adoptions: `SELECT r.item_id AS id,r.user_id AS uid,r.user_id AS applicantId,r.created_at AS createdAt,r.phone,r.note,i.title,
    COALESCE(s.name,i.provider) AS provider,c.pet_name AS petName,c.city,c.requirements,
    CASE WHEN c.selected_user_id=r.user_id THEN IF(c.status='adopted','adopted','selected')
      ELSE COALESCE(c.status,'open') END AS status,c.selected_user_id=r.user_id AS chosen
    FROM h5_adoption_requests r JOIN h5_catalog_items i ON i.id=r.item_id
    LEFT JOIN h5_adoption_cases c ON c.item_id=r.item_id LEFT JOIN h5_stores s ON s.id=i.store_id`,
  signups: `SELECT r.id,r.user_id AS uid,r.activity_id AS businessId,r.created_at AS createdAt,
    IF(d.signup_id IS NULL,r.status,'redeemed') AS status,d.checked_at AS checkedAt,
    a.title,a.venue,a.starts_at AS startsAt,a.ends_at AS endsAt,s.name AS provider,r.participant_role AS participantRole,
    r.attendee_count AS seats,r.contact_phone AS phone,r.note,r.pet_name AS petName,r.paid_cents AS cents
    FROM h5_offline_activity_signups r JOIN h5_offline_activities a ON a.id=r.activity_id
    LEFT JOIN h5_activity_redemptions d ON d.signup_id=r.id LEFT JOIN h5_stores s ON s.id=a.store_id`,
  courses: `SELECT e.id,e.user_id AS uid,e.task_id AS businessId,e.enrolled_at AS createdAt,
    e.payment_status AS status,e.paid_cents AS cents,e.note,t.title,s.name AS provider,p.name AS petName,
    t.certificate_title AS certificateTitle,e.certificate_no AS certificateNo,JSON_LENGTH(t.steps) AS steps,
    (SELECT COUNT(*) FROM h5_education_task_checkins c WHERE c.task_id=e.task_id
      AND c.user_id=e.user_id AND c.subject_key=e.subject_key AND c.step_index<JSON_LENGTH(t.steps)) AS done
    FROM h5_education_enrollments e JOIN h5_education_tasks t ON t.id=e.task_id
    LEFT JOIN h5_stores s ON s.id=t.store_id LEFT JOIN pets p ON p.id=e.pet_id AND p.user_id=e.user_id`,
  checkins: `SELECT c.id,c.user_id AS uid,c.task_id AS businessId,c.completed_at AS createdAt,'checked' AS status,
    c.note,t.title,s.name AS provider,p.name AS petName,c.step_index+1 AS stepNumber,
    JSON_UNQUOTE(JSON_EXTRACT(t.steps,CONCAT('$[',c.step_index,'].title'))) AS stepTitle
    FROM h5_education_task_checkins c JOIN h5_education_tasks t ON t.id=c.task_id
    LEFT JOIN h5_stores s ON s.id=t.store_id LEFT JOIN pets p ON p.id=c.pet_id AND p.user_id=c.user_id`,
}

type Tab = keyof typeof lists
const financing = (tab: Tab) => tab === 'payments' || tab === 'refunds'
const isOrder = (tab: Tab) => tab === 'orders' || tab === 'support-orders'
const resource = (tab: Tab) => financing(tab) ? 'payments' : isOrder(tab) ? 'orders' : tab
const pageSize = 20

// Only fixed, literal routes and SQL fragments. No request-supplied identifiers.
for (const tab of Object.keys(lists) as Tab[]) {
  commerceRouter.get('/' + tab, async (req, res) => {
    const { q, page, status, from, to } = filter.parse(req.query)
    if (from && to && from > to) throw new HttpError(400, '结束日期不得早于开始日期')
    const where: string[] = []
    const args: string[] = []
    if (q) {
      const extra = financing(tab) ? ',d.transactionId,d.businessId'
        : isOrder(tab) || tab === 'adoptions' ? ',d.provider'
        : tab === 'courses' ? ',d.provider,d.businessId,d.certificateNo' : ',d.provider,d.businessId'
      where.push(`LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',d.id,d.title,u.display_name,
        ${publicId}${extra})))>0`)
      args.push(q)
    }
    if (tab==='orders' && status==='review') where.push("d.refundReview='pending' AND d.resolved=FALSE")
    else if (status) { where.push('d.status=?'); args.push(status) }
    if (from) { where.push('d.createdAt >= DATE_SUB(?,INTERVAL 8 HOUR)'); args.push(from) }
    if (to) { where.push('d.createdAt < DATE_ADD(?,INTERVAL 16 HOUR)'); args.push(to) }
    const query = `FROM (${lists[tab]}) d LEFT JOIN users u ON u.id=d.uid ${where.length ? 'WHERE '+where.join(' AND ') : ''}`
    const [summary, records] = await Promise.all([
      rows(`SELECT COUNT(*) AS total${financing(tab) ? `,COALESCE(SUM(d.cents),0) AS paid,
        COALESCE(SUM(IF(d.status='refunded',d.cents,0)),0) AS refunded,
        COALESCE(SUM(d.status='exception'),0) AS exceptions` : ''} ${query}`,args),
      rows<RowDataPacket & {id: string}>(`SELECT d.*,u.display_name AS customer,${publicId} AS publicId
        ${query} ORDER BY d.createdAt DESC,d.id,d.uid LIMIT ${pageSize} OFFSET ?`,[...args,(page-1)*pageSize]),
    ])
    const items = records.map(({uid,...row}) => {
      if (isOrder(tab) || financing(tab)) {
        row.canReviewRefund = row.refundReview==='pending' && canReview(res.locals.level) && uid!==req.user.id
      }
      return row
    })
    if (financing(tab)) {
      const lines = await withOrderItems(items.filter(r => r.kind==='cart' && r.businessId).map(r => ({id:r.businessId})))
      const byId = new Map(lines.map(order=>[order.id,order.items]))
      for (const item of items) if (item.kind==='cart') item.items=byId.get(item.businessId)
    }
    if (financing(tab)) {
      for (const field of ['paid','refunded','exceptions']) summary[0][field]=Number(summary[0][field])
    }
    res.json({ ...summary[0], items: isOrder(tab) ? await withOrderItems(items) : items, pageSize })
  })

  commerceRouter.get('/' + tab + '/:id/history', async (req,res) => {
    const id = (financing(tab) ? trade : uuid).parse(req.params.id)
    const events = await rows(`SELECT e.operation,e.reason,e.created_at AS createdAt,u.display_name AS operator
      FROM h5_commerce_events e LEFT JOIN users u ON u.id=e.operator_id WHERE e.resource=? AND e.record_id=?
      ORDER BY e.id DESC LIMIT 50`,[resource(tab),id])
    res.json({ events })
  })
}

const conflict = () => new HttpError(409, '记录状态已变化，请刷新后重试')
const reason = z.string().trim().min(1,'请填写处理原因').max(400)
async function audit(conn: PoolConnection, tab: Tab, id: string, operatorId: string, operation: string, note='') {
  await conn.execute(`INSERT INTO h5_commerce_events(resource,record_id,operator_id,operation,reason)
    VALUES(?,?,?,?,?)`,[resource(tab),id,operatorId,operation,note])
}

commerceRouter.patch('/orders/:id', async (req,res) => {
  const id = uuid.parse(req.params.id)
  const { action } = z.object({ action: z.enum(['confirm','complete']) }).strict().parse(req.body)
  const confirm = action === 'confirm'
  await transaction(async conn => {
    const [result] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_orders o SET status=? WHERE id=? AND status=? AND NOT EXISTS
       (SELECT 1 FROM h5_order_support s WHERE s.order_id=o.id AND s.resolved=FALSE)`,
      [confirm ? 'confirmed' : 'completed', id, confirm ? 'submitted' : 'confirmed'])
    if (!result.affectedRows) throw new HttpError(409,'订单状态已变化或有未处理的售后申请')
    await audit(conn,'orders',id,req.user.id,confirm ? '确认订单' : '完成订单')
  })
  res.json({ok:true})
})

const ticket = z.object({ reason, supportAt:z.string().datetime(), message:z.string().max(500) })
async function closeSupport(conn: PoolConnection, id: string, input: z.infer<typeof ticket>, decision?: 'approved'|'rejected') {
  // A service ticket must never authorize a payment, or close a pending refund.
  const [result] = await conn.execute<ResultSetHeader>(
    `UPDATE h5_order_support SET resolved=TRUE,refund_review=?,refund_reason=?
     WHERE order_id=? AND resolved=FALSE AND created_at=? AND BINARY message=BINARY ?
       AND refund_review <=> ?`,
    [decision??null,decision ? input.reason : null,id,new Date(input.supportAt),input.message,decision ? 'pending' : null])
  if (!result.affectedRows) throw conflict()
}
commerceRouter.patch('/support-orders/:id', async (req,res) => {
  const id = uuid.parse(req.params.id)
  const input = ticket.extend({action:z.literal('resolve')}).strict().parse(req.body)
  await transaction(async conn => {
    await closeSupport(conn,id,input)
    await audit(conn,'orders',id,req.user.id,'处理售后（未退款）',input.reason)
  })
  res.json({ok:true})
})

commerceRouter.patch('/engagements/:id', async (req,res) => {
  const id = uuid.parse(req.params.id)
  const data = z.discriminatedUnion('action',[
    z.object({action:z.literal('confirm')}).strict(),
    z.object({action:z.literal('cancel'),reason}).strict(),
    z.object({action:z.literal('redeem'),code:uuid}).strict(),
    z.object({action:z.literal('complete')}).strict(),
  ]).parse(req.body)
  if (data.action==='redeem' && data.code!==id) throw new HttpError(400,'预约核销码不正确')
  const next = {
    confirm: ['确认预约','confirmed',"i.kind='appointment' AND r.status='requested'"],
    cancel: ['取消预约或报名','cancelled',"r.status IN ('requested','confirmed','joined') AND r.checked_in_at IS NULL"],
    redeem: ['核销预约','completed',"i.kind='appointment' AND r.status='confirmed'"],
    complete: ['完成报名项目','completed',`i.kind='enrollment' AND r.status IN ('joined','confirmed')
      AND (i.starts_at IS NULL OR i.starts_at<=UTC_TIMESTAMP(3))`],
  }[data.action]
  await transaction(async conn => {
    const [result] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_engagements r JOIN h5_catalog_items i ON i.id=r.item_id SET r.status=? WHERE r.id=? AND ${next[2]}`,
      [next[1],id])
    if (!result.affectedRows) throw new HttpError(409,'状态已变更或尚未到项目开始时间')
    await audit(conn,'engagements',id,req.user.id,next[0],data.action==='cancel' ? data.reason : '')
  })
  res.json({ok:true})
})

commerceRouter.patch('/travel/:id', async (req,res) => {
  const id = uuid.parse(req.params.id)
  const {action,reason:note} = z.object({
    action:z.enum(['accepted','started','completed','cancelled']),reason:reason.optional(),
  }).strict().parse(req.body)
  if(action==='cancelled' && !note) throw new HttpError(400,'请填写取消原因')
  const [label,expected] = {
    accepted:['接受预订',"'requested'"],started:['开始服务',"'accepted'"],
    completed:['完成服务',"'started'"],cancelled:['取消预订',"'requested','accepted'"],
  }[action]
  await transaction(async conn => {
    const [result] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_travel_bookings SET status=? WHERE id=? AND status IN (${expected})`,[action,id])
    if (!result.affectedRows) throw conflict()
    await audit(conn,'travel',id,req.user.id,label,note)
  })
  res.json({ok:true})
})

commerceRouter.patch('/signups/:id', async (req,res) => {
  const id = uuid.parse(req.params.id)
  const {code} = z.object({action:z.literal('redeem'),code:z.string().trim().toUpperCase().regex(/^PC-ACT-[0-9A-F]{6}$/,'请填写完整的活动核销码')}).strict().parse(req.body)
  await transaction(async conn => {
    // The customer may cancel up to the start time. Never redeem before that deadline.
    const [[record]] = await conn.execute<RowDataPacket[]>(
      `SELECT r.id,UTC_TIMESTAMP(3) BETWEEN a.starts_at AND a.ends_at AS active
        FROM h5_offline_activity_signups r JOIN h5_offline_activities a ON a.id=r.activity_id
        WHERE r.id=? AND r.status='confirmed' AND r.checkin_code=? FOR UPDATE`,[id,code])
    if(!record) throw new HttpError(409,'请确认报名状态和核销码')
    if(!record.active) throw new HttpError(409,'仅可在活动开始后、结束前核销')
    const [[previous]] = await conn.execute<RowDataPacket[]>('SELECT signup_id FROM h5_activity_redemptions WHERE signup_id=? FOR UPDATE',[id])
    if(previous) throw new HttpError(409,'该报名已核销')
    await conn.execute('INSERT INTO h5_activity_redemptions(signup_id,operator_id) VALUES(?,?)',[id,req.user.id])
    await audit(conn,'signups',id,req.user.id,'活动核销')
  })
  res.json({ok:true})
})

// Both the signed provider response and our locked receipt must match before any money moves.
async function verifyReceipt(id:string) {
  const [receipt] = await rows('SELECT transaction_id AS tid,total_cents AS cents FROM h5_wechat_receipts WHERE trade_no=?',[id])
  if(!receipt) throw new HttpError(404,'微信收款记录不存在')
  const pay = wechatPay()
  const remote = await pay.query(id)
  if (remote.appid!==pay.appid || remote.mchid!==pay.mchid || remote.transaction_id!==receipt.tid ||
    remote.out_trade_no!==id || remote.amount?.total!==receipt.cents || remote.amount?.currency!=='CNY' ||
    !['SUCCESS','REFUND'].includes(remote.trade_state)) throw new HttpError(409,'微信流水与账本不一致，请人工复核')
  return {state:remote.trade_state as string, cents:receipt.cents, tid:receipt.tid}
}

commerceRouter.patch('/payments/:id',async (req,res)=>{
  const id = trade.parse(req.params.id)
  z.object({action:z.literal('verify')}).strict().parse(req.body)
  const verified = await verifyReceipt(id)
  const result = verified.state==='SUCCESS' ? '微信支付成功' : '微信交易已转入退款'
  await transaction(conn=>audit(conn,'payments',id,req.user.id,'核对微信流水',result))
  res.json({message:result+'，交易号和金额一致'})
})

const approve = ticket.extend({action:z.literal('approve'),cents:z.number().int().positive(),orderStatus:z.enum(['submitted','confirmed','completed'])}).strict()
const reject = ticket.extend({action:z.literal('reject')}).strict()
const decision = z.discriminatedUnion('action',[approve,reject])

commerceRouter.patch('/orders/:id/refund',async (req,res)=>{
  // The general orders permission also covers customer service. It does not grant refund authority.
  if(!canReview(res.locals.level)) throw new HttpError(403,'没有退款审核权限')
  const orderId = uuid.parse(req.params.id)
  const data = decision.parse(req.body)
  const records = await rows(`SELECT trade_no AS trade FROM h5_wechat_receipts
    WHERE kind='cart' AND business_id=? AND refund_state IS NULL`,[orderId])
  if(records.length!==1) throw conflict()
  res.json(await decideRefund(records[0].trade,req.user.id,data,orderId))
})

commerceRouter.patch('/refunds/:id',async (req,res)=>{
  if(!canReview(res.locals.level)) throw new HttpError(403,'没有退款审核权限')
  const id = trade.parse(req.params.id)
  const data = z.discriminatedUnion('action',[
    approve,reject,z.object({action:z.literal('recheck')}).strict(),
  ]).parse(req.body)

  if(data.action==='recheck') {
    const [receipt] = await rows(`SELECT transaction_id AS tid,total_cents AS cents,refund_state AS state
      FROM h5_wechat_receipts WHERE trade_no=? AND refund_state IN ('processing','exception')`,[id])
    if (!receipt) throw conflict()
    const result = await wechatPay().refund(id,receipt.cents,true)
    if(result.out_trade_no!==id || result.out_refund_no!==id || result.transaction_id!==receipt.tid ||
       result.amount?.refund!==receipt.cents || result.amount?.total!==receipt.cents)
      throw new HttpError(409,'微信退款信息不匹配，请人工复核')
    const state = result.status==='SUCCESS' ? 'refunded' : result.status==='PROCESSING' ? 'processing' : 'exception'
    await transaction(async conn=>{
      const [change] = await conn.execute<ResultSetHeader>(
        `UPDATE h5_wechat_receipts SET refund_state=?,check_after=?
          WHERE trade_no=? AND refund_state=?`,[state,state==='processing' ? new Date(Date.now()+60_000) : null,id,receipt.state])
      if (!change.affectedRows) throw conflict()
      await audit(conn,'refunds',id,req.user.id,'复核退款',state==='refunded' ? '微信确认已退款' : state==='processing' ? '微信处理中' : '需要人工复核')
    })
    return res.json({message:state==='refunded'?'微信确认已退款':state==='processing'?'微信处理中':'退款异常，请联系微信支付核查'})
  }

  res.json(await decideRefund(id,req.user.id,data))
})

async function decideRefund(id:string, operatorId:string, data:z.infer<typeof decision>, orderId?:string) {
  const [source] = await rows(`SELECT w.business_id AS orderId,w.user_id AS uid FROM h5_wechat_receipts w
    JOIN h5_order_support s ON s.order_id=w.business_id
    WHERE w.trade_no=? AND w.kind='cart' AND w.refund_state IS NULL AND s.resolved=FALSE AND s.refund_review='pending'`,[id])
  if(!source || (orderId && source.orderId!==orderId)) throw conflict()
  if(source.uid===operatorId) throw new HttpError(409,'不能审核自己的订单')
  const verification = data.action==='approve' ? await verifyReceipt(id) : null
  await transaction(async conn=>{
    // Verify the application again under lock after the network request.
    await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[source.uid])
    const [[order]] = await conn.execute<RowDataPacket[]>(
      `SELECT total_cents AS cents,status FROM h5_orders WHERE id=? AND user_id=? AND points_spent=0 AND status<>'cancelled' FOR UPDATE`,
      [source.orderId,source.uid])
    if(!order) throw conflict()
    await closeSupport(conn,source.orderId,data,data.action==='approve'?'approved':'rejected')
    const [receipts] = await conn.execute<RowDataPacket[]>(
      `SELECT trade_no AS trade,transaction_id AS tid,total_cents AS cents,refund_state AS state FROM h5_wechat_receipts
       WHERE kind='cart' AND business_id=? AND user_id=? FOR UPDATE`,[source.orderId,source.uid])
    if(receipts.length!==1 || receipts[0].trade!==id || receipts[0].state || receipts[0].cents!==order.cents) throw conflict()
    if (data.action==='approve') {
      if (verification?.state!=='SUCCESS' || verification.tid!==receipts[0].tid || verification.cents!==data.cents ||
          data.cents!==order.cents || data.orderStatus!==order.status) throw conflict()
      const [lines] = await conn.execute<RowDataPacket[]>(
        'SELECT item_id AS itemId,sku_id AS skuId,quantity FROM h5_order_items WHERE order_id=? ORDER BY item_id,sku_key',
        [source.orderId])
      if(!lines.length) throw conflict()
      for(const line of lines) {
        if(line.skuId) {
          const [sku] = await conn.execute<ResultSetHeader>(
            'UPDATE h5_product_skus SET stock=stock+? WHERE id=? AND item_id=?',[line.quantity,line.skuId,line.itemId])
          if(!sku.affectedRows) throw new HttpError(409,'原商品规格已移除，请先核对库存')
        }
        await conn.execute('UPDATE h5_catalog_items SET stock=COALESCE(stock,0)+? WHERE id=?',[line.quantity,line.itemId])
      }
      await conn.execute("UPDATE h5_orders SET status='cancelled' WHERE id=?",[source.orderId])
      if(!await queueRefund(conn,'cart',source.orderId,source.uid)) throw conflict()
    }
    const label = data.action==='approve'?'同意整单原路退款':'拒绝退款'
    await audit(conn,'refunds',id,operatorId,label,data.reason)
    await audit(conn,'orders',source.orderId,operatorId,label,data.reason)
  })
  return {message:data.action==='approve'?'已提交原路退款，到账状态以微信回执为准':'已拒绝退款，订单状态保持不变'}
}

// P0-4: 领养后台人工干预（选定申请人 / 确认已领养 / 重新开放领养）
commerceRouter.patch('/adoptions/:id', async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const data = z
    .object({
      action: z.enum(['select', 'adopt', 'reopen']),
      applicantId: uuid.optional(),
      reason,
    })
    .strict()
    .parse(req.body)
  await transaction(async (conn) => {
    const [[c]] = await conn.execute<RowDataPacket[]>('SELECT item_id,status,selected_user_id FROM h5_adoption_cases WHERE item_id=? FOR UPDATE', [itemId])
    if (!c) throw new HttpError(404, '领养档案不存在')
    if (data.action === 'reopen') {
      await conn.execute("UPDATE h5_adoption_cases SET status='open',selected_user_id=NULL,revision=revision+1 WHERE item_id=?", [itemId])
      await audit(conn, 'adoptions', itemId, req.user.id, '重新开放领养', data.reason)
      return
    }
    const targetUser = data.applicantId || c.selected_user_id
    if (!targetUser) throw new HttpError(400, '请指定目标申请人')
    const [[reqRow]] = await conn.execute<RowDataPacket[]>(
      'SELECT user_id FROM h5_adoption_requests WHERE item_id=? AND user_id=?',
      [itemId, targetUser],
    )
    if (!reqRow) throw new HttpError(404, '该领养申请记录不存在')
    const nextStatus = data.action === 'adopt' ? 'adopted' : 'matching'
    await conn.execute('UPDATE h5_adoption_cases SET status=?,selected_user_id=?,revision=revision+1 WHERE item_id=?', [
      nextStatus,
      targetUser,
      itemId,
    ])
    await audit(conn, 'adoptions', itemId, req.user.id, data.action === 'adopt' ? '后台确认完成领养' : '后台选定领养申请人', data.reason)
  })
  res.json({ message: data.action === 'reopen' ? '已重新开放领养' : data.action === 'adopt' ? '已确认完成领养' : '已选定领养申请人' })
})

// P0-4: 课程结业证书后台补发 / 撤销
commerceRouter.patch('/courses/:id', async (req, res) => {
  const enrollmentId = uuid.parse(req.params.id)
  const data = z
    .object({
      action: z.enum(['issue-cert', 'revoke-cert']),
      reason,
    })
    .strict()
    .parse(req.body)
  let certNo = ''
  await transaction(async (conn) => {
    const [[row]] = await conn.execute<RowDataPacket[]>(
      'SELECT id,certificate_no AS certificateNo FROM h5_education_enrollments WHERE id=? FOR UPDATE',
      [enrollmentId],
    )
    if (!row) throw new HttpError(404, '课程报名记录不存在')
    if (data.action === 'issue-cert') {
      certNo = row.certificateNo || 'PC-EDU-' + Date.now().toString(36).toUpperCase().slice(-6) + enrollmentId.slice(0, 4).toUpperCase()
      await conn.execute('UPDATE h5_education_enrollments SET certificate_no=? WHERE id=?', [certNo, enrollmentId])
      await audit(conn, 'courses', enrollmentId, req.user.id, '补发结业证书 ' + certNo, data.reason)
    } else {
      if (!row.certificateNo) throw new HttpError(409, '该报名尚未签发结业证书')
      await conn.execute("UPDATE h5_education_enrollments SET certificate_no='' WHERE id=?", [enrollmentId])
      await audit(conn, 'courses', enrollmentId, req.user.id, '撤销结业证书 ' + row.certificateNo, data.reason)
    }
  })
  res.json({ message: data.action === 'issue-cert' ? '已签发证书：' + certNo : '已撤销结业证书', certificateNo: certNo })
})

// P0-4: 5维评价均分统计与差评预警看板
commerceRouter.get('/ratings-board', async (req, res) => {
  const { kind, q, alertOnly } = z
    .object({
      kind: z.enum(['stores', 'products']).default('stores'),
      q: z.string().trim().max(120).default(''),
      alertOnly: z.enum(['0', '1']).default('0'),
    })
    .parse(req.query)

  if (kind === 'stores') {
    const args: string[] = []
    const where: string[] = ['TRUE']
    if (q) {
      where.push("LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',s.name,s.address)))>0")
      args.push(q)
    }
    const items = await rows(
      `SELECT s.id,s.name AS title,s.address AS subtitle,COUNT(r.user_id) AS reviewCount,
        ROUND(AVG((r.quality+r.attitude+r.hygiene+r.value_score+r.accuracy)/5),2) AS avgScore,
        ROUND(AVG(r.quality),2) AS dim1,ROUND(AVG(r.attitude),2) AS dim2,ROUND(AVG(r.hygiene),2) AS dim3,
        ROUND(AVG(r.value_score),2) AS dim4,ROUND(AVG(r.accuracy),2) AS dim5,
        SUM(((r.quality+r.attitude+r.hygiene+r.value_score+r.accuracy)/5)<3.5) AS lowCount,
        MAX(r.updated_at) AS latestAt
       FROM h5_store_reviews r JOIN h5_stores s ON s.id=r.store_id
       WHERE ${where.join(' AND ')}
       GROUP BY s.id,s.name,s.address
       ${alertOnly === '1' ? 'HAVING avgScore < 4.0 OR lowCount > 0' : ''}
       ORDER BY lowCount DESC,avgScore ASC,reviewCount DESC LIMIT 100`,
      args,
    )
    const recent = await rows(
      `SELECT r.store_id AS targetId,s.name AS targetTitle,u.display_name AS author,${publicId} AS publicId,
        ROUND((r.quality+r.attitude+r.hygiene+r.value_score+r.accuracy)/5,2) AS score,
        r.quality AS dim1,r.attitude AS dim2,r.hygiene AS dim3,r.value_score AS dim4,r.accuracy AS dim5,
        r.content,r.updated_at AS createdAt
       FROM h5_store_reviews r JOIN h5_stores s ON s.id=r.store_id LEFT JOIN users u ON u.id=r.user_id
       ${alertOnly === '1' ? 'WHERE (r.quality+r.attitude+r.hygiene+r.value_score+r.accuracy)/5 < 3.5' : ''}
       ORDER BY r.updated_at DESC LIMIT 30`,
    )
    return res.json({
      kind,
      dimensions: ['服务质量', '服务态度', '环境卫生', '性价比', '描述相符'],
      items,
      recent,
    })
  }

  const args: string[] = []
  const where: string[] = ['TRUE']
  if (q) {
    where.push("LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',i.title,COALESCE(s.name,i.provider))))>0")
    args.push(q)
  }
  const items = await rows(
    `SELECT i.id,i.title,COALESCE(s.name,i.provider) AS subtitle,COUNT(r.id) AS reviewCount,
      ROUND(AVG((COALESCE(r.quality_score,IF(r.rating='good',5,2))+COALESCE(r.accuracy_score,IF(r.rating='good',5,2))+
        COALESCE(r.packaging_score,IF(r.rating='good',5,2))+COALESCE(r.fulfillment_score,IF(r.rating='good',5,2))+
        COALESCE(r.value_score,IF(r.rating='good',5,2)))/5),2) AS avgScore,
      ROUND(AVG(COALESCE(r.quality_score,IF(r.rating='good',5,2))),2) AS dim1,
      ROUND(AVG(COALESCE(r.accuracy_score,IF(r.rating='good',5,2))),2) AS dim2,
      ROUND(AVG(COALESCE(r.packaging_score,IF(r.rating='good',5,2))),2) AS dim3,
      ROUND(AVG(COALESCE(r.fulfillment_score,IF(r.rating='good',5,2))),2) AS dim4,
      ROUND(AVG(COALESCE(r.value_score,IF(r.rating='good',5,2))),2) AS dim5,
      SUM(r.rating='bad') AS lowCount,MAX(r.created_at) AS latestAt
     FROM h5_product_reviews r JOIN h5_catalog_items i ON i.id=r.item_id LEFT JOIN h5_stores s ON s.id=i.store_id
     WHERE ${where.join(' AND ')}
     GROUP BY i.id,i.title,subtitle
     ${alertOnly === '1' ? 'HAVING avgScore < 4.0 OR lowCount > 0' : ''}
     ORDER BY lowCount DESC,avgScore ASC,reviewCount DESC LIMIT 100`,
    args,
  )
  const recent = await rows(
    `SELECT r.item_id AS targetId,i.title AS targetTitle,u.display_name AS author,${publicId} AS publicId,
      r.rating,r.sku_name AS skuName,
      ROUND((COALESCE(r.quality_score,IF(r.rating='good',5,2))+COALESCE(r.accuracy_score,IF(r.rating='good',5,2))+
        COALESCE(r.packaging_score,IF(r.rating='good',5,2))+COALESCE(r.fulfillment_score,IF(r.rating='good',5,2))+
        COALESCE(r.value_score,IF(r.rating='good',5,2)))/5,2) AS score,
      r.content,r.created_at AS createdAt
     FROM h5_product_reviews r JOIN h5_catalog_items i ON i.id=r.item_id LEFT JOIN users u ON u.id=r.user_id
     ${alertOnly === '1' ? "WHERE r.rating='bad'" : ''}
     ORDER BY r.created_at DESC LIMIT 30`,
  )
  res.json({
    kind,
    dimensions: ['商品品质', '图文相符', '包装完好', '履约速度', '性价比'],
    items,
    recent,
  })
})
