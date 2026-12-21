import { communityVisible, storeReviewKey, submitCommunityText } from './community-review.js'
import { withdrawReview } from './review-core.js'
import { randomUUID } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { institutionContent, type ContentType } from '../../shared/institutions.mjs'
import { applicationFrom, approvedApplication, catalogInstitutionId, catalogQualificationId } from './institution-access.js'
import { requireAuth, optionalAuth } from './auth.js'
import { catalogArea, catalogKinds, catalogModules, catalogProductHasCover, catalogProvider, catalogStore, catalogVenue, catalogVisible, h5Area } from './catalog.js'
import { db, rows, transaction } from './db.js'
import { districtAreaIds, districtById, knownDistrictInput } from './districts.js'
import { HttpError } from './errors.js'
import { publicPromotions } from './home-promotions.js'
import { engagementSelect, participationHistory } from './participation-history.js'

import { travelBookingRouter } from './travel-bookings.js'
export const h5DirectoryRouter = Router()
h5DirectoryRouter.use('/catalog/travel-bookings',travelBookingRouter)
h5DirectoryRouter.use('/catalog/home-promotions', publicPromotions)
export { h5Area } from './catalog.js'
const uuid = z.string().uuid()

interface CatalogItem {
  institutionContent: ContentType|null
  institutionImageCount: number
  id: string
  storeId: string|null
  module: z.infer<typeof catalogModules>
  category: string
  kind: 'article'|'appointment'|'enrollment'|'product'|'group'|'link'
  title: string
  provider: string
  description: string
  area: string|null
  storeDistrictCode: string|null
  cityCode: string|null
  latitude: number|null
  longitude: number|null
  venue: string|null
  startsAt: Date|null
  closesAt: Date|null
  priceCents: number|null
  originalPriceCents?: number|null
  promotionPlacement?: 'deal'|'hot'|null
  stock: number|null
  hasCover: number
  salesCount?: number
  externalUrl: string|null
}
const listingDistrict = 'COALESCE(IF(i.institution_application_id IS NULL,NULL,i.area),store.district_code)'
const fields = `i.id,store.id AS storeId,i.module,i.category,i.kind,i.title,${catalogProvider} AS provider,i.description,
  (${catalogInstitutionId}) AS institutionId,(${catalogQualificationId}) AS qualificationId,i.institution_content AS institutionContent,
  CASE WHEN i.institution_content='adoption' THEN COALESCE((SELECT ac.status FROM h5_adoption_cases ac WHERE ac.item_id=i.id),'open') END AS adoptionStatus,
  IF(i.institution_application_id IS NULL,NULL,store.phone) AS institutionPhone,
  IF(i.institution_application_id IS NULL,0,(SELECT COUNT(*) FROM h5_institution_content_images photo WHERE photo.item_id=i.id)) AS institutionImageCount,
  IF(i.module='services' AND i.kind<>'product',EXISTS(SELECT 1 FROM h5_service_post_images photo WHERE photo.item_id=i.id),FALSE) AS hasServiceCover,
  ${catalogArea} AS area,${catalogVenue} AS venue,i.starts_at AS startsAt,i.closes_at AS closesAt,
  ${listingDistrict} AS storeDistrictCode,store.city_code AS cityCode,
  CAST(COALESCE(i.institution_latitude,store.latitude) AS DOUBLE) AS latitude,CAST(COALESCE(i.institution_longitude,store.longitude) AS DOUBLE) AS longitude,
  i.price_cents AS priceCents,
  IF(i.price_cents IS NOT NULL AND COALESCE(promo.reference_cents,i.original_price_cents)>i.price_cents,COALESCE(promo.reference_cents,i.original_price_cents),NULL) AS originalPriceCents,
  promo.placement AS promotionPlacement,
  i.stock,i.external_url AS externalUrl,
  IF(i.kind='product',${catalogProductHasCover},FALSE) AS hasCover`
