import { submitCatalog, reviewStatus, productUploadGuard } from './review-core.js'
import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { requireAuth } from './auth.js'
import { catalogRequestKey, createCatalogItem, previousSubmission } from './catalog.js'
import { storeGrant } from './institution-access.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { postImagePosition, postImagesInput, readPostImage } from './post-images.js'
import { upsertMerchantPromotion } from './home-promotions.js'

export const h5StoreDraftsRouter = Router()

const uuid = z.string().uuid()
const draftKinds = ['product', 'service', 'job', 'post', 'story'] as const
export type StoreDraftKind = (typeof draftKinds)[number]
const productCategories = ['food', 'care', 'health', 'toys', 'daily', 'culture'] as const
const imageSlots = ['main', 'detail'] as const
type ImageSlot = (typeof imageSlots)[number]
const draftImageSlots = ['main', 'detail', 'sku'] as const
type DraftImageSlot = (typeof draftImageSlots)[number]

const singleImageLimit = 2 * 1024 * 1024
const singleImageString = z.string().max(4 * Math.ceil(singleImageLimit / 3) + 24)
const optionalCoverImage = singleImageString.nullable().optional()

const maxDraftsPerStore = 50
const maxPayloadBytes = 48 * 1024

const skuInputSchema = z
  .object({
    name: z.string().trim().min(1, '请填写规格名称').max(80),
    priceCents: z.number().int().min(1, '请填写正确的规格价格').max(10_000_000),
    originalPriceCents: z.number().int().min(1, '请填写正确的原价').max(10_000_000).nullable().optional(),
    stock: z.number().int().min(0, '规格库存不能小于 0').max(100_000),
    image: optionalCoverImage,
  })
  .strict()

function parseImageSlotAndPosition(rawSlot: unknown, rawPos: unknown): { slot: ImageSlot; position: number } {
  const slot = z.enum(imageSlots).parse(rawSlot)
  const maxPos = slot === 'main' ? 5 : 10
  const position = z.coerce.number().int().min(1).max(maxPos).parse(rawPos)
  return { slot, position }
}

function parseDraftSlotAndPosition(rawSlot: unknown, rawPos: unknown): { slot: DraftImageSlot; position: number } {
  const slot = z.enum(draftImageSlots).parse(rawSlot)
  const maxPos = slot === 'main' ? 5 : slot === 'detail' ? 10 : 20
  const position = z.coerce.number().int().min(1).max(maxPos).parse(rawPos)
  return { slot, position }
}

async function requireOwnedStore(
  conn: PoolConnection,
  storeId: string,
  userId: string,
  requireEnabled = false,
) {
  const [[store]] = await conn.execute<(RowDataPacket & { id: string; name: string; enabled: number })[]>(
    'SELECT id, name, enabled FROM h5_stores WHERE id=? AND owner_user_id=? FOR SHARE',
    [storeId, userId],
  )
  if (!store) throw new HttpError(403, '请选择自己绑定的门店')
  if (requireEnabled && !store.enabled) throw new HttpError(403, '该门店已停用，暂不可发布')
  return store
}

function serializePayload(payload: Record<string, unknown>) {
  const json = JSON.stringify(payload)
  if (Buffer.byteLength(json, 'utf8') > maxPayloadBytes) {
    throw new HttpError(400, '草稿内容过长，请精简后重试')
  }
  return json
}

function parsePayload(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      /* fallback to empty object */
    }
  }
  return {}
}

