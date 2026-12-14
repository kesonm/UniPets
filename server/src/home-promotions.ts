import { Router } from 'express'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { catalogProductHasCover, catalogProvider, catalogStore, catalogVisible, servicePostScope, servicePostVisible } from './catalog.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'

export const publicPromotions = Router()
export const managePromotions = Router()

const placement = z.enum(['deal', 'hot'])
const offerKind = z.enum(['product', 'service'])
const itemId = z.string().uuid()
const paging = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})
const optionalReference = z.number().int().min(1).max(10000000).nullable().optional()
const kind = "IF(i.kind='product','product','service')"
const eligible = "(i.kind='product' OR (" + servicePostScope + ' AND i.store_id IS NOT NULL))'
const visible = "((i.kind='product' AND " + catalogVisible + ') OR (' + servicePostVisible + '))'
const fields = `i.id, i.title, ${kind} AS kind, ${catalogProvider} AS provider, i.price_cents AS priceCents`
const selectedFrom = `h5_home_promotions promo JOIN h5_catalog_items i ON i.id=promo.item_id ${catalogStore}`
const adminFields = `${fields}, promo.reference_cents AS referenceCents, promo.placement, IF(${visible},1,0) AS visible`

publicPromotions.get('/', async (req, res) => {
  const query = paging.extend({ placement, kind: offerKind.optional() }).parse(req.query)
  const items = await rows(`SELECT ${fields},
      IF(promo.reference_cents>i.price_cents,promo.reference_cents,NULL) AS referenceCents,
      IF(i.kind='product',${catalogProductHasCover},
        EXISTS(SELECT 1 FROM h5_service_post_images photo WHERE photo.item_id=i.id)) AS hasCover
    FROM ${selectedFrom}
    WHERE promo.placement=? AND ${visible} AND (? IS NULL OR ${kind}=?)
    ORDER BY promo.slot_id DESC LIMIT ? OFFSET ?`,
    [query.placement, query.kind ?? null, query.kind ?? null, query.limit + 1, (query.page-1)*query.limit])
  res.json({items: items.slice(0, query.limit), hasMore: items.length > query.limit})
})

managePromotions.get('/', async (req, res) => {
  const { placement: section, page, limit } = paging.extend({ placement }).parse(req.query)
  const items = await rows(`SELECT ${adminFields} FROM ${selectedFrom}
    WHERE promo.placement=? ORDER BY promo.slot_id DESC LIMIT ? OFFSET ?`, [section, limit+1, (page-1)*limit])
  res.json({items: items.slice(0,limit), hasMore: items.length > limit})
})

managePromotions.get('/candidates', async (req, res) => {
  const { kind: category, q, page, limit } = paging.extend({
    kind: offerKind, q: z.string().trim().max(120).default(''),
  }).parse(req.query)
  const items = await rows(`SELECT ${adminFields} FROM h5_catalog_items i ${catalogStore}
    LEFT JOIN h5_home_promotions promo ON promo.item_id=i.id
    WHERE ${visible} AND ${kind}=? AND LOCATE(?,CONCAT_WS(' ',i.title,${catalogProvider}))>0
    ORDER BY i.title,i.id LIMIT ? OFFSET ?`, [category,q,limit+1,(page-1)*limit])
  res.json({items:items.slice(0,limit),hasMore:items.length > limit})
})

// Lock catalog rows in the same order before editing their recommendation slots.
async function lockItems(conn: PoolConnection, ids: string[]) {
  await conn.query('SELECT id FROM h5_catalog_items WHERE id IN (?) ORDER BY id FOR UPDATE', [ids.sort()])
}

const selectableFrom = `h5_catalog_items i ${catalogStore} LEFT JOIN h5_home_promotions promo ON promo.item_id=i.id`
type PromotionTarget = RowDataPacket & { placement: 'deal'|'hot'|null; priceCents: number|null }

function referencePrice(section: 'deal'|'hot', original: number|null|undefined, price: number|null) {
  if (section === 'hot' || original == null) return null
  if (price === null || original <= price) throw new HttpError(400, '原价应高于当前售价')
  return original
}

