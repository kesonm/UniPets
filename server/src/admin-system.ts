import { randomUUID } from 'node:crypto'
import { Router, type RequestHandler } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { hashPassword, verifyPassword } from './auth.js'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { publicUserIdSql } from './admin-members.js'
import { labels } from './review-core.js'

const role = z.enum(['reviewer', 'finance', 'support', 'operations'])
const fulfillment = 'commerce/(orders|engagements|travel|adoptions|signups|courses|checkins|support-orders|ratings-board)'
const permissions: Record<z.infer<typeof role>, RegExp> = {
  reviewer: /^\/(reviews(?!\/(rules|risk-words))|stores\/(institutions|jobs)|qualification-history|commerce\/ratings-board)(\/|$)/,
  support: new RegExp('^/(support|members/users/|' + fulfillment + ')(/|$)'),
  finance: /^\/commerce\/(payments|refunds|orders|support-orders)(\/|$)/,
  operations: new RegExp(
    '^/(users|members|stores|partners|pets|products|services|posts|stories|support|reviews|home-settings|qualification-history|recommendation-labels|home-promotions|service-categories|' +
      fulfillment +
      ')(/|$)',
  ),
}

export const checkAdmin: RequestHandler = async (req, res, next) => {
  const level = req.isAdmin ? 'admin' : (await rows('SELECT role FROM admin_access WHERE user_id=?', [req.user.id]))[0]?.role
  if (!level) throw new HttpError(403, '当前账号没有管理员权限')
  res.locals.level = level
  res.set('Cache-Control', 'private, no-store')
  if (!['GET', 'HEAD'].includes(req.method)) {
    const path = req.path.slice(0, 250)
    res.on('finish', () => {
      void db
        .execute('INSERT INTO admin_audit(user_id,method,resource,result) VALUES(?,?,?,?)', [req.user.id, req.method, path, res.statusCode])
        .catch(() => console.error('后台操作日志写入失败'))
    })
  }
  if (level !== 'admin' && !['/me', '/me/password', '/dashboard'].includes(req.path) && !permissions[role.parse(level)].test(req.path)) {
    throw new HttpError(403, '当前岗位无此权限')
  }
  next()
}

export const adminSystem = Router()

adminSystem.post('/me/password', async (req, res) => {
  const { currentPassword, newPassword } = z
    .object({
      currentPassword: z.string().min(1, '请输入当前密码').max(128),
      newPassword: z.string().min(8, '新密码至少 8 位').max(128, '新密码不能超过 128 位'),
    })
    .strict()
    .parse(req.body)
  if (currentPassword === newPassword) throw new HttpError(400, '新密码不能与当前密码相同')
  const [account] = await rows<{ passwordHash: string | null }>('SELECT password_hash AS passwordHash FROM users WHERE id=?', [req.user.id])
  if (!account?.passwordHash || !(await verifyPassword(currentPassword, account.passwordHash))) {
    throw new HttpError(400, '当前密码不正确')
  }
  const nextHash = await hashPassword(newPassword)
  await transaction(async (conn) => {
    await conn.execute('UPDATE users SET password_hash=? WHERE id=?', [nextHash, req.user.id])
    await conn.execute('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', [req.user.id, req.tokenHash])
  })
  res.json({ ok: true })
})

