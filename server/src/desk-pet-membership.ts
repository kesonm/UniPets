import { randomUUID } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'

// Dates in storage are UTC. Add calendar months at the local time in China,
// including the last-day-of-month rule, for both the trial and renewals.
const addMonths = (date: string, count: string) =>
  `DATE_SUB(DATE_ADD(DATE_ADD(${date}, INTERVAL 8 HOUR), INTERVAL ${count} MONTH), INTERVAL 8 HOUR)`

export async function getDeskPetMembership(userId: string, conn?: PoolConnection) {
  const [[record]] = await (conn ?? db).execute<RowDataPacket[]>(
    `SELECT UTC_TIMESTAMP(3) AS serverTime, u.disabled_at, ${addMonths('COALESCE(t.starts_at,u.created_at)', '3')} AS trialEndsAt,
      (SELECT MAX(expires_at) FROM desk_pet_grants WHERE user_id=u.id AND revoked_at IS NULL) AS paidUntil
     FROM users u LEFT JOIN desk_pet_trial_starts t ON t.user_id=u.id WHERE u.id=?`, [userId])
  if (!record) throw new HttpError(404, '用户不存在')
  const { serverTime, trialEndsAt, paidUntil } = record as {serverTime:Date;trialEndsAt:Date;paidUntil:Date|null}
  const expiresAt = paidUntil && paidUntil > trialEndsAt ? paidUntil : trialEndsAt
  const status: 'trial' | 'paid' | 'expired' = serverTime >= expiresAt ? 'expired' : serverTime < trialEndsAt ? 'trial' : 'paid'
  const active = !record.disabled_at && status !== 'expired'
  return {
    active, status, serverTime: serverTime.toISOString(), expiresAt: expiresAt.toISOString(),
    trialEndsAt: trialEndsAt.toISOString(), paidUntil: paidUntil?.toISOString() ?? null,
  }
}

export async function requireDeskPetMembership(userId: string, conn?: PoolConnection) {
  const membership = await getDeskPetMembership(userId, conn)
  if (!membership.active) throw new HttpError(403, membership.status === 'expired'
    ? '桌宠权益已到期，开通会员后可继续使用自定义桌宠' : '账号已停用')
  return membership
}

export function deskPetGrants(userId: string) {
  return rows(
    `SELECT id,months,payment_ref AS paymentRef,amount_cents AS amountCents,starts_at AS startsAt,
      expires_at AS expiresAt,created_at AS createdAt,revoked_at AS revokedAt,reason
     FROM desk_pet_grants WHERE user_id=? ORDER BY (revoked_at IS NULL) DESC,expires_at DESC,created_at DESC LIMIT 20`, [userId])
}

const receipt = z.object({
  months: z.union([z.literal(1), z.literal(12)]),
  paymentRef: z.string().trim().regex(/^[a-zA-Z0-9_.:-]{6,80}$/, '请填写有效的付款流水号'),
  amountCents: z.number().int().positive().max(100000000),
  confirmed: z.literal(true),
}).strict()

async function lockUser(conn: PoolConnection, userId: string) {
  const [[user]] = await conn.execute<RowDataPacket[]>('SELECT disabled_at FROM users WHERE id=? FOR UPDATE', [userId])
  if (!user) throw new HttpError(404, '用户不存在')
  return user
}

export async function grantDeskPetMembership(userId: string, operator: string, body: unknown) {
  const { months, paymentRef, amountCents } = receipt.parse(body)
  return transaction(async conn => {
    const user = await lockUser(conn, userId)
    if (user.disabled_at) throw new HttpError(409, '停用账号不能开通会员')
    const [[previous]] = await conn.execute<RowDataPacket[]>(
      'SELECT user_id,months,amount_cents,revoked_at FROM desk_pet_grants WHERE payment_ref=?', [paymentRef])
    const current = await getDeskPetMembership(userId, conn)
    if (previous) {
      if (previous.user_id !== userId || previous.months !== months || previous.amount_cents !== amountCents || previous.revoked_at) {
        throw new HttpError(409, '该付款流水号已使用，请核实收款记录')
      }
      return { membership: current, duplicate: true }
    }
    const start = new Date(current.active ? current.expiresAt : current.serverTime)
    try {
      await conn.execute(
        `INSERT INTO desk_pet_grants(id,user_id,months,payment_ref,amount_cents,starts_at,expires_at,created_by)
         VALUES(?,?,?,?,?,?,${addMonths('CAST(? AS DATETIME(3))', '?')},?)`,
        [randomUUID(), userId, months, paymentRef, amountCents, start, start, months, operator])
    } catch (error) {
      if ((error as {code?:string}).code === 'ER_DUP_ENTRY') throw new HttpError(409, '该付款流水号已使用，请核实收款记录')
      throw error
    }
    return { membership: await getDeskPetMembership(userId, conn), duplicate: false }
  })
}

export async function revokeDeskPetGrant(userId: string, grantId: string, operator: string, body: unknown) {
  const {reason} = z.object({ reason: z.string().trim().min(2).max(100) }).strict().parse(body)
  return transaction(async conn => {
    await lockUser(conn, userId)
    // Only unwind the last period. This keeps all preceding renewals contiguous.
    const [[last]] = await conn.execute<RowDataPacket[]>(
      `SELECT id FROM desk_pet_grants WHERE user_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP(3)
       ORDER BY expires_at DESC LIMIT 1 FOR UPDATE`, [userId])
    if (last?.id !== grantId) throw new HttpError(409, '仅可撤销最近一笔有效的会员记录，请刷新后重试')
    await conn.execute('UPDATE desk_pet_grants SET revoked_at=UTC_TIMESTAMP(3),revoked_by=?,reason=? WHERE id=? AND user_id=?',
      [operator, reason, grantId, userId])
    return { membership: await getDeskPetMembership(userId, conn) }
  })
}