// Keep the original date columns populated for older deployments. Current readers use the saved slot.
const insertSlot = `INSERT INTO h5_home_promotions(item_id,placement,starts_on,ends_on,reference_cents)
  VALUES (?,?,CURRENT_DATE,'9999-12-31',?)`

managePromotions.post('/', async (req, res) => {
  const data = z.object({placement, itemId, replaceId: itemId.optional(), referenceCents: optionalReference}).strict().parse(req.body)
  await transaction(async conn => {
    await lockItems(conn, data.replaceId ? [data.itemId, data.replaceId] : [data.itemId])
    const [[item]] = await conn.execute<PromotionTarget[]>(`SELECT promo.placement,i.price_cents AS priceCents
      FROM ${selectableFrom} WHERE i.id=? AND ${visible}`, [data.itemId])
    if (!item) throw new HttpError(404, '请选择已上架的商品或门店服务')
    if (item.placement) throw new HttpError(409, '该项目已加入首页推荐，请刷新列表')
    const price = referencePrice(data.placement, data.referenceCents, item.priceCents)
    if (data.replaceId) {
      const [result] = await conn.execute<ResultSetHeader>(`UPDATE h5_home_promotions
        SET item_id=?, reference_cents=? WHERE item_id=? AND placement=?`,
        [data.itemId, price, data.replaceId, data.placement])
      if (!result.affectedRows) throw new HttpError(409, '原推荐已变更，请刷新列表')
    } else {
      await conn.execute(insertSlot, [data.itemId, data.placement, price])
    }
  })
  res.status(data.replaceId ? 200 : 201).json({ok:true})
})

managePromotions.get('/:id', async (req, res) => {
  const [promotion] = await rows(`SELECT placement,DATE_FORMAT(starts_on,'%Y-%m-%d') AS startsOn,
    DATE_FORMAT(ends_on,'%Y-%m-%d') AS endsOn,reference_cents AS referenceCents
    FROM h5_home_promotions WHERE item_id=?`, [itemId.parse(req.params.id)])
  res.json({promotion: promotion ?? null})
})

managePromotions.put('/:id', async (req, res) => {
  const id = itemId.parse(req.params.id)
  const data = z.object({
    placement, referenceCents: optionalReference, expectedPlacement: placement.nullable().optional(),
    startsOn: z.string().date().optional(), endsOn: z.string().date().optional(),
  }).strict().parse(req.body)
  await transaction(async conn => {
    await lockItems(conn, [id])
    const [[item]] = await conn.execute<PromotionTarget[]>(`SELECT promo.placement,i.price_cents AS priceCents
      FROM ${selectableFrom} WHERE i.id=? AND ${eligible}`, [id])
    if (!item) throw new HttpError(404, '请选择商品或门店服务')
    if (data.expectedPlacement !== undefined && item.placement !== data.expectedPlacement) {
      throw new HttpError(409, '推荐设置已变更，请重新读取')
    }
    const price = referencePrice(data.placement, data.referenceCents, item.priceCents)
    if (item.placement) {
      await conn.execute('UPDATE h5_home_promotions SET placement=?,reference_cents=? WHERE item_id=?',
        [data.placement,price,id])
    } else {
      await conn.execute(insertSlot, [id,data.placement,price])
    }
  })
  res.json({ok:true})
})

managePromotions.delete('/:id', async (req, res) => {
  const id = itemId.parse(req.params.id)
  const section = placement.optional().parse(req.query.placement)
  await transaction(async conn => {
    await lockItems(conn, [id])
    const [result] = await conn.execute<ResultSetHeader>(
      'DELETE FROM h5_home_promotions WHERE item_id=? AND (? IS NULL OR placement=?)',
      [id,section ?? null,section ?? null],
    )
    if (section && !result.affectedRows) throw new HttpError(409, '推荐设置已变更，请刷新列表')
  })
  res.json({ok:true})
})
