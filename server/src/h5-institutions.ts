import { submitCatalog, reviewStatus } from './review-core.js'
import { Router, type RequestHandler } from 'express'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import {
  institutionContent,
  isQualification,
  type QualificationType,
  type ContentType,
} from '../../shared/institutions.mjs'
import { publicUserId, requireAuth } from './auth.js'
import { catalogStore, catalogVisible, createCatalogItem } from './catalog.js'
import { rows, transaction } from './db.js'
import { coordinatesInput, districtForPoint } from './districts.js'
import { HttpError } from './errors.js'
import { applicationFrom, approvedApplication, usableLocation, usableSite } from './institution-access.js'
import { storePublicId } from './store-identity.js'
import { lockPublicationStore, logStoreEvent, refreshStoreGrants, resolvePublication } from './store-permissions.js'
import { accountQualifications, submitQualification } from './account-qualifications.js'
import { publisherProfiles } from './publisher-profiles.js'
import { publicAddress, publicLogoVersion, publicName } from './qualification-profile.js'
import { mapPointToWgs84 } from './map-coordinates.js'
import { postImagePosition, postImagesInput, readPostImage } from './post-images.js'

import { adoptionsRouter, adoptionInfoInput } from './adoptions.js'

export const institutionsRouter = Router()
// Mounted after requireAuth and the administrator check in adminRouter.
export const institutionReviewRouter = Router()
const uuid = z.string().uuid()
const typeInput = z.custom<QualificationType>(
  (s) => typeof s === 'string' && isQualification(s),
  '请选择八类独立资质中的一项'
)
const contentInput = z.custom<ContentType>(
  (s) => typeof s === 'string' && Object.hasOwn(institutionContent, s),
  '请选择发布类型'
)
const appFields = `a.id, org.id AS institutionId, COALESCE(a.registered_name,org.name) AS name, ${publicName} AS subjectName,
  ${publicLogoVersion} AS logoVersion, a.public_details AS publicDetails, a.type, a.status, a.store_id AS storeId,
  site.name AS storeName, ${storePublicId('site.public_number')} AS storePublicId, a.site_address AS siteAddress, a.phone, a.reference_no AS reference, a.notes, a.reason,
  a.submitted_at AS submittedAt, a.expires_at AS expiresAt, (${usableSite}) AS available,
  (SELECT COUNT(*) FROM h5_institution_proofs proof WHERE proof.application_id=a.id) AS proofCount`

institutionsRouter.use('/subjects', publisherProfiles)
institutionsRouter.use('/qualifications', accountQualifications)
institutionsRouter.use('/items/:id/adoption', adoptionsRouter)
institutionsRouter.get(['/mine', '/workspace'], requireAuth, async (req, res) => {
  res.json({
    items: await rows(
      `SELECT ${appFields} ${applicationFrom} WHERE org.owner_user_id=? ORDER BY a.submitted_at DESC,a.id`,
      [req.user.id]
    ),
  })
})

institutionsRouter.post('/applications', requireAuth, submitQualification)

// Serialize qualification changes and new publications on the same store row.
async function lockApplicationStore(conn: PoolConnection, id: string, ownerId?: string) {
  const [[application]] = await conn.execute<RowDataPacket[]>(
    `SELECT site.id AS storeId, a.type FROM h5_store_qualifications a
     JOIN h5_store_subject_links org ON org.id=a.institution_id
     JOIN h5_stores site ON site.id=a.store_id AND site.owner_user_id=org.owner_user_id
     WHERE a.id=? AND (? IS NULL OR site.owner_user_id=?) FOR UPDATE OF site`,
    [id, ownerId ?? null, ownerId ?? null],
  )
  if (!application) throw new HttpError(409, '申请状态或经营地点已变化，请刷新后核对')
  return application
}