const from = `FROM h5_catalog_items i ${catalogStore} LEFT JOIN h5_home_promotions promo ON promo.item_id=i.id`
const salesCount = `CAST((SELECT COALESCE(SUM(line.quantity),0)
  FROM h5_order_items line JOIN h5_orders sale ON sale.id=line.order_id
  WHERE line.item_id=i.id AND sale.status='completed') AS DOUBLE) AS salesCount`

function publicListing({storeDistrictCode, latitude, longitude, ...item}: CatalogItem) {
  let externalUrl: string|null = null
  if (item.externalUrl) {
    try {
      const url = new URL(item.externalUrl)
      if (url.protocol === 'https:' && !url.username && !url.password) externalUrl = url.href
    } catch { /* Invalid catalog links are omitted. */ }
  }
  return { ...item, externalUrl, district:districtById(storeDistrictCode ?? item.area) ?? null,
    coordinates:latitude === null || longitude === null ? null : {latitude, longitude} }
}

h5DirectoryRouter.get('/catalog', async (req, res) => {
  const filter = z.object({module:catalogModules.optional(), area:h5Area.optional(), district:knownDistrictInput.optional(),
    kind:catalogKinds.optional(), local:z.literal('1').optional(),
    institutionId:uuid.optional(),qualificationId:uuid.optional(),page:z.coerce.number().int().min(1).max(10000).optional(),
    category:z.string().trim().max(48).default(''),
    q:z.string().trim().max(60).default('')}).parse(req.query)
  const preferredAreas = filter.district ? districtAreaIds([filter.district]) : [filter.area ?? null]
  const preferredField = filter.district ? `COALESCE(${listingDistrict},${catalogArea})` : catalogArea
  const preferred = `COALESCE(${preferredField} IN (${preferredAreas.map(() => '?').join(',')}), FALSE)`
  const localAreas = filter.local && filter.district ? preferredAreas : []
  const qualificationFilter = filter.qualificationId ? `AND EXISTS (SELECT 1 ${applicationFrom}
    WHERE a.id=? AND ${approvedApplication} AND (i.institution_application_id=a.id OR
      (i.institution_application_id IS NULL AND i.store_id=a.store_id AND
       ((a.type='petStore' AND i.kind='product') OR
        (a.type='serviceAgency' AND i.module='services')))))` : ''
  const listings = await rows<CatalogItem>(`SELECT ${fields}${filter.kind === 'product' ? ', '+salesCount : ''} ${from} WHERE ${catalogVisible}
    AND (? IS NULL OR i.module=?)
    AND (? IS NULL OR i.kind=?)
    AND (?='' OR i.category=?)
    AND (?='' OR LOCATE(?, CONCAT_WS(' ',i.title,${catalogProvider},i.description,${catalogVenue}))>0)
    ${filter.institutionId ? 'AND ('+catalogInstitutionId+')=?' : ''}
    ${qualificationFilter}
    ${localAreas.length ? 'AND '+preferred : ''}
    ORDER BY ${filter.institutionId || filter.qualificationId ? 'i.updated_at DESC,' : ''}${preferred} DESC,
      (i.starts_at IS NOT NULL AND i.starts_at < UTC_TIMESTAMP(3)),
      i.starts_at,i.title,i.id LIMIT ? OFFSET ?`,
  [filter.module ?? null, filter.module ?? null, filter.kind ?? null, filter.kind ?? null,
    filter.category, filter.category, filter.q, filter.q, ...(filter.institutionId ? [filter.institutionId] : []),
    ...(filter.qualificationId ? [filter.qualificationId] : []), ...localAreas, ...preferredAreas, filter.page ? 21 : 200, filter.page ? (filter.page-1)*20 : 0])
  res.json({listings:(filter.page ? listings.slice(0,20) : listings).map(publicListing),hasMore:!!filter.page && listings.length>20})
})

