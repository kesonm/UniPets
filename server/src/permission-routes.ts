import { createHash } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { institutionTypes, qualificationIds, type QualificationType } from '../../shared/institutions.mjs'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { wgs84ToMapPoint } from './map-coordinates.js'
import { businessActions } from './publication-policy.js'
import { storePublicId } from './store-identity.js'
import { allowedActions, logStoreEvent, refreshStoreGrants } from './store-permissions.js'

export const permissionRouter = Router()
export const adminPermissionRouter = Router()

permissionRouter.get('/permissions', async (req, res) => {
  const [store] = await rows(
    `SELECT id AS storeId, name AS storeName, ${storePublicId('public_number')} AS storeNumber,
    enabled,phone,address,city_code AS cityCode,latitude,longitude FROM h5_stores WHERE owner_user_id=?`,
    [req.user.id],
  )
  if (!store)
    return res.json({
      storeId: null,
      storeName: '',
      storeNumber: '',
      enabled: false,
      permissions: [],
      phone: '',
      address: '',
      cityCode: '',
      location: null,
    })
  const { latitude, longitude, ...details } = store
  res.json({
    ...details,
    enabled: Boolean(store.enabled),
    cityCode: store.cityCode ?? '',
    location:
      latitude == null || longitude == null
        ? null
        : wgs84ToMapPoint({ latitude: Number(latitude), longitude: Number(longitude) }),
    permissions: await allowedActions(store.storeId),
  })
})

const types = qualificationIds.map((id) => ({ id, label: institutionTypes[id] }))
const rule = z
  .object({
    type: z.string().min(1).max(32),
    action: z.string().min(1).max(40),
    priority: z.number().int().min(1).max(99),
    enabled: z.boolean(),
  })
  .strict()
async function snapshot(conn?: PoolConnection) {
  const [data] = await (conn ?? db).execute<RowDataPacket[]>(
    'SELECT qualification_type AS type,action,priority,enabled FROM h5_qualification_permissions ORDER BY action,qualification_type' +
      (conn ? ' FOR UPDATE' : ''),
  )
  const rules = data.map((row) => rule.parse({ ...row, enabled: Boolean(row.enabled) }))
  const version = createHash('sha256').update(JSON.stringify(rules)).digest('hex')
  return { version, types, actions: businessActions, rules }
}

adminPermissionRouter.get('/store-permissions', async (_req, res) => res.json(await snapshot()))
adminPermissionRouter.put('/store-permissions', async (req, res) => {
  const input = z
    .object({ version: z.string().length(64), rules: z.array(rule).min(1).max(500) })
    .strict()
    .parse(req.body)
  res.json(
    await transaction(async (conn) => {
      // Use the same store -> qualification -> rule lock order as the publishing and review routes.
      const [stores] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM h5_stores WHERE owner_user_id IS NOT NULL ORDER BY id FOR UPDATE',
      )
      const current = await snapshot(conn)
      if (current.version !== input.version) throw new HttpError(409, '权限配置已更新，请重新加载')
      const seen = new Set<string>()
      for (const next of input.rules) {
        const prior = current.rules.find((r) => r.type === next.type && r.action === next.action)
        const key = next.type + '/' + next.action
        if (!prior || seen.has(key)) throw new HttpError(400, '权限组合无效或重复')
        seen.add(key)
        if (next.priority === prior.priority && prior.enabled === next.enabled) continue
        await conn.execute(
          'UPDATE h5_qualification_permissions SET priority=?,enabled=? WHERE qualification_type=? AND action=?',
          [next.priority, next.enabled, next.type, next.action],
        )
        const describe = (r: typeof next) => (r.enabled ? '启用' : '关闭') + '，优先级 ' + r.priority
        await logStoreEvent(conn, {
          storeId: null,
          operatorId: req.user.id,
          action: '调整发布权限',
          type: next.type,
          reason:
            businessActions.find((x) => x.id === next.action)!.label + ' · ' + describe(prior) + ' → ' + describe(next),
        })
      }
      for (const store of stores) await refreshStoreGrants(conn, store.id)
      return snapshot(conn)
    }),
  )
})
adminPermissionRouter.get('/qualification-history', async (req, res) => {
  const { page, pageSize } = z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
    })
    .parse(req.query)
  const [items, [count]] = await Promise.all([
    rows(
      `SELECT CAST(h.id AS CHAR) AS id,COALESCE(s.name,'全部门店') AS storeName,
    COALESCE(${storePublicId('s.public_number')},'') AS storeNumber, COALESCE(u.display_name,u.username,'系统') AS operator,
    h.action,h.qualification_type AS type,h.reason,h.created_at AS createdAt
    FROM h5_store_permission_history h LEFT JOIN h5_stores s ON s.id=h.store_id
    LEFT JOIN users u ON u.id=h.operator_id ORDER BY h.id DESC LIMIT ? OFFSET ?`,
      [pageSize, (page - 1) * pageSize],
    ),
    rows('SELECT COUNT(*) AS total FROM h5_store_permission_history'),
  ])
  res.json({
    items: items.map((item) => ({ ...item, type: institutionTypes[item.type as QualificationType] ?? '' })),
    total: Number(count.total),
  })
})