institutionsRouter.post('/applications/:id/withdraw', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  await transaction(async conn => {
    const { storeId, type } = await lockApplicationStore(conn, id, req.user.id)
    const [result] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_store_qualifications SET status='withdrawn'
       WHERE id=? AND store_id=? AND status IN ('pending','approved')`,
      [id, storeId],
    )
    if (!result.affectedRows) throw new HttpError(409, '申请状态已变更，请刷新')
    await refreshStoreGrants(conn, storeId)
    await logStoreEvent(conn, { storeId, operatorId: req.user.id, action: '撤回资质', type })
  })
  res.json({ ok: true })
})

institutionReviewRouter.get('/', async (req, res) => {
  const { status, type, page } = z
    .object({
      status: z.enum(['pending', 'approved', 'rejected', 'revoked', 'withdrawn']).optional(),
      type: typeInput.optional(),
      page: z.coerce.number().int().min(1).max(10000).default(1),
    })
    .parse(req.query)
  const items = await rows(
    `SELECT ${appFields},u.display_name AS applicant,u.public_number AS applicantNumber,${publicAddress} AS currentAddress ${applicationFrom}
    JOIN users u ON u.id=COALESCE(a.applicant_user_id,org.owner_user_id) WHERE (? IS NULL OR a.status=?) AND (? IS NULL OR a.type=?)
    ORDER BY a.submitted_at DESC,a.id LIMIT 21 OFFSET ?`,
    [status ?? null, status ?? null, type ?? null, type ?? null, (page - 1) * 20]
  )
  res.json({ items: items.slice(0, 20).map(({applicantNumber,...item}) => ({
    ...item, applicantPublicId: publicUserId(applicantNumber),
  })), hasMore: items.length > 20 })
})

institutionReviewRouter.get('/:id/proofs/:position', async (req, res) => {
  const [proof] = await rows<{ image: Buffer }>(
    'SELECT image FROM h5_institution_proofs WHERE application_id=? AND position=?',
    [uuid.parse(req.params.id), postImagePosition.parse(req.params.position)]
  )
  if (!proof) throw new HttpError(404, '材料不存在')
  res.set('Cache-Control', 'private, no-store').type('webp').send(proof.image)
})

institutionReviewRouter.patch('/:id', async (req, res) => {
  const { status, reason, expiresAt } = z
    .object({
      status: z.enum(['approved', 'rejected', 'revoked']),
      reason: z.string().trim().max(400).default(''),
      expiresAt: z.string().datetime().or(z.literal('')).nullish(),
    })
    .strict()
    .parse(req.body)
  if (status !== 'approved' && !reason) throw new HttpError(400, '请填写原因，便于申请人查看')
  if (status !== 'approved' && expiresAt) throw new HttpError(400, '仅审核通过时可设置有效期')
  const expiry = expiresAt ? new Date(expiresAt) : null
  const id = uuid.parse(req.params.id)
  await transaction(async conn => {
    const { storeId, type } = await lockApplicationStore(conn, id)
    if (expiry && !(expiry.getTime() > Date.now())) throw new HttpError(400, '有效期须晚于当前时间')
    const [result] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_store_qualifications a JOIN h5_store_subject_links org ON org.id=a.institution_id
      LEFT JOIN h5_stores site ON site.id=a.store_id SET a.status=?,a.reason=?,a.reviewed_by=?,a.reviewed_at=UTC_TIMESTAMP(3)
      ${status === 'approved' ? ',a.expires_at=?' : ''}
      WHERE a.id=? AND a.store_id=? AND a.status=? ${status === 'approved' ? 'AND ' + usableLocation : ''}`,
      [status, reason, req.user.id, ...(status === 'approved' ? [expiry] : []), id, storeId, status === 'revoked' ? 'approved' : 'pending'])
    if (!result.affectedRows) throw new HttpError(409, '申请状态或经营地点已变化，请刷新后核对')
    await refreshStoreGrants(conn, storeId)
    const action = { approved: '通过资质', rejected: '驳回资质', revoked: '撤销资质' }[status]
    await logStoreEvent(conn, { storeId, operatorId: req.user.id, action, type, reason })
  })
  res.json({ ok: true })
})