const score = z.number().int().min(1).max(5)
const storeReview = z.object({
  quality:score, attitude:score, hygiene:score, value:score, accuracy:score,
  content:z.string().trim().max(500).default(''),
}).strict()
h5DirectoryRouter.get('/catalog/stores/:id/reviews', optionalAuth, async (req,res) => {
  const id = uuid.parse(req.params.id)
  const [store] = await rows('SELECT id FROM h5_stores WHERE id=? AND enabled=TRUE',[id])
  if (!store) throw new HttpError(404,'门店不存在')
  const [summary] = await rows(`SELECT COUNT(*) AS total, ROUND(AVG(quality),1) AS quality,
    ROUND(AVG(attitude),1) AS attitude, ROUND(AVG(hygiene),1) AS hygiene,
    ROUND(AVG(value_score),1) AS value, ROUND(AVG(accuracy),1) AS accuracy FROM h5_store_reviews r WHERE store_id=? AND ${communityVisible('storeReview',storeReviewKey)}`,[id])
  const fields = 'quality,attitude,hygiene,value_score AS value,accuracy,content'
  const reviews = await rows(`SELECT ${fields},${storeReviewKey} AS sourceId,r.user_id=? AS mine,u.display_name AS author,r.updated_at AS updatedAt
    FROM h5_store_reviews r JOIN users u ON u.id=r.user_id WHERE store_id=? AND ${communityVisible('storeReview',storeReviewKey)} ORDER BY r.updated_at DESC,user_id LIMIT 30`,[req.user?.id ?? null,id])
  const [mine] = req.user ? await rows(`SELECT ${fields} FROM h5_store_reviews WHERE store_id=? AND user_id=?`,[id,req.user.id]) : []
  res.json({summary,reviews,mine:mine??null})
})
h5DirectoryRouter.put('/catalog/stores/:id/reviews/mine', requireAuth, async (req,res) => {
  const id = uuid.parse(req.params.id)
  const data = storeReview.parse(req.body)
  const [store] = await rows<{owner:string}>('SELECT owner_user_id AS owner FROM h5_stores WHERE id=? AND enabled=TRUE',[id])
  if (!store) throw new HttpError(404,'门店不存在')
  if (store.owner===req.user.id) throw new HttpError(403,'不能评价自己的门店')
  const reviewStatus = await transaction(async conn => {
    await conn.execute(`INSERT INTO h5_store_reviews (store_id,user_id,quality,attitude,hygiene,value_score,accuracy,content)
    VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE quality=VALUES(quality),attitude=VALUES(attitude),
    hygiene=VALUES(hygiene),value_score=VALUES(value_score),accuracy=VALUES(accuracy),content=VALUES(content)`,
    [id,req.user.id,data.quality,data.attitude,data.hygiene,data.value,data.accuracy,data.content])
    const [[entry]] = await conn.execute<RowDataPacket[]>(`SELECT ${storeReviewKey} AS id FROM h5_store_reviews r
      WHERE store_id=? AND user_id=? FOR UPDATE`,[id,req.user.id])
    return submitCommunityText(conn,'storeReview',entry.id,req.user.id,data.content,
      Array.from(data.content).slice(0,60).join('') || '门店评分',id)
  })
  res.json({ok:true,reviewStatus})
})
h5DirectoryRouter.delete('/catalog/stores/:id/reviews/mine', requireAuth, async (req,res) => {
  const id = uuid.parse(req.params.id)
  await transaction(async conn => {
    const [[entry]] = await conn.execute<RowDataPacket[]>(`SELECT ${storeReviewKey} AS id FROM h5_store_reviews r
      WHERE store_id=? AND user_id=? FOR UPDATE`,[id,req.user.id])
    if (!entry) return
    await conn.execute('DELETE FROM h5_store_reviews WHERE store_id=? AND user_id=?',[id,req.user.id])
    await withdrawReview(conn,'storeReview',entry.id)
  })
  res.json({ok:true})
})

