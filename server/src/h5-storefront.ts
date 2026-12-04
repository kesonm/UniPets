import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { catalogProductHasCover, catalogStore, catalogVisible, servicePostScope, servicePostVisible } from './catalog.js'
import { rows, transaction } from './db.js'
import { requireAuth } from './auth.js'
import { storePublicId } from './store-identity.js'
import { applicationFrom, approvedApplication, storeGrant } from './institution-access.js'
import { HttpError } from './errors.js'
import { publicStoreJobScope, storeJobsFrom } from './h5-jobs.js'
import { wgs84ToMapPoint } from './map-coordinates.js'

export const h5StorefrontRouter = Router()
const uuid = z.string().uuid()
const pageSize = 18
const kinds = ['product','service','job','post','story','catalog','activity','education'] as const

export async function requirePublishingStore(connection: PoolConnection, storeId: string, owner: string) {
  const [[store]] = await connection.execute<RowDataPacket[]>(
    'SELECT id FROM h5_stores WHERE id=? AND owner_user_id=? AND enabled=TRUE FOR SHARE',
    [storeId,owner],
  )
  if (!store) throw new HttpError(404,'门店不存在或暂不可发布')
}

// Older multi-SKU drafts predate qualifications. Attach the current grant before they can go on sale.
h5StorefrontRouter.post('/catalog/store-products/:id/publish', requireAuth, async (req,_res,next) => {
  const id = uuid.parse(req.params.id)
  await transaction(async conn => {
    const [[item]] = await conn.execute<RowDataPacket[]>(
      `SELECT i.store_id AS storeId,i.published FROM h5_catalog_items i
       JOIN h5_stores s ON s.id=i.store_id WHERE i.id=? AND i.kind='product' AND s.owner_user_id=? FOR UPDATE OF i`,
      [id,req.user.id])
    if (!item) throw new HttpError(404,'商品不存在')
    const grant = await storeGrant(conn,item.storeId,req.user.id,'petStore')
    if (!item.published) await conn.execute('UPDATE h5_catalog_items SET institution_application_id=? WHERE id=?',[grant,id])
  })
  next()
})

h5StorefrontRouter.get('/catalog/cart-stores', async (req,res) => {
  const {ids} = z.object({
    ids:z.string().max(1479).transform(value => value.split(',')).pipe(z.array(uuid).min(1).max(40)),
  }).parse(req.query)
  const items = await rows(`SELECT i.id AS itemId,store.id AS storeId,store.name AS storeName,${catalogProductHasCover} AS hasCover
    FROM h5_catalog_items i ${catalogStore} WHERE ${catalogVisible} AND i.kind='product'
      AND i.id IN (${ids.map(() => '?').join(',')})`, ids)
  res.json({items})
})

const primaryProductCategories = ['food', 'care', 'health', 'toys', 'daily', 'culture'] as const
type PrimaryProductCategory = (typeof primaryProductCategories)[number]

function normalizePrimaryCategory(raw?: string | null, module?: string | null): PrimaryProductCategory {
  if (module === 'immortality') return 'culture'
  if (module === 'medical') return 'health'
  if (raw === 'custom' || raw === 'memorial') return 'culture'
  if (raw === 'package') return 'daily'
  return (primaryProductCategories as readonly string[]).includes(raw ?? '')
    ? (raw as PrimaryProductCategory)
    : 'culture'
}

const normalizedProductCategorySql = `CASE
  WHEN i.module='immortality' THEN 'culture'
  WHEN i.module='medical' THEN 'health'
  WHEN i.category IN ('food','care','health','toys','daily','culture') THEN i.category
  WHEN i.category='package' THEN 'daily'
  ELSE 'culture'
END`

