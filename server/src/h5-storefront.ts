import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { catalogProductHasCover, catalogStore, catalogVisible } from './catalog.js'
import { rows, transaction } from './db.js'
import { requireAuth } from './auth.js'
import { storePublicId } from './store-identity.js'
import { applicationFrom, approvedApplication, storeGrant } from './institution-access.js'
import { HttpError } from './errors.js'
import {
  contentKinds,
  primaryProductCategories,
  productCategorySql,
  publications,
  publicationFacets,
  type ContentKind,
} from './storefront-publications.js'
import {
  qualifiedStoreSections,
  storeSections,
  storeSectionsOrder,
  type StoreSection,
} from '../../shared/storefront.mjs'
import type { QualificationType } from '../../shared/institutions.mjs'
import { districtById } from './districts.js'
import { wgs84ToMapPoint } from './map-coordinates.js'

export const h5StorefrontRouter = Router()
const uuid = z.string().uuid()
const pageSize = 18

export async function requirePublishingStore(connection: PoolConnection, storeId: string, owner: string) {
  const [[store]] = await connection.execute<RowDataPacket[]>(
    'SELECT id FROM h5_stores WHERE id=? AND owner_user_id=? AND enabled=TRUE FOR SHARE',
    [storeId, owner],
  )
  if (!store) throw new HttpError(404, '门店不存在或暂不可发布')
}

// Older multi-SKU drafts predate qualifications. Attach the current grant before they can go on sale.
h5StorefrontRouter.post('/catalog/store-products/:id/publish', requireAuth, async (req, _res, next) => {
  const id = uuid.parse(req.params.id)
  await transaction(async (conn) => {
    const [[item]] = await conn.execute<RowDataPacket[]>(
      `SELECT i.store_id AS storeId,i.published FROM h5_catalog_items i
       JOIN h5_stores s ON s.id=i.store_id WHERE i.id=? AND i.kind='product' AND s.owner_user_id=? FOR UPDATE OF i`,
      [id, req.user.id],
    )
    if (!item) throw new HttpError(404, '商品不存在')
    const grant = await storeGrant(conn, item.storeId, req.user.id, 'petStore')
    if (!item.published)
      await conn.execute('UPDATE h5_catalog_items SET institution_application_id=? WHERE id=?', [grant, id])
  })
  next()
})

h5StorefrontRouter.get('/catalog/cart-stores', async (req, res) => {
  const { ids } = z
    .object({
      ids: z
        .string()
        .max(1479)
        .transform((value) => value.split(','))
        .pipe(z.array(uuid).min(1).max(40)),
    })
    .parse(req.query)
  const items = await rows(
    `SELECT i.id AS itemId,store.id AS storeId,store.name AS storeName,${catalogProductHasCover} AS hasCover
    FROM h5_catalog_items i ${catalogStore} WHERE ${catalogVisible} AND i.kind='product'
      AND i.id IN (${ids.map(() => '?').join(',')})`,
    ids,
  )
  res.json({ items })
})

const isSection = (value: string): value is StoreSection => Object.hasOwn(storeSections, value)
const sectionInput = z.string().refine(isSection, '门店栏目无效')
const publicPath = '/catalog/storefront/:id'

async function readPublicStore(requested: string) {
  const [record] = await rows<{
    id: string
    name: string
    publicId: string
    address: string
    phone: string
    cityCode: string | null
    districtCode: string | null
    logoVersion: string | null
    latitude: number | null
    longitude: number | null
  }>(
    `SELECT id,${storePublicId('public_number')} AS publicId,name,address,phone,city_code AS cityCode,
    district_code AS districtCode,logo_version AS logoVersion,CAST(latitude AS DOUBLE) AS latitude,CAST(longitude AS DOUBLE) AS longitude
    FROM h5_stores WHERE id=COALESCE((SELECT store_id FROM h5_store_aliases WHERE kind='store' AND old_id=?),?) AND enabled=TRUE`,
    [requested, requested],
  )
  if (!record) throw new HttpError(404, '门店不存在或已停用')
  const grants = await rows<{ type: QualificationType }>(
    `SELECT DISTINCT a.type ${applicationFrom} WHERE a.store_id=? AND ${approvedApplication}`,
    [record.id],
  )
  const { latitude, longitude, districtCode, ...store } = record
  return {
    ...store,
    qualifications: grants.map((g) => g.type),
    districtName: districtById(districtCode)?.name || '',
    location: latitude === null || longitude === null ? null : wgs84ToMapPoint({ latitude, longitude }),
  }
}

async function productCategories(storeId: string) {
  const categories = await rows<{ category: string; storeCategory: string | null }>(
    `SELECT DISTINCT (${productCategorySql}) AS category,
    NULLIF(TRIM(i.store_category),'') AS storeCategory FROM h5_catalog_items i ${catalogStore}
    WHERE store.id=? AND ${catalogVisible} AND i.kind='product' ORDER BY storeCategory`,
    [storeId],
  )
  const tree: Record<string, { subcategories: string[]; hasUncategorized: boolean }> = {}
  for (const item of categories) {
    const group =
      tree[item.category] ?? (tree[item.category] = { subcategories: [], hasUncategorized: false })
    if (item.storeCategory) group.subcategories.push(item.storeCategory)
    else group.hasUncategorized = true
  }
  return tree
}