const star = z.number().int().min(1,'请为每一项选择评分').max(5,'评分最高为 5 星')
const productScores = z.object({quality:star,accuracy:star,packaging:star,fulfillment:star,value:star}).strict()
type ProductScores = z.infer<typeof productScores>
const reviewScoresSql = `IF(r.quality_score IS NULL,NULL,JSON_OBJECT(
  'quality',r.quality_score,'accuracy',r.accuracy_score,'packaging',r.packaging_score,
  'fulfillment',r.fulfillment_score,'value',r.value_score)) AS scores`

async function productReviewSummary(itemId: string) {
  const [summary] = await rows<{total:number; good:number; scoredCount:number; averages:ProductScores}>(
    `SELECT COUNT(*) AS total,COUNT(IF(rating='good',1,NULL)) AS good,COUNT(quality_score) AS scoredCount,
       JSON_OBJECT('quality',ROUND(AVG(quality_score),1),'accuracy',ROUND(AVG(accuracy_score),1),
       'packaging',ROUND(AVG(packaging_score),1),'fulfillment',ROUND(AVG(fulfillment_score),1),
       'value',ROUND(AVG(value_score),1)) AS averages FROM h5_product_reviews r WHERE item_id=? AND ${communityVisible('productReview','r.id')}`,
    [itemId],
  )
  const {total,good,scoredCount,averages} = summary
  return {
    total,
    good,
    bad:total-good,
    scoredCount,
    averages:scoredCount ? averages : null,
    goodRate: total > 0 ? Math.round((good / total) * 100) : null,
  }
}

h5DirectoryRouter.get('/catalog/:id', async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const [listing] = await rows<CatalogItem>(
    `SELECT ${fields}, ${salesCount} ${from} WHERE i.id=? AND ${catalogVisible}`, [itemId])
  if (!listing) throw new HttpError(404, '项目未发布或已下架')
  if (listing.kind !== 'product') {
    res.json({ listing: publicListing(listing) })
    return
  }
  const [skus, imageCounts, reviewSummary] = await Promise.all([
    rows<{ id: string; name: string; priceCents: number; originalPriceCents: number | null; stock: number; position: number; hasImage: number }>(
      `SELECT id, name, price_cents AS priceCents, original_price_cents AS originalPriceCents, stock, position, (image IS NOT NULL) AS hasImage
       FROM h5_product_skus WHERE item_id=? ORDER BY position ASC, id ASC`,
      [itemId],
    ),
    rows<{ slot: 'main' | 'detail'; total: number }>(
      'SELECT slot, COUNT(*) AS total FROM h5_product_images WHERE item_id=? GROUP BY slot',
      [itemId],
    ),
    productReviewSummary(itemId),
  ])
  const mainImageCount = Number(imageCounts.find(c => c.slot === 'main')?.total ?? 0)
  const detailImageCount = Number(imageCounts.find(c => c.slot === 'detail')?.total ?? 0)
  res.json({
    listing: {
      ...publicListing(listing),
      salesCount: Number(listing.salesCount ?? 0),
      mainImageCount: mainImageCount || Number(listing.institutionImageCount) || (listing.hasCover ? 1 : 0),
      detailImageCount,
      skus: skus.map(s => ({
        id: s.id,
        name: s.name,
        priceCents: Number(s.priceCents),
        originalPriceCents: s.originalPriceCents != null && Number(s.originalPriceCents) > Number(s.priceCents)
          ? Number(s.originalPriceCents)
          : null,
        stock: Number(s.stock),
        position: Number(s.position),
        hasImage: Boolean(s.hasImage),
      })),
      reviewSummary,
    },
  })
})

h5DirectoryRouter.get('/catalog/:id/skus/:skuId/image', async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const skuId = uuid.parse(req.params.skuId)
  const [photo] = await rows<{ image: Buffer }>(
    `SELECT k.image ${from}
     JOIN h5_product_skus k ON k.item_id=i.id
     WHERE i.id=? AND k.id=? AND i.kind='product' AND ${catalogVisible} AND k.image IS NOT NULL`,
    [itemId, skuId],
  )
  if (!photo) throw new HttpError(404, '规格图片不存在')
  res.type('webp').send(photo.image)
})