const content = {
  product: `SELECT i.id,'product' AS kind,i.title,LEFT(i.description,130) AS excerpt,i.module,
    ${normalizedProductCategorySql} AS category,i.store_category AS storeCategory,NULL AS employmentType,
    ${catalogProductHasCover} AS hasCover,i.price_cents AS priceCents,i.updated_at AS activityAt
    FROM h5_catalog_items i ${catalogStore} WHERE store.id=? AND ${catalogVisible} AND i.kind='product'`,
  service: `SELECT i.id,'service' AS kind,i.title,LEFT(i.description,130) AS excerpt,i.module,NULL AS category,NULL AS storeCategory,NULL AS employmentType,
    EXISTS(SELECT 1 FROM h5_service_post_images image WHERE image.item_id=i.id) AS hasCover,
    i.price_cents AS priceCents,i.updated_at AS activityAt
    FROM h5_catalog_items i ${catalogStore} WHERE store.id=? AND ${servicePostVisible}`,
  job: `SELECT j.id,'job' AS kind,j.title,j.salary AS excerpt,NULL AS module,NULL AS category,NULL AS storeCategory,j.employment_type AS employmentType,
    EXISTS(SELECT 1 FROM h5_store_job_images image WHERE image.job_id=j.id) AS hasCover,
    NULL AS priceCents,j.published_at AS activityAt FROM ${storeJobsFrom} WHERE s.id=? AND ${publicStoreJobScope}`,
  post: `SELECT p.id,'post' AS kind,p.title,LEFT(p.body,130) AS excerpt,NULL AS module,NULL AS category,NULL AS storeCategory,NULL AS employmentType,
    (p.asset_id IS NOT NULL) AS hasCover,NULL AS priceCents,p.created_at AS activityAt
    FROM h5_posts p JOIN h5_stores s ON s.id=p.store_id AND s.owner_user_id=p.user_id
    WHERE s.id=? AND s.enabled=TRUE AND p.hidden_at IS NULL`,
  story: `SELECT p.id,'story' AS kind,p.title,LEFT(JSON_UNQUOTE(JSON_EXTRACT(p.scenes,'$[0]')),130) AS excerpt,NULL AS module,NULL AS category,NULL AS storeCategory,NULL AS employmentType,
    (EXISTS(SELECT 1 FROM assets a WHERE a.id=p.cover_asset_id AND a.kind='photo' AND a.pet_id=p.pet_id AND a.user_id=p.user_id)
      OR EXISTS(SELECT 1 FROM h5_story_scene_images img WHERE img.story_id=p.id)) AS hasCover,
    NULL AS priceCents,p.published_at AS activityAt
    FROM h5_stories p JOIN h5_stores s ON s.id=p.store_id AND s.owner_user_id=p.user_id
    WHERE s.id=? AND s.enabled=TRUE AND p.published_at IS NOT NULL AND p.hidden_at IS NULL`,
  activity: `SELECT act.id,'activity' AS kind,act.title,LEFT(act.description,130) AS excerpt,NULL AS module,NULL AS category,NULL AS storeCategory,NULL AS employmentType,
    EXISTS(SELECT 1 FROM h5_offline_activity_images img WHERE img.activity_id=act.id) AS hasCover,act.price_cents AS priceCents,act.created_at AS activityAt
    ${applicationFrom} JOIN h5_offline_activities act ON act.qualification_id=a.id WHERE a.store_id=? AND act.published=1 AND ${approvedApplication}`,
  education: `SELECT t.id,'education' AS kind,t.title,t.summary AS excerpt,NULL AS module,NULL AS category,NULL AS storeCategory,NULL AS employmentType,
    (t.cover_image IS NOT NULL) AS hasCover,NULL AS priceCents,t.created_at AS activityAt
    ${applicationFrom} JOIN h5_education_tasks t ON t.qualification_id=a.id WHERE a.store_id=? AND t.published=1 AND ${approvedApplication}`,
  catalog: `SELECT i.id,'catalog' AS kind,i.title,LEFT(i.description,130) AS excerpt,i.module,NULL AS category,NULL AS storeCategory,NULL AS employmentType,
    FALSE AS hasCover,i.price_cents AS priceCents,i.updated_at AS activityAt
    FROM h5_catalog_items i ${catalogStore}
    WHERE store.id=? AND ${catalogVisible} AND i.kind<>'product' AND NOT (${servicePostScope})`,
}

const uncategorizedToken = '__uncategorized__'