export const submitPublication: RequestHandler = async (req, res) => {
  const qualificationId = uuid.optional().parse(req.params.id)
  const input = z
    .object({
      storeId: uuid.optional(),
      type: contentInput,
      adoption: adoptionInfoInput.optional(),
      title: z.string().trim().min(1, '请填写标题').max(120),
      requestKey: z.string().regex(/^[a-zA-Z0-9-]{16,64}$/),
      description: z.string().trim().min(1, '请填写详情').max(5000),
      venue: z.string().trim().max(160).default(''),
      location: coordinatesInput.optional(),
      startsAt: z.string().datetime().nullable().default(null),
      stock: z.number().int().min(0).max(100000).nullable().default(null),
      productCategory: z.enum(['food', 'toys', 'care', 'culture']).optional(),
      priceCents: z.number().int().positive().max(10000000).nullable().default(null),
      images: postImagesInput,
    })
    .strict()
    .parse(req.body)
  if (input.adoption && input.type !== 'adoption') throw new HttpError(400, '仅领养帖可填写待领养宠物资料')
  const template = institutionContent[input.type]
  const enrollment = template.kind === 'enrollment'
  const product = template.kind === 'product'
  if (
    product &&
    (!input.priceCents || input.stock === null || !input.productCategory || !input.images.length)
  )
    throw new HttpError(400, '商品请填写分类、价格、库存并上传主图')
  if (!product && input.productCategory) throw new HttpError(400, '仅商品可以设置商品分类')
  if (enrollment && input.stock === 0) throw new HttpError(400, '活动名额至少为 1')
  if ((!enrollment && input.startsAt) || (!enrollment && !product && input.stock !== null))
    throw new HttpError(400, '该类型无需设置报名名额或时间')
  if (template.module === 'charity' && input.priceCents) throw new HttpError(400, '公益项目不设置收费')
  const images = await Promise.all(input.images.map(readPostImage))
  const itemId = await transaction(async (conn) => {
    const storeId = await lockPublicationStore(conn, req.user.id, { storeId: input.storeId, qualificationId })
    const [[previous]] = await conn.execute<RowDataPacket[]>(
      `SELECT id,institution_content AS type FROM h5_catalog_items
      WHERE store_id=? AND institution_request_key=? FOR SHARE`,
      [storeId, input.requestKey]
    )
    if (previous) {
      if (previous.type !== input.type) throw new HttpError(409, '此次提交已用于另一种内容，请重新发布')
      return previous.id as string
    }
    if (enrollment && (!input.startsAt || Date.parse(input.startsAt) <= Date.now()))
      throw new HttpError(400, '请选择未来的开课或活动时间')
    const grant = await resolvePublication(conn, req.user.id, input.type, { storeId })
    if ((template.module === 'medical' || input.type === 'hospice') && (input.venue || input.location))
      throw new HttpError(400, '诊疗项目使用资质审核通过的地址')
    const [[site]] = await conn.execute<RowDataPacket[]>('SELECT name FROM h5_stores WHERE id=? FOR SHARE', [storeId])
    const point = input.location ? mapPointToWgs84(input.location) : undefined
    const district = point && districtForPoint(point.latitude, point.longitude)
    const id = await createCatalogItem(
      {
        module: template.module,
        category: input.productCategory ?? template.category,
        kind: template.kind,
        title: input.title,
        description: input.description,
        provider: site.name,
        storeId,
        publisherId: req.user.id,
        area: district?.id ?? null,
        venue: input.venue || null,
        startsAt: input.startsAt,
        closesAt: null,
        stock: input.stock,
        priceCents: input.priceCents,
        externalUrl: null,
        published: true,
      },
      conn
    )
    await conn.execute(
      `UPDATE h5_catalog_items SET institution_application_id=?,original_qualification_id=?,institution_content=?,institution_request_key=?,
      institution_latitude=?,institution_longitude=? WHERE id=?`,
      [grant.qualificationId, grant.qualificationId, input.type, input.requestKey, point?.latitude ?? null, point?.longitude ?? null, id]
    )
    if (input.adoption) {
      const { petName, petType, city, requirements } = input.adoption
      await conn.execute('INSERT INTO h5_adoption_cases (item_id,pet_name,pet_type,city,requirements) VALUES (?,?,?,?,?)',
        [id,petName,petType,city,requirements])
    }
    if (product)
      await conn.execute('INSERT INTO h5_product_covers (item_id,image) VALUES (?,?)', [id, images[0]])
    for (const [index, image] of images.entries()) {
      await conn.execute(
        'INSERT INTO h5_institution_content_images (item_id,position,image) VALUES (?,?,?)',
        [id, index + 1, image]
      )
    }
    await submitCatalog(conn,id,req.user.id,images.length>0)
    return id
  })
  res.status(201).json({ id: itemId, module: template.module,reviewStatus:await reviewStatus('catalog',itemId) })
}

institutionsRouter.post('/applications/:id/publications', requireAuth, submitPublication)

institutionsRouter.get('/items/:id/images/:position', async (req, res) => {
  const [photo] = await rows<{ image: Buffer }>(
    `SELECT photo.image FROM h5_catalog_items i ${catalogStore}
    JOIN h5_institution_content_images photo ON photo.item_id=i.id WHERE i.id=? AND photo.position=? AND ${catalogVisible}`,
    [uuid.parse(req.params.id), postImagePosition.parse(req.params.position)]
  )
  if (!photo) throw new HttpError(404, '配图不存在或内容已下架')
  res.type('webp').send(photo.image)
})

institutionsRouter.get('/:id', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const qualifications = await rows(
    `SELECT a.id,${publicName} AS name, a.type,a.store_id AS storeId,site.name AS storeName,${publicAddress} AS address,site.phone,
      a.public_details AS publicDetails,site.bio,site.phone AS contactPhone,${publicLogoVersion} AS avatarVersion
    ${applicationFrom} WHERE (org.id=? OR a.store_id=(SELECT store_id FROM h5_store_aliases WHERE kind='org' AND old_id=?)) AND ${approvedApplication} ORDER BY a.submitted_at,a.id`,
    [id,id]
  )
  if (!qualifications.length) throw new HttpError(404, '机构暂无有效认证')
  const first = qualifications[0]
  const sameSite = first.storeId && qualifications.every((q) => q.storeId === first.storeId)
  res.json({
    institution: {
      id,
      name: first.name,
      homeStoreId: sameSite ? first.storeId : null,
      bio: first.bio,
      phone: first.phone,
      avatarVersion: first.avatarVersion,
      qualifications,
    },
  })
})