adminSystem.get('/dashboard', async (_req, res) => {
  const [summary] = await rows(`SELECT
    (SELECT COUNT(*) FROM users) users,
    (SELECT COUNT(*) FROM h5_stores) stores,
    (SELECT COUNT(*) FROM publication_reviews WHERE state='pending') pending,
    (SELECT COUNT(*) FROM h5_store_qualifications WHERE status='pending') qualifications,
    (SELECT COUNT(*) FROM h5_partner_applications WHERE status='pending' AND kind='host') hosts,
    (SELECT COUNT(*) FROM h5_partner_applications WHERE status='pending' AND kind<>'host') partners,
    (SELECT COUNT(*) FROM publication_reports WHERE resolved_at IS NULL) reports,
    (SELECT COUNT(*) FROM h5_orders WHERE status='submitted') orders,
    (SELECT COUNT(*) FROM support_messages m JOIN (SELECT MAX(id) AS last_id FROM support_messages GROUP BY user_id) l ON l.last_id=m.id WHERE m.sender='user') support,
    (SELECT COUNT(*) FROM publication_reviews WHERE state='approved') approved,
    (SELECT COUNT(*) FROM h5_order_support s JOIN h5_orders o ON o.id=s.order_id WHERE s.refund_review='pending' AND s.resolved=FALSE AND o.status<>'cancelled') refundReviews,
    (SELECT COUNT(*) FROM h5_wechat_receipts WHERE refund_state='exception') refundExceptions,
    (SELECT COALESCE(SUM(total_cents),0) FROM h5_wechat_receipts WHERE created_at>=DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR),INTERVAL 8 HOUR)) todayGmvCents,
    (SELECT COALESCE(SUM(total_cents),0) FROM h5_wechat_receipts WHERE created_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY) weekGmvCents,
    (SELECT COALESCE(SUM(total_cents),0) FROM h5_wechat_receipts WHERE refund_state='refunded' AND created_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY) weekRefundCents,
    (SELECT COUNT(*) FROM h5_orders WHERE status<>'cancelled' AND created_at>=DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR),INTERVAL 8 HOUR)) todayOrders,
    (SELECT COUNT(*) FROM h5_orders WHERE status<>'cancelled' AND created_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY) weekOrders,
    (SELECT COUNT(*) FROM users WHERE created_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY) weekNewUsers`)

  const level = res.locals.level
  const queue = ['admin', 'operations', 'reviewer'].includes(level)
    ? await rows(`SELECT action,title,submitted_at AS submittedAt FROM publication_reviews WHERE state='pending' ORDER BY submitted_at,id LIMIT 7`)
    : []

  const [trend, gmvTrend, userTrend] = await Promise.all([
    rows(`SELECT DATE_FORMAT(submitted_at+INTERVAL 8 HOUR,'%Y-%m-%d') dayKey,COUNT(*) total FROM publication_reviews
      WHERE submitted_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY GROUP BY dayKey ORDER BY dayKey`),
    rows(`SELECT DATE_FORMAT(created_at+INTERVAL 8 HOUR,'%Y-%m-%d') dayKey,COALESCE(SUM(total_cents),0) gmvCents,COUNT(*) orders
      FROM h5_wechat_receipts WHERE created_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY GROUP BY dayKey ORDER BY dayKey`),
    rows(`SELECT DATE_FORMAT(created_at+INTERVAL 8 HOUR,'%Y-%m-%d') dayKey,COUNT(*) users
      FROM users WHERE created_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY GROUP BY dayKey ORDER BY dayKey`),
  ])

  const numericSummary = Object.fromEntries(Object.entries(summary || {}).map(([k, v]) => [k, Number(v || 0)]))
  res.json({
    summary: numericSummary,
    queue: queue.map((row) => ({ ...row, label: labels[row.action] ?? row.action })),
    trend,
    gmvTrend: gmvTrend.map((r) => ({ dayKey: r.dayKey, gmvCents: Number(r.gmvCents || 0), orders: Number(r.orders || 0) })),
    userTrend: userTrend.map((r) => ({ dayKey: r.dayKey, users: Number(r.users || 0) })),
  })
})

adminSystem.get('/staff', async (_req, res) => {
  const items = await rows(`SELECT u.username,u.display_name AS name,${publicUserIdSql('u.public_number')} publicId,
    IF(u.is_admin,'admin',a.role) AS role FROM users u LEFT JOIN admin_access a ON a.user_id=u.id
    WHERE u.is_admin OR a.user_id IS NOT NULL ORDER BY u.is_admin DESC,u.username`)
  res.json({ items })
})

adminSystem.put('/staff', async (req, res) => {
  const input = z.object({ username: z.string().trim().min(3).max(32), role: role.nullable() }).strict().parse(req.body)
  await transaction(async (conn) => {
    const [[u]] = await conn.execute<RowDataPacket[]>(
      'SELECT id,is_admin,disabled_at FROM users WHERE username=? AND wechat_appid IS NULL FOR UPDATE',
      [input.username],
    )
    if (!u || u.is_admin || u.id === req.user.id || (input.role && u.disabled_at)) throw new HttpError(400, '请选择已启用的普通网页账号')
    if (input.role)
      await conn.execute('INSERT INTO admin_access(user_id,role) VALUES(?,?) ON DUPLICATE KEY UPDATE role=VALUES(role)', [u.id, input.role])
    else await conn.execute('DELETE FROM admin_access WHERE user_id=?', [u.id])
    await conn.execute('DELETE FROM sessions WHERE user_id=?', [u.id])
    await conn.execute("INSERT INTO admin_audit(user_id,method,resource,result) VALUES(?,'ROLE',?,200)", [
      req.user.id,
      input.username + ' → ' + (input.role ?? '撤销'),
    ])
  })
  res.json({ ok: true })
})