h5StorefrontRouter.get('/catalog/storefront/:id', async (req,res) => {
  const requested = uuid.parse(req.params.id)
  const [alias] = await rows<{storeId:string}>("SELECT store_id AS storeId FROM h5_store_aliases WHERE kind='store' AND old_id=?",[requested])
  const id = alias?.storeId || requested
  const {kind,category,subcategory,page} = z.object({
    kind:z.enum([...kinds,'business']).optional(),
    category:z.enum(primaryProductCategories).optional(),
    subcategory:z.string().trim().max(32).optional(),
    page:z.coerce.number().int().min(1).max(10000).default(1),
  }).parse(req.query)
  const [rawStore] = await rows<{
    id: string; name: string; address: string; phone: string; cityCode: string|null; logoVersion: string|null;
    latitude: number|null; longitude: number|null;
  }>(`SELECT id,${storePublicId('public_number')} AS publicId,name,address,phone,city_code AS cityCode,logo_version AS logoVersion,
      CAST(latitude AS DOUBLE) AS latitude,CAST(longitude AS DOUBLE) AS longitude
      FROM h5_stores WHERE id=? AND enabled=TRUE`,[id])
  if (!rawStore) throw new HttpError(404,'门店不存在或已停用')
  const { latitude, longitude, ...rest } = rawStore
  const grants = await rows<{type:string}>(`SELECT DISTINCT a.type ${applicationFrom} WHERE a.store_id=? AND ${approvedApplication}`,[id])
  const store = {
    ...rest,qualifications:grants.map(g=>g.type),
    location: latitude === null || longitude === null ? null : wgs84ToMapPoint({ latitude, longitude }),
  }

  let items
  if (kind === 'product' && (category || subcategory)) {
    const conditions: string[] = []
    const params: Array<string | number> = [id]
    if (category) {
      conditions.push(`(${normalizedProductCategorySql}) = ?`)
      params.push(category)
    }
    if (subcategory) {
      if (subcategory === uncategorizedToken) {
        conditions.push("(i.store_category IS NULL OR i.store_category = '')")
      } else {
        conditions.push('i.store_category = ?')
        params.push(subcategory)
      }
    }
    params.push(pageSize + 1, (page - 1) * pageSize)
    items = await rows(
      `${content.product} AND ${conditions.join(' AND ')} ORDER BY activityAt DESC,id DESC LIMIT ? OFFSET ?`,
      params,
    )
  } else {
    const types = kind === 'business' ? kinds.filter(k => k!=='post' && k!=='story') : kind ? [kind] : kinds
    items = await rows(`SELECT * FROM (${types.map(type => content[type]).join(' UNION ALL ')}) AS publications
      ORDER BY activityAt DESC,id DESC,kind ASC LIMIT ? OFFSET ?`, [...types.map(() => id),pageSize+1,(page-1)*pageSize])
  }

  let productCategoryTree: Record<string, { subcategories: string[]; hasUncategorized: boolean }> | undefined
  if (!kind || kind === 'product') {
    const catRows = await rows<{
      category: string | null
      module: string | null
      storeCategory: string | null
    }>(
      `SELECT DISTINCT i.category, i.module, NULLIF(TRIM(i.store_category), '') AS storeCategory
       FROM h5_catalog_items i ${catalogStore}
       WHERE store.id=? AND ${catalogVisible} AND i.kind='product'
       ORDER BY storeCategory ASC`,
      [id],
    )
    const tree: Record<string, { subcategories: string[]; hasUncategorized: boolean }> = {}
    for (const row of catRows) {
      const primary = normalizePrimaryCategory(row.category, row.module)
      const group = tree[primary] ?? (tree[primary] = { subcategories: [], hasUncategorized: false })
      if (row.storeCategory) {
        if (!group.subcategories.includes(row.storeCategory)) group.subcategories.push(row.storeCategory)
      } else {
        group.hasUncategorized = true
      }
    }
    productCategoryTree = tree
  }

  res.json({
    store,
    items: items.slice(0, pageSize),
    hasMore: items.length > pageSize && page < 10000,
    ...(productCategoryTree !== undefined ? { productCategoryTree } : {}),
  })
})