h5DirectoryRouter.get('/catalog/:id/cover', async (req,res) => {
  const [cover] = await rows<{image:Buffer}>(`SELECT cover.image ${from}
    JOIN h5_product_covers cover ON cover.item_id=i.id WHERE i.id=? AND i.kind='product' AND ${catalogVisible}`, [uuid.parse(req.params.id)])
  if (!cover) throw new HttpError(404,'商品图片不存在')
  res.type('webp').send(cover.image)
})

h5DirectoryRouter.get('/catalog/:id/images/:slot/:position', async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const slot = z.enum(['main', 'detail']).parse(req.params.slot)
  const maxPos = slot === 'main' ? 5 : 10
  const position = z.coerce.number().int().min(1).max(maxPos).parse(req.params.position)
  const [photo] = await rows<{ image: Buffer }>(
    `SELECT img.image ${from}
     JOIN h5_product_images img ON img.item_id=i.id
     WHERE i.id=? AND i.kind='product' AND ${catalogVisible} AND img.slot=? AND img.position=?`,
    [itemId, slot, position],
  )
  if (photo) {
    res.type('webp').send(photo.image)
    return
  }
  if (slot === 'main' && position <= 3) {
    const [institutionPhoto] = await rows<{image:Buffer}>(`SELECT photo.image ${from}
      JOIN h5_institution_content_images photo ON photo.item_id=i.id
      WHERE i.id=? AND i.kind='product' AND photo.position=? AND ${catalogVisible}`,[itemId,position])
    if (institutionPhoto) return void res.type('webp').send(institutionPhoto.image)
  }
  if (slot === 'main' && position === 1) {
    const [cover] = await rows<{ image: Buffer }>(
      `SELECT cover.image ${from}
       JOIN h5_product_covers cover ON cover.item_id=i.id
       WHERE i.id=? AND i.kind='product' AND ${catalogVisible}`,
      [itemId],
    )
    if (cover) {
      res.type('webp').send(cover.image)
      return
    }
  }
  throw new HttpError(404, '商品图片不存在')
})

const reviewPageSize = 20

h5DirectoryRouter.get('/catalog/:id/reviews', async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const query = z
    .object({
      rating: z.enum(['good', 'bad']).optional(),
      page: z.coerce.number().int().min(1).max(500).default(1),
    })
    .parse(req.query)
  const [product] = await rows<{ id: string }>(
    `SELECT i.id ${from} WHERE i.id=? AND i.kind='product' AND ${catalogVisible}`,
    [itemId],
  )
  if (!product) throw new HttpError(404, '商品未发布或已下架')

  const [reviews, summary] = await Promise.all([
    rows<{
      id: string
      itemId: string
      userId: string
      author: string
      rating: 'good' | 'bad'
      content: string
      skuName: string | null
      createdAt: Date
    }>(
      `SELECT r.id, r.item_id AS itemId, r.user_id AS userId, u.display_name AS author,
        r.rating, r.content, r.sku_name AS skuName, ${reviewScoresSql}, r.created_at AS createdAt
       FROM h5_product_reviews r
       JOIN users u ON u.id=r.user_id
       WHERE r.item_id=? AND ${communityVisible('productReview','r.id')} ${query.rating ? 'AND r.rating=?' : ''}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ? OFFSET ?`,
      query.rating
        ? [itemId, query.rating, reviewPageSize + 1, (query.page - 1) * reviewPageSize]
        : [itemId, reviewPageSize + 1, (query.page - 1) * reviewPageSize],
    ),
    productReviewSummary(itemId),
  ])

  res.json({
    reviews: reviews.slice(0, reviewPageSize).map(r => ({
      ...r,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    })),
    summary,
    hasMore: reviews.length > reviewPageSize,
  })
})