// ---------------------------------------------------------------------------
// Merchant Product Publishing (Multi-SKU + 1~5 Main Images + 1~10 Detail Images)
// ---------------------------------------------------------------------------
h5StoreDraftsRouter.post('/catalog/store-products', requireAuth, async (req, res) => {
  const body = z
    .object({
      storeId: uuid,
      category: z.enum(productCategories).default('food'),
      storeCategory: z.string().trim().max(24, '子分类名称最多 24 个字').nullable().optional(),
      title: z.string().trim().min(1, '请填写商品名称').max(120),
      description: z.string().trim().min(1, '请填写商品详情').max(5000),
      priceCents: z.number().int().min(1, '请填写正确的商品价格').max(10_000_000).optional(),
      originalPriceCents: z.number().int().min(1, '请填写正确的原价').max(10_000_000).nullable().optional(),
      promotionPlacement: z.enum(['deal', 'hot']).nullable().optional(),
      stock: z.number().int().min(0, '库存不能小于 0').max(100_000).optional(),
      skus: z.array(skuInputSchema).min(1, '请至少设置 1 个商品规格').max(20, '最多设置 20 个规格').optional(),
      coverImage: optionalCoverImage,
      mainImages: z.array(singleImageString).max(5, '商品主图最多 5 张').optional(),
      detailImages: z.array(singleImageString).max(10, '商品详情图最多 10 张').optional(),
      pendingMedia: z.boolean().optional(),
      requestKey: catalogRequestKey,
    })
    .strict()
    .parse(req.body)

  const normalizedStoreCategory = body.storeCategory?.trim() || null

  const skus = body.skus?.length
    ? body.skus
    : body.priceCents !== undefined && body.stock !== undefined
      ? [{ name: '标准规格', priceCents: body.priceCents, originalPriceCents: body.originalPriceCents ?? null, stock: body.stock }]
      : null

  if (!skus) {
    throw new HttpError(400, '请至少设置 1 个商品规格（含价格与库存）')
  }

  for (const sku of skus) {
    if (sku.originalPriceCents != null && sku.originalPriceCents <= sku.priceCents) {
      throw new HttpError(400, `规格「${sku.name}」的原价应高于当前售价`)
    }
  }

  const normalizedNames = skus.map(s => s.name.trim().toLowerCase())
  if (new Set(normalizedNames).size !== normalizedNames.length) {
    throw new HttpError(400, '商品规格名称不能重复')
  }

  const minPriceCents = Math.min(...skus.map(s => s.priceCents))
  const lowestSkus = skus.filter(s => s.priceCents === minPriceCents)
  const validLowestOriginals = lowestSkus
    .map(s => s.originalPriceCents ?? null)
    .filter((v): v is number => v !== null && v > minPriceCents)
  const minOriginalPriceCents = validLowestOriginals.length
    ? Math.max(...validLowestOriginals)
    : body.originalPriceCents != null && body.originalPriceCents > minPriceCents
      ? body.originalPriceCents
      : null
  const totalStock = Math.min(100_000, skus.reduce((sum, s) => sum + s.stock, 0))

  const inlineMainRaw = body.mainImages ?? (body.coverImage ? [body.coverImage] : [])
  const inlineDetailRaw = body.detailImages ?? []

  if (!body.pendingMedia && body.mainImages !== undefined) {
    if (inlineMainRaw.length < 1 || inlineMainRaw.length > 5) {
      throw new HttpError(400, '请上传 1～5 张商品主图')
    }
  }
  if (!body.pendingMedia && body.detailImages !== undefined) {
    if (inlineDetailRaw.length < 1 || inlineDetailRaw.length > 10) {
      throw new HttpError(400, '请上传 1～10 张商品详情图')
    }
  }

  const mainBuffers = await Promise.all(inlineMainRaw.map(readPostImage))
  const detailBuffers = await Promise.all(inlineDetailRaw.map(readPostImage))
  const skuImageBuffers = await Promise.all(
    skus.map(sku => (sku.image ? readPostImage(sku.image) : Promise.resolve(null))),
  )

  const created = await transaction(async conn => {
    const previous = await previousSubmission(conn, req.user.id, body, 'shop')
    if (previous) {
      const [variants] = await conn.execute<RowDataPacket[]>(
        'SELECT id FROM h5_product_skus WHERE item_id=? ORDER BY position',
        [previous.id],
      )
      return { ...previous, skuIds: variants.map(row => row.id) }
    }
    const store = await requireOwnedStore(conn, body.storeId, req.user.id, true)
    const itemId = await createCatalogItem(
      {
        module: 'shop',
        requestKey: body.requestKey,
        category: body.category ?? 'culture',
        storeCategory: normalizedStoreCategory,
        kind: 'product',
        title: body.title,
        provider: store.name,
        description: body.description,
        area: null,
        venue: null,
        startsAt: null,
        closesAt: null,
        priceCents: minPriceCents,
        originalPriceCents: minOriginalPriceCents,
        stock: totalStock,
        externalUrl: null,
        published: !body.pendingMedia,
        storeId: store.id,
        publisherId: req.user.id,
      },
      conn,
    )

    const skuIds: string[] = []
    for (const [index, sku] of skus.entries()) {
      const skuId = randomUUID()
      skuIds.push(skuId)
      await conn.execute(
        `INSERT INTO h5_product_skus (id, item_id, name, price_cents, original_price_cents, stock, position, image)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [skuId, itemId, sku.name, sku.priceCents, sku.originalPriceCents ?? null, sku.stock, index + 1, skuImageBuffers[index]],
      )
    }

    if (body.promotionPlacement) {
      await upsertMerchantPromotion(conn, itemId, body.promotionPlacement, minOriginalPriceCents)
    }

    for (const [index, img] of mainBuffers.entries()) {
      await conn.execute(
        'INSERT INTO h5_product_images (item_id, slot, position, image) VALUES (?, ?, ?, ?)',
        [itemId, 'main', index + 1, img],
      )
    }
    if (mainBuffers[0]) {
      await conn.execute(
        'INSERT INTO h5_product_covers (item_id, image) VALUES (?, ?) ON DUPLICATE KEY UPDATE image=VALUES(image)',
        [itemId, mainBuffers[0]],
      )
    }
    for (const [index, img] of detailBuffers.entries()) {
      await conn.execute(
        'INSERT INTO h5_product_images (item_id, slot, position, image) VALUES (?, ?, ?, ?)',
        [itemId, 'detail', index + 1, img],
      )
    }

    if(!body.pendingMedia) await submitCatalog(conn,itemId,req.user.id,Boolean(mainBuffers.length||detailBuffers.length||skuImageBuffers.some(Boolean)))
    return { id: itemId, skuIds }
  })

  res.status(201).json({...created,reviewStatus:await reviewStatus("catalog",created.id)})
})

h5StoreDraftsRouter.put('/catalog/store-products/:id/category', requireAuth, async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const body = z
    .object({
      category: z.enum(productCategories),
      storeCategory: z.string().trim().max(24, '子分类名称最多 24 个字').nullable().optional(),
    })
    .strict()
    .parse(req.body)

  const storeCategory = body.storeCategory?.trim() || null

  await transaction(async conn => {
    const [[item]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      `SELECT i.id FROM h5_catalog_items i
       JOIN h5_stores s ON s.id=i.store_id
       WHERE i.id=? AND i.kind='product' AND s.owner_user_id=? FOR UPDATE OF i`,
      [itemId, req.user.id],
    )
    if (!item) throw new HttpError(404, '商品不存在或无权限修改')
    const [[old]]=await conn.execute<RowDataPacket[]>("SELECT state FROM publication_reviews WHERE kind='catalog' AND source_id=? FOR UPDATE",[itemId])
    if(old && old.state!=='approved') throw new HttpError(409,'仅已上架商品允许调整分类')
    await conn.execute(
      'UPDATE h5_catalog_items SET category=?, store_category=?, updated_at=UTC_TIMESTAMP(3) WHERE id=?',
      [body.category, storeCategory, itemId],
    )
  })

  res.json({ id: itemId, category: body.category, storeCategory })
})

h5StoreDraftsRouter.put('/catalog/store-products/:id/skus/:skuId/image', requireAuth, async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const skuId = uuid.parse(req.params.skuId)
  const { image } = z.object({ image: singleImageString }).strict().parse(req.body)
  const buffer = await readPostImage(image)

  await transaction(async conn => {
    const [[sku]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      `SELECT k.id FROM h5_product_skus k
       JOIN h5_catalog_items i ON i.id=k.item_id
       JOIN h5_stores s ON s.id=i.store_id
       WHERE k.id=? AND k.item_id=? AND i.kind='product' AND s.owner_user_id=? FOR UPDATE OF k`,
      [skuId, itemId, req.user.id],
    )
    if (!sku) throw new HttpError(404, '商品规格不存在或无权限修改')
    await productUploadGuard(conn,itemId)
    await conn.execute('UPDATE h5_product_skus SET image=? WHERE id=?', [buffer, skuId])
  })

  res.json({ ok: true })
})

h5StoreDraftsRouter.put('/catalog/store-products/:id/images/:slot/:position', requireAuth, async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const { slot, position } = parseImageSlotAndPosition(req.params.slot, req.params.position)
  const { image } = z.object({ image: singleImageString }).strict().parse(req.body)
  const buffer = await readPostImage(image)

  await transaction(async conn => {
    const [[item]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      `SELECT i.id FROM h5_catalog_items i
       JOIN h5_stores s ON s.id=i.store_id
       WHERE i.id=? AND i.kind='product' AND s.owner_user_id=? FOR UPDATE OF i`,
      [itemId, req.user.id],
    )
    if (!item) throw new HttpError(404, '商品不存在或无权限修改')
    await productUploadGuard(conn,itemId)
    await conn.execute(
      `INSERT INTO h5_product_images (item_id, slot, position, image) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE image=VALUES(image)`,
      [itemId, slot, position, buffer],
    )
    if (slot === 'main' && position === 1) {
      await conn.execute(
        'INSERT INTO h5_product_covers (item_id, image) VALUES (?, ?) ON DUPLICATE KEY UPDATE image=VALUES(image)',
        [itemId, buffer],
      )
    }
  })

  res.json({ ok: true })
})

h5StoreDraftsRouter.post('/catalog/store-products/:id/publish', requireAuth, async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  await transaction(async conn => {
    const [[item]] = await conn.execute<(RowDataPacket & { id: string; storeId: string; enabled: number })[]>(
      `SELECT i.id, i.store_id AS storeId, s.enabled FROM h5_catalog_items i
       JOIN h5_stores s ON s.id=i.store_id
       WHERE i.id=? AND i.kind='product' AND s.owner_user_id=? FOR UPDATE OF i`,
      [itemId, req.user.id],
    )
    if (!item) throw new HttpError(404, '商品不存在或无权限发布')
    if (!item.enabled) throw new HttpError(403, '该门店已停用，暂不可发布')
    const [counts] = await conn.execute<(RowDataPacket & { slot: ImageSlot; total: number })[]>(
      'SELECT slot, COUNT(*) AS total FROM h5_product_images WHERE item_id=? GROUP BY slot',
      [itemId],
    )
    const mainCount = Number(counts.find(c => c.slot === 'main')?.total ?? 0)
    const detailCount = Number(counts.find(c => c.slot === 'detail')?.total ?? 0)
    if (mainCount < 1 || mainCount > 5) throw new HttpError(400, '请上传 1～5 张商品主图')
    if (detailCount < 1 || detailCount > 10) throw new HttpError(400, '请上传 1～10 张商品详情图')
    const [[prior]]=await conn.execute<RowDataPacket[]>("SELECT state FROM publication_reviews WHERE kind='catalog' AND source_id=? FOR UPDATE",[itemId])
    if(prior?.state==='blocked') throw new HttpError(409,'商品已被平台下架，请申请复核')
    if(prior && ['pending','approved'].includes(prior.state)) return
    const grant = await storeGrant(conn, item.storeId, req.user.id, 'petStore')
    await conn.execute('UPDATE h5_catalog_items SET original_qualification_id=COALESCE(original_qualification_id,?), institution_application_id=?, published=TRUE, updated_at=UTC_TIMESTAMP(3) WHERE id=?', [grant,grant,itemId])
    await submitCatalog(conn,itemId,req.user.id)
  })
  const status=await reviewStatus('catalog',itemId)
  res.json({ id: itemId, published: status==='approved',reviewStatus:status })
})

// ---------------------------------------------------------------------------
// Cloud Store Drafts (Supports multi-slot images: main 1~5, detail 1~10)
// ---------------------------------------------------------------------------
const draftPayloadSchema = z.record(z.string(), z.unknown())

h5StoreDraftsRouter.get('/catalog/store-drafts', requireAuth, async (req, res) => {
  const query = z
    .object({
      storeId: uuid,
      kind: z.enum(draftKinds).optional(),
    })
    .parse(req.query)

  const [store] = await rows<{ id: string }>(
    'SELECT id FROM h5_stores WHERE id=? AND owner_user_id=?',
    [query.storeId, req.user.id],
  )
  if (!store) throw new HttpError(403, '请选择自己绑定的门店')

  const countRows = await rows<{ kind: StoreDraftKind; total: number }>(
    `SELECT kind, COUNT(*) AS total FROM h5_store_drafts
     WHERE user_id=? AND store_id=? GROUP BY kind`,
    [req.user.id, query.storeId],
  )
  const counts: Record<StoreDraftKind | 'all', number> = {
    all: 0,
    product: 0,
    service: 0,
    job: 0,
    post: 0,
    story: 0,
  }
  for (const row of countRows) {
    const n = Number(row.total) || 0
    counts[row.kind] = n
    counts.all += n
  }

  const items = await rows<{
    id: string
    storeId: string
    kind: StoreDraftKind
    title: string
    excerpt: string
    imageCount: number
    mainImageCount: number
    detailImageCount: number
    updatedAt: Date
  }>(
    `SELECT d.id, d.store_id AS storeId, d.kind, d.title, d.excerpt,
      (SELECT COUNT(*) FROM h5_store_draft_images img WHERE img.draft_id=d.id) AS imageCount,
      (SELECT COUNT(*) FROM h5_store_draft_images img WHERE img.draft_id=d.id AND img.slot='main') AS mainImageCount,
      (SELECT COUNT(*) FROM h5_store_draft_images img WHERE img.draft_id=d.id AND img.slot='detail') AS detailImageCount,
      d.updated_at AS updatedAt
     FROM h5_store_drafts d
     WHERE d.user_id=? AND d.store_id=? ${query.kind ? 'AND d.kind=?' : ''}
     ORDER BY d.updated_at DESC, d.id DESC
     LIMIT 100`,
    query.kind ? [req.user.id, query.storeId, query.kind] : [req.user.id, query.storeId],
  )

  res.json({
    items: items.map(item => ({
      ...item,
      imageCount: Number(item.imageCount) || 0,
      mainImageCount: Number(item.mainImageCount) || 0,
      detailImageCount: Number(item.detailImageCount) || 0,
      updatedAt: item.updatedAt instanceof Date ? item.updatedAt.toISOString() : String(item.updatedAt),
    })),
    counts,
  })
})

h5StoreDraftsRouter.get('/catalog/store-drafts/:id', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [draft] = await rows<{
    id: string
    storeId: string
    kind: StoreDraftKind
    title: string
    excerpt: string
    payload: unknown
    imageCount: number
    mainImageCount: number
    detailImageCount: number
    updatedAt: Date
  }>(
    `SELECT d.id, d.store_id AS storeId, d.kind, d.title, d.excerpt, d.payload,
      (SELECT COUNT(*) FROM h5_store_draft_images img WHERE img.draft_id=d.id) AS imageCount,
      (SELECT COUNT(*) FROM h5_store_draft_images img WHERE img.draft_id=d.id AND img.slot='main') AS mainImageCount,
      (SELECT COUNT(*) FROM h5_store_draft_images img WHERE img.draft_id=d.id AND img.slot='detail') AS detailImageCount,
      d.updated_at AS updatedAt
     FROM h5_store_drafts d
     WHERE d.id=? AND d.user_id=?`,
    [id, req.user.id],
  )
  if (!draft) throw new HttpError(404, '草稿不存在或已删除')
  res.json({
    draft: {
      id: draft.id,
      storeId: draft.storeId,
      kind: draft.kind,
      title: draft.title,
      excerpt: draft.excerpt,
      payload: parsePayload(draft.payload),
      imageCount: Number(draft.imageCount) || 0,
      mainImageCount: Number(draft.mainImageCount) || 0,
      detailImageCount: Number(draft.detailImageCount) || 0,
      updatedAt: draft.updatedAt instanceof Date ? draft.updatedAt.toISOString() : String(draft.updatedAt),
    },
  })
})

h5StoreDraftsRouter.get('/catalog/store-drafts/:id/images/:slot/:position', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const { slot, position } = parseDraftSlotAndPosition(req.params.slot, req.params.position)
  const [photo] = await rows<{ image: Buffer }>(
    `SELECT img.image
     FROM h5_store_draft_images img
     JOIN h5_store_drafts d ON d.id=img.draft_id
     WHERE img.draft_id=? AND img.slot=? AND img.position=? AND d.user_id=?`,
    [id, slot, position, req.user.id],
  )
  if (!photo) throw new HttpError(404, '草稿图片不存在')
  res.type('webp').send(photo.image)
})

// Legacy single-slot route (maps to slot = 'main')
h5StoreDraftsRouter.get('/catalog/store-drafts/:id/images/:position', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const position = postImagePosition.parse(req.params.position)
  const [photo] = await rows<{ image: Buffer }>(
    `SELECT img.image
     FROM h5_store_draft_images img
     JOIN h5_store_drafts d ON d.id=img.draft_id
     WHERE img.draft_id=? AND img.slot='main' AND img.position=? AND d.user_id=?`,
    [id, position, req.user.id],
  )
  if (!photo) throw new HttpError(404, '草稿图片不存在')
  res.type('webp').send(photo.image)
})

h5StoreDraftsRouter.put('/catalog/store-drafts/:id/images/:slot/:position', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const { slot, position } = parseDraftSlotAndPosition(req.params.slot, req.params.position)
  const { image } = z.object({ image: singleImageString }).strict().parse(req.body)
  const buffer = await readPostImage(image)

  await transaction(async conn => {
    const [[existing]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM h5_store_drafts WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!existing) throw new HttpError(404, '草稿不存在或已删除')
    await conn.execute(
      `INSERT INTO h5_store_draft_images (draft_id, slot, position, image) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE image=VALUES(image)`,
      [id, slot, position, buffer],
    )
  })
  res.json({ ok: true })
})

h5StoreDraftsRouter.delete('/catalog/store-drafts/:id/images/:slot/:position', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const { slot, position } = parseDraftSlotAndPosition(req.params.slot, req.params.position)
  await transaction(async conn => {
    const [[existing]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM h5_store_drafts WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!existing) throw new HttpError(404, '草稿不存在或已删除')
    await conn.execute(
      'DELETE FROM h5_store_draft_images WHERE draft_id=? AND slot=? AND position=?',
      [id, slot, position],
    )
  })
  res.sendStatus(204)
})

h5StoreDraftsRouter.delete('/catalog/store-drafts/:id/images/:slot', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const slot = z.enum(draftImageSlots).parse(req.params.slot)
  const fromPosition = z.coerce.number().int().min(1).max(21).default(1).parse(req.query.fromPosition)

  await transaction(async conn => {
    const [[existing]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM h5_store_drafts WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!existing) throw new HttpError(404, '草稿不存在或已删除')
    await conn.execute(
      'DELETE FROM h5_store_draft_images WHERE draft_id=? AND slot=? AND position>=?',
      [id, slot, fromPosition],
    )
  })
  res.sendStatus(204)
})

h5StoreDraftsRouter.post('/catalog/store-drafts', requireAuth, async (req, res) => {
  const body = z
    .object({
      storeId: uuid,
      kind: z.enum(draftKinds),
      title: z.string().trim().max(160).default(''),
      excerpt: z.string().trim().max(240).default(''),
      payload: draftPayloadSchema,
      images: postImagesInput,
    })
    .strict()
    .parse(req.body)

  const serialized = serializePayload(body.payload)
  const processedImages = await Promise.all(body.images.map(readPostImage))

  const result = await transaction(async conn => {
    await requireOwnedStore(conn, body.storeId, req.user.id, false)
    const [[countRow]] = await conn.execute<(RowDataPacket & { total: number })[]>(
      'SELECT COUNT(*) AS total FROM h5_store_drafts WHERE user_id=? AND store_id=?',
      [req.user.id, body.storeId],
    )
    if (Number(countRow?.total ?? 0) >= maxDraftsPerStore) {
      throw new HttpError(409, `草稿箱最多保存 ${maxDraftsPerStore} 条草稿，请先清理部分草稿`)
    }
    const id = randomUUID()
    await conn.execute(
      `INSERT INTO h5_store_drafts (id, user_id, store_id, kind, title, excerpt, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, req.user.id, body.storeId, body.kind, body.title, body.excerpt, serialized],
    )
    for (const [index, image] of processedImages.entries()) {
      await conn.execute(
        'INSERT INTO h5_store_draft_images (draft_id, slot, position, image) VALUES (?, ?, ?, ?)',
        [id, 'main', index + 1, image],
      )
    }
    const [[saved]] = await conn.execute<(RowDataPacket & { updatedAt: Date })[]>(
      'SELECT updated_at AS updatedAt FROM h5_store_drafts WHERE id=?',
      [id],
    )
    return {
      id,
      updatedAt: saved?.updatedAt instanceof Date ? saved.updatedAt.toISOString() : new Date().toISOString(),
    }
  })

  res.status(201).json(result)
})

h5StoreDraftsRouter.put('/catalog/store-drafts/:id', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const body = z
    .object({
      title: z.string().trim().max(160).default(''),
      excerpt: z.string().trim().max(240).default(''),
      payload: draftPayloadSchema,
      images: postImagesInput.optional(),
    })
    .strict()
    .parse(req.body)

  const serialized = serializePayload(body.payload)
  const processedImages = body.images ? await Promise.all(body.images.map(readPostImage)) : null

  const result = await transaction(async conn => {
    const [[existing]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM h5_store_drafts WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!existing) throw new HttpError(404, '草稿不存在或已删除')
    await conn.execute(
      `UPDATE h5_store_drafts SET title=?, excerpt=?, payload=?, updated_at=UTC_TIMESTAMP(3)
       WHERE id=? AND user_id=?`,
      [body.title, body.excerpt, serialized, id, req.user.id],
    )
    if (processedImages !== null) {
      await conn.execute("DELETE FROM h5_store_draft_images WHERE draft_id=? AND slot='main'", [id])
      for (const [index, image] of processedImages.entries()) {
        await conn.execute(
          'INSERT INTO h5_store_draft_images (draft_id, slot, position, image) VALUES (?, ?, ?, ?)',
          [id, 'main', index + 1, image],
        )
      }
    }
    const [[saved]] = await conn.execute<(RowDataPacket & { updatedAt: Date })[]>(
      'SELECT updated_at AS updatedAt FROM h5_store_drafts WHERE id=?',
      [id],
    )
    return {
      id,
      updatedAt: saved?.updatedAt instanceof Date ? saved.updatedAt.toISOString() : new Date().toISOString(),
    }
  })

  res.json(result)
})

h5StoreDraftsRouter.delete('/catalog/store-drafts/:id', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const deleted = await transaction(async conn => {
    const [result] = await conn.execute<ResultSetHeader>(
      'DELETE FROM h5_store_drafts WHERE id=? AND user_id=?',
      [id, req.user.id],
    )
    return result.affectedRows > 0
  })
  if (!deleted) throw new HttpError(404, '草稿不存在或已删除')
  res.sendStatus(204)
})