adminSystem.post('/staff/create', async (req, res) => {
  const input = z
    .object({
      username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,32}$/, '账号需为 3–32 位字母、数字或下划线'),
      displayName: z.string().trim().min(1, '请填写姓名/昵称').max(40),
      password: z.string().min(8, '初始密码至少 8 位').max(128),
      role,
    })
    .strict()
    .parse(req.body)
  const hash = await hashPassword(input.password)
  const id = randomUUID()
  try {
    await transaction(async (conn) => {
      await conn.execute('INSERT INTO users(id,username,display_name,password_hash) VALUES(?,?,?,?)', [
        id,
        input.username,
        input.displayName,
        hash,
      ])
      await conn.execute('INSERT INTO admin_access(user_id,role) VALUES(?,?)', [id, input.role])
      await conn.execute("INSERT INTO admin_audit(user_id,method,resource,result) VALUES(?,'STAFF_CREATE',?,201)", [
        req.user.id,
        input.username + ' (' + input.role + ')',
      ])
    })
  } catch (e) {
    if ((e as { code?: string })?.code === 'ER_DUP_ENTRY') throw new HttpError(409, '该账号已存在，请更换账号名或直接为其分配岗位')
    throw e
  }
  res.status(201).json({ ok: true })
})

adminSystem.post('/staff/:username/reset-password', async (req, res) => {
  const username = z.string().trim().min(3).max(32).parse(req.params.username)
  const { password } = z.object({ password: z.string().min(8, '新密码至少 8 位').max(128) }).strict().parse(req.body)
  const hash = await hashPassword(password)
  await transaction(async (conn) => {
    const [[u]] = await conn.execute<RowDataPacket[]>(
      'SELECT id,is_admin FROM users WHERE username=? AND wechat_appid IS NULL FOR UPDATE',
      [username],
    )
    if (!u) throw new HttpError(404, '账号不存在')
    if (u.is_admin) throw new HttpError(403, '不能在此重置超级管理员密码，请由本人登录后在顶栏修改')
    await conn.execute('UPDATE users SET password_hash=? WHERE id=?', [hash, u.id])
    await conn.execute('DELETE FROM sessions WHERE user_id=?', [u.id])
    await conn.execute("INSERT INTO admin_audit(user_id,method,resource,result) VALUES(?,'RESET_PWD',?,200)", [req.user.id, username])
  })
  res.json({ ok: true })
})

adminSystem.get('/audit', async (req, res) => {
  const { page, q, method, status, from, to } = z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      q: z.string().trim().max(120).default(''),
      method: z.string().trim().max(24).default(''),
      status: z.enum(['', 'ok', 'fail']).default(''),
      from: z.string().date().optional(),
      to: z.string().date().optional(),
    })
    .parse(req.query)
  const where: string[] = ['TRUE']
  const args: (string | number)[] = []
  if (q) {
    where.push("LOCATE(?,CONCAT_WS(' ',u.display_name,u.username,a.resource,a.method))>0")
    args.push(q)
  }
  if (method) {
    where.push('a.method=?')
    args.push(method)
  }
  if (status === 'ok') where.push('a.result<400')
  if (status === 'fail') where.push('a.result>=400')
  if (from) {
    where.push('a.created_at>=DATE_SUB(?,INTERVAL 8 HOUR)')
    args.push(from)
  }
  if (to) {
    where.push('a.created_at<DATE_ADD(?,INTERVAL 16 HOUR)')
    args.push(to)
  }
  const items = await rows(
    `SELECT a.id,u.display_name AS actor,a.method,a.resource,a.result,a.created_at AS createdAt FROM admin_audit a
     LEFT JOIN users u ON u.id=a.user_id WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT 31 OFFSET ?`,
    [...args, (page - 1) * 30],
  )
  res.json({ items: items.slice(0, 30), hasMore: items.length > 30 })
})
