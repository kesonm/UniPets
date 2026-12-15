import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { catalogAction, publicationGrants } from './institution-access.js'
import { basicActions } from './publication-policy.js'

type Target = { storeId?: string; qualificationId?: string }
export async function lockPublicationStore(conn: PoolConnection, ownerId: string, options: Target = {}) {
  const [[store]] = await conn.execute<RowDataPacket[]>('SELECT id FROM h5_stores WHERE owner_user_id=? FOR UPDATE', [
    ownerId,
  ])
  if (!store || (options.storeId && options.storeId !== store.id)) throw new HttpError(403, '请使用自己的门店发布')
  if (options.qualificationId) {
    // Legacy clients used the grant as their address. It may identify a store but cannot authorize a post.
    const [[same]] = await conn.execute<RowDataPacket[]>(
      'SELECT id FROM h5_store_qualifications WHERE id=? AND store_id=? FOR SHARE',
      [options.qualificationId, store.id],
    )
    if (!same) throw new HttpError(403, '资质不属于当前门店')
  }
  return String(store.id)
}

export async function resolvePublication(conn: PoolConnection, ownerId: string, action: string, options: Target = {}) {
  const storeId = await lockPublicationStore(conn, ownerId, options)
  const [grant] = await publicationGrants(conn, storeId, ownerId, action, true)
  if (!grant) throw new HttpError(403, '门店暂未开通此项业务，请检查营业状态和资质')
  return { storeId, qualificationId: grant.qualificationId, type: grant.type }
}

export async function allowedActions(storeId: string, conn: Pick<PoolConnection, 'execute'> = db) {
  const [[store]] = await conn.execute<RowDataPacket[]>('SELECT enabled FROM h5_stores WHERE id=?', [storeId])
  if (!store?.enabled) return []
  return [...new Set([...basicActions, ...(await publicationGrants(conn, storeId)).map((g) => g.action)])]
}

export async function logStoreEvent(
  conn: PoolConnection,
  event: { storeId: string | null; operatorId: string | null; action: string; type?: string; reason?: string },
) {
  await conn.execute(
    'INSERT INTO h5_store_permission_history(store_id,operator_id,action,qualification_type,reason) VALUES(?,?,?,?,?)',
    [event.storeId, event.operatorId, event.action, event.type ?? null, event.reason ?? ''],
  )
}

// Rebind on review, withdrawal, expiry, location or policy change, never changing business or moderation status.
// With no replacement we retain the last reference. The live read predicate denies that grant immediately.
export async function refreshStoreGrants(conn: PoolConnection, storeId: string) {
  const grants = await publicationGrants(conn, storeId, undefined, undefined, true)
  const winners = new Map<string, string>()
  for (const row of grants) if (!winners.has(row.action)) winners.set(row.action, row.qualificationId)
  if (!winners.size) return
  for (const [table, alias, action, field] of [
    ['h5_catalog_items', 'i', catalogAction, 'institution_application_id'],
    ['h5_offline_activities', 'act', "'offlineActivity'", 'qualification_id'],
    ['h5_education_tasks', 't', "IF(t.track='pet','petTask','ownerTask')", 'qualification_id'],
    ['h5_store_jobs', 'j', "'job'", 'qualification_id'],
  ]) {
    const applicable = [...winners].filter(([key]) =>
      alias === 'i'
        ? !['job', 'offlineActivity', 'petTask', 'ownerTask'].includes(key)
        : action.includes("'" + key + "'"),
    )
    if (!applicable.length) continue
    const replacement = 'CASE ' + action + applicable.map(() => ' WHEN ? THEN ?').join('') + ' ELSE ' + field + ' END'
    const [result] = await conn.execute<import('mysql2/promise').ResultSetHeader>(
      `UPDATE ${table} ${alias} SET original_qualification_id=COALESCE(original_qualification_id,${field}),
      ${field}=${replacement}${alias === 'j' ? '' : ',updated_at=updated_at'}
      WHERE ${alias}.store_id=? AND ${field} IS NOT NULL AND ${field}<>(${replacement})`,
      [...applicable.flat(), storeId, ...applicable.flat()],
    )
    if (result.affectedRows)
      await logStoreEvent(conn, {
        storeId,
        operatorId: null,
        action: '自动匹配资质',
        reason:
          ({ i: '业务帖', j: '招聘', act: '线下活动', t: '学习任务' } as Record<string, string>)[alias] +
          ' ' +
          result.affectedRows +
          ' 条',
      })
  }
}

// Expiration is checked on every read. Re-evaluate alternatives even when no new publication occurs.
export function startQualificationExpiry() {
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      const due = await rows<{ id: string; storeId: string }>(
        "SELECT id,store_id AS storeId FROM h5_store_qualifications WHERE status='approved' AND store_id IS NOT NULL AND expires_at<=UTC_TIMESTAMP(3) LIMIT 100",
      )
      for (const item of due)
        await transaction(async (conn) => {
          await conn.execute('SELECT id FROM h5_stores WHERE id=? FOR UPDATE', [item.storeId])
          const [result] = await conn.execute<import('mysql2/promise').ResultSetHeader>(
            "UPDATE h5_store_qualifications SET status='revoked',reason='资质已到期' WHERE id=? AND status='approved' AND expires_at<=UTC_TIMESTAMP(3)",
            [item.id],
          )
          if (!result.affectedRows) return
          await refreshStoreGrants(conn, item.storeId)
          await logStoreEvent(conn, { storeId: item.storeId, operatorId: null, action: '资质到期', reason: item.id })
        })
    } catch {
      console.error('资质到期检查失败，请核对数据库迁移')
    } finally {
      running = false
    }
  }
  void sweep()
  const timer = setInterval(sweep, 60000)
  timer.unref()
  return () => clearInterval(timer)
}