h5StorefrontRouter.get(publicPath, async (req, res) => {
  const query = z
    .object({
      kind: z.enum([...contentKinds, 'business', 'content']).optional(),
      section: sectionInput.optional(),
      subtype: z.string().min(1).max(48).optional(),
      q: z.string().trim().max(80).optional(),
      category: z.enum(primaryProductCategories).optional(),
      subcategory: z.string().trim().max(32).optional(),
      page: z.coerce.number().int().min(1).max(10000).default(1),
    })
    .parse(req.query)
  const store = await readPublicStore(uuid.parse(req.params.id))
  const [items, tree] = await Promise.all([
    publications(store.id, query, pageSize + 1, (query.page - 1) * pageSize),
    query.kind === 'product' || query.section === 'goods' || (!query.kind && !query.section && !query.q)
      ? productCategories(store.id)
      : undefined,
  ])
  res.json({
    store,
    items: items.slice(0, pageSize),
    hasMore: items.length > pageSize && query.page < 10000,
    ...(tree && { productCategoryTree: tree }),
  })
})

interface HomeDisplay {
  quickSections: StoreSection[]
  featuredKind: ContentKind | null
  featuredId: string | null
}
const displaySelect =
  'SELECT quick_sections AS quickSections,featured_kind AS featuredKind,featured_id AS featuredId FROM h5_storefront_display WHERE store_id=?'
h5StorefrontRouter.get(publicPath + '/overview', async (req, res) => {
  const store = await readPublicStore(uuid.parse(req.params.id))
  const [facets, [display], recent] = await Promise.all([
    publicationFacets(store.id),
    rows<HomeDisplay>(displaySelect, [store.id]),
    publications(store.id, { kind: 'post' }, 2),
  ])
  const visible = new Set(facets.filter((f) => f.section !== 'content').map((f) => f.section))
  const configured = display?.quickSections || []
  const quickSections = [...new Set([...configured, ...storeSectionsOrder])]
    .filter((k) => visible.has(k))
    .slice(0, 3)
  let featured: (typeof recent)[number] | undefined
  if (display?.featuredKind && display.featuredId)
    [featured] = await publications(store.id, { kind: display.featuredKind, id: display.featuredId }, 1)
  const pinned = !!featured
  if (!featured && quickSections.length)
    [featured] = await publications(store.id, { section: quickSections[0] }, 1)
  res.json({
    store,
    facets,
    quickSections,
    configuredSections: configured,
    featured: featured || null,
    pinned,
    recent: recent.find((item) => featured?.kind !== item.kind || featured.id !== item.id) || null,
  })
})

h5StorefrontRouter.put(publicPath + '/display', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const update = z
    .object({
      quickSections: z
        .array(sectionInput)
        .max(3)
        .refine((v) => new Set(v).size === v.length, '栏目不能重复')
        .optional(),
      featured: z
        .object({ kind: z.enum(contentKinds), id: uuid })
        .strict()
        .nullable()
        .optional(),
    })
    .strict()
    .refine((v) => v.quickSections !== undefined || v.featured !== undefined, '请选择要保存的内容')
    .parse(req.body)
  await transaction(async (conn) => {
    const [[store]] = await conn.execute<RowDataPacket[]>(
      'SELECT id FROM h5_stores WHERE id=? AND owner_user_id=? AND enabled=TRUE FOR UPDATE',
      [id, req.user.id],
    )
    if (!store) throw new HttpError(404, '门店不存在或暂不可管理')
    if (update.quickSections?.length) {
      const [grants] = await conn.execute<RowDataPacket[]>(
        `SELECT a.type ${applicationFrom} WHERE a.store_id=? AND ${approvedApplication}`,
        [id],
      )
      const permitted = qualifiedStoreSections(grants.map((g) => g.type))
      if (update.quickSections.some((s) => !permitted.includes(s)))
        throw new HttpError(403, '请选择已开通的业务栏目')
    }
    if (
      update.featured &&
      !(await publications(id, { kind: update.featured.kind, id: update.featured.id }, 1, 0, conn)).length
    )
      throw new HttpError(400, '仅可推荐本店当前公开的内容')
    const [[old]] = await conn.execute<RowDataPacket[]>(displaySelect, [id])
    const quick = update.quickSections ?? old?.quickSections ?? []
    const featured =
      update.featured === undefined ? { kind: old?.featuredKind, id: old?.featuredId } : update.featured
    await conn.execute(
      `INSERT INTO h5_storefront_display (store_id,quick_sections,featured_kind,featured_id) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE quick_sections=?,featured_kind=?,featured_id=?`,
      [
        id,
        JSON.stringify(quick),
        featured?.kind ?? null,
        featured?.id ?? null,
        JSON.stringify(quick),
        featured?.kind ?? null,
        featured?.id ?? null,
      ],
    )
  })
  res.json({ ok: true })
})