h5DirectoryRouter.post('/catalog/:id/reviews', requireAuth, async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const body = z
    .object({
      rating: z.enum(['good', 'bad']),
      scores:productScores.optional(),
      content: z.string().trim().min(1, '请填写评价内容').max(500, '评价内容最多 500 字'),
      skuName: z.string().trim().max(80).nullable().optional(),
    })
    .strict()
    .parse(req.body)

  const [product] = await rows<{ id: string }>(
    `SELECT i.id ${from} WHERE i.id=? AND i.kind='product' AND ${catalogVisible}`,
    [itemId],
  )
  if (!product) throw new HttpError(404, '商品未发布或已下架')

  const id = randomUUID()
  const reviewStatus = await transaction(async conn => {
    await conn.execute(
      `INSERT INTO h5_product_reviews (id,item_id,user_id,rating,content,sku_name,
        quality_score,accuracy_score,packaging_score,fulfillment_score,value_score)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id,itemId,req.user.id,body.rating,body.content,body.skuName || null,body.scores?.quality ?? null,
        body.scores?.accuracy ?? null,body.scores?.packaging ?? null,body.scores?.fulfillment ?? null,body.scores?.value ?? null],
    )
    return submitCommunityText(conn,'productReview',id,req.user.id,[body.skuName,body.content].filter(Boolean).join(' ' ))
  })

  const [[created], summary] = await Promise.all([
    rows<{
      id: string
      itemId: string
      userId: string
      author: string
      rating: 'good' | 'bad'
      content: string
      skuName: string | null
      createdAt: Date
    }>(
      `SELECT r.id, r.item_id AS itemId, r.user_id AS userId, u.display_name AS author,
        r.rating, r.content, r.sku_name AS skuName, ${reviewScoresSql}, r.created_at AS createdAt
       FROM h5_product_reviews r JOIN users u ON u.id=r.user_id WHERE r.id=?`,
      [id],
    ),
    productReviewSummary(itemId),
  ])

  res.status(201).json({
    reviewStatus, review: created
      ? { ...created, createdAt: created.createdAt instanceof Date ? created.createdAt.toISOString() : String(created.createdAt) }
      : null,
    summary,
  })
})

h5DirectoryRouter.delete('/catalog/:id/reviews/:reviewId', requireAuth, async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const reviewId = uuid.parse(req.params.reviewId)
  const removed = await transaction(async conn => {
    const [result] = await conn.execute<ResultSetHeader>(
      'DELETE FROM h5_product_reviews WHERE id=? AND item_id=? AND user_id=?',
      [reviewId, itemId, req.user.id],
    )
    if (result.affectedRows) await withdrawReview(conn,'productReview',reviewId)
    return result.affectedRows > 0
  })
  if (!removed) throw new HttpError(404, '评价不存在或无权删除')
  res.json({ summary: await productReviewSummary(itemId) })
})

export { engagementSelect }

h5DirectoryRouter.get('/participation-history', requireAuth, async (req, res) => {
  res.json(await participationHistory(req.user.id, req.query))
})

h5DirectoryRouter.get('/engagements', requireAuth, async (req, res) => {
  const engagements = await rows(`${engagementSelect} WHERE r.user_id=? ORDER BY r.created_at DESC,r.id LIMIT 150`, [req.user.id])
  res.json({engagements})
})

h5DirectoryRouter.post('/catalog/:id/participation', requireAuth, async (req, res) => {
  const itemId = uuid.parse(req.params.id)
  const {petId, note} = z.object({petId:uuid.nullable().default(null),
    note:z.string().trim().max(500).default('')}).strict().parse(req.body)
  const engagement = await transaction(async conn => {
    const [[item]] = await conn.execute<(CatalogItem & RowDataPacket)[]>(
      `SELECT ${fields} ${from} WHERE i.id=? AND ${catalogVisible} FOR UPDATE OF i`, [itemId])
    if (!item) throw new HttpError(404, '这个项目已下架')
    if (item.module === 'services' && req.get('X-PetCloud-Client') === 'miniprogram') {
      throw new HttpError(409, '请联系门店电话预约')
    }
    if (!['appointment','enrollment','group'].includes(item.kind)) throw new HttpError(400, '这个项目暂不接受报名')
    const petRequired = item.institutionContent ? Boolean(institutionContent[item.institutionContent].pet) : item.kind !== 'group' && item.module !== 'charity'
    if (petRequired && !petId) throw new HttpError(400, '请为本次预约选择一只宠物')
    if (!petRequired && petId) throw new HttpError(400, '这个项目以账号参加')
    if (petId) {
      const [[pet]] = await conn.execute<RowDataPacket[]>(
        'SELECT id FROM pets WHERE id=? AND user_id=? FOR SHARE', [petId,req.user.id])
      if (!pet) throw new HttpError(404, '请选择账号下的宠物')
    }
    const subject = petId ?? 'account'
    const keys = [req.user.id,itemId,subject]
    const [[existing]] = await conn.execute<RowDataPacket[]>(
      `${engagementSelect} WHERE r.user_id=? AND r.item_id=? AND r.subject_key=?`, keys)
    if (existing && existing.status !== 'cancelled') return existing

    const deadline = item.closesAt ?? item.startsAt
    if (deadline && deadline.getTime() <= Date.now()) throw new HttpError(409, '这个项目已截止')
    if (item.stock !== null) {
      const [[capacity]] = await conn.execute<RowDataPacket[]>(
        "SELECT COUNT(*) AS used FROM h5_engagements WHERE item_id=? AND status<>'cancelled'", [itemId])
      if (Number(capacity.used) >= item.stock) throw new HttpError(409, '这个项目的名额已满')
    }
    const status = item.kind === 'appointment' ? 'requested' : 'joined'
    const id = existing?.id ?? randomUUID()
    if (existing) await conn.execute(
      'UPDATE h5_engagements SET status=?,note=?,checked_in_at=NULL,created_at=UTC_TIMESTAMP(3) WHERE id=?',
      [status,note,id])
    else await conn.execute(`INSERT INTO h5_engagements (id,user_id,item_id,pet_id,subject_key,note,status)
      VALUES (?,?,?,?,?,?,?)`, [id,req.user.id,itemId,petId,subject,note,status])
    const [[record]] = await conn.execute<RowDataPacket[]>(`${engagementSelect} WHERE r.id=?`, [id])
    return record
  })
  res.json({engagement})
})

h5DirectoryRouter.route('/engagements/:id').patch(requireAuth, updateEngagement).put(requireAuth, updateEngagement)
async function updateEngagement(req: Request, res: Response) {
  const id = uuid.parse(req.params.id)
  const {action} = z.object({action:z.enum(['cancel','check-in'])}).strict().parse(req.body)
  const engagement = await transaction(async conn => {
    const [[record]] = await conn.execute<RowDataPacket[]>(`${engagementSelect}
      WHERE r.id=? AND r.user_id=? FOR UPDATE OF r`, [id,req.user.id])
    if (!record) throw new HttpError(404, '参与记录不存在')
    if (action === 'cancel') {
      if (record.status === 'completed' || record.checkedInAt) throw new HttpError(409, '已完成的记录不能取消')
      if (record.status !== 'cancelled') await conn.execute("UPDATE h5_engagements SET status='cancelled' WHERE id=?", [id])
    } else {
      if (record.module !== 'education' || record.kind !== 'enrollment' || !['joined','confirmed','completed'].includes(record.status)) {
        throw new HttpError(409, '请先报名可打卡的学习课程')
      }
      if (record.startsAt && record.startsAt.getTime() > Date.now()) throw new HttpError(409, '课程还未开始')
      await conn.execute('UPDATE h5_engagements SET checked_in_at=COALESCE(checked_in_at,UTC_TIMESTAMP(3)) WHERE id=?', [id])
    }
    const [[updated]] = await conn.execute<RowDataPacket[]>(`${engagementSelect} WHERE r.id=?`, [id])
    return updated
  })
  res.json({engagement})
}
