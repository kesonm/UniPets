import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import {
  institutionContent,
  institutionPermissions,
  isQualification,
  qualifications,
  legacySplits,
  isClinical,
  type QualificationType,
  type LegacyType,
  type ContentType,
  type InstitutionType,
} from '../../shared/institutions.mjs'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { requireAuth } from './auth.js'
import { catalogStore, catalogVisible, createCatalogItem } from './catalog.js'
import { db, rows, transaction } from './db.js'
import { coordinatesInput, districtForPoint } from './districts.js'
import { HttpError } from './errors.js'
import { applicationFrom, approvedApplication, usableSite } from './institution-access.js'
import { ownedSite, resolveSubject } from './publisher-subject.js'
import { publisherProfiles } from './publisher-profiles.js'
import { mapPointToWgs84 } from './map-coordinates.js'
import { postImagePosition, postImagesInput, readPostImage } from './post-images.js'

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
const appFields = `a.id, org.id AS institutionId, COALESCE(a.registered_name,org.name) AS name, COALESCE(site.name,org.display_name,org.name) AS subjectName, a.public_details AS publicDetails, a.source_application_id AS sourceId, a.type, a.status, a.store_id AS storeId,
  site.name AS storeName, a.site_address AS siteAddress, a.phone, a.reference_no AS reference, a.notes, a.reason,
  a.submitted_at AS submittedAt, (${usableSite}) AS available,
  (SELECT COUNT(*) FROM h5_institution_proofs proof WHERE proof.application_id=a.id) AS proofCount`

institutionsRouter.use('/subjects', publisherProfiles)
institutionsRouter.get(['/mine', '/workspace'], requireAuth, async (req, res) => {
  res.json({
    items: await rows(
      `SELECT ${appFields} ${applicationFrom} WHERE org.owner_user_id=?
      ${req.path === '/mine' ? "AND a.type IN ('merchant','hospital','school','charity','rescue')" : ''} ORDER BY a.submitted_at DESC,a.id`,
      [req.user.id]
    ),
  })
})

institutionsRouter.post('/applications', requireAuth, async (req, res) => {
  const input = z
    .object({
      name: z.string().trim().min(2, '请填写机构全称').max(120),
      type: typeInput,
      institutionId: uuid.optional(),
      storeId: uuid.nullable(),
      phone: z.string().trim().max(40).refine(servicePhone, '请填写机构联系电话'),
      reference: z.string().trim().max(120),
      notes: z.string().trim().max(800),
      proofs: postImagesInput,
    })
    .strict()
    .parse(req.body)
  if (!input.proofs.length) throw new HttpError(400, '请上传机构证明材料')
  if (qualifications[input.type].site && !input.storeId) throw new HttpError(400, '请选择已绑定的经营地点')
  if ((isClinical(input.type) || input.type === 'charity') && !input.reference)
    throw new HttpError(400, '请填写对应的证照编号')
  const proofs = await Promise.all(input.proofs.map(readPostImage))
  const id = randomUUID()
  try {
    await transaction(async (conn) => {
      const site = input.storeId ? await ownedSite(conn, req.user.id, input.storeId) : undefined
      const org = await resolveSubject(conn, req.user.id, site, input.name, input.institutionId)
      await conn.execute(
        `INSERT INTO h5_institution_applications
        (id,institution_id,registered_name,type,store_id,site_address,site_latitude,site_longitude,phone,reference_no,notes,submitted_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
        [
          id,
          org,
          input.name,
          input.type,
          input.storeId,
          site?.address ?? null,
          site?.latitude ?? null,
          site?.longitude ?? null,
          input.phone,
          input.reference,
          input.notes,
        ]
      )
      for (const [index, image] of proofs.entries()) {
        await conn.execute(
          'INSERT INTO h5_institution_proofs (application_id,position,image) VALUES (?,?,?)',
          [id, index + 1, image]
        )
      }
    })
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY')
      throw new HttpError(409, '该类型已有申请或认证，请查看申请记录')
    throw error
  }
  res.status(201).json({ id })
})

institutionsRouter.post('/applications/:id/split', requireAuth, async (req, res) => {
  const source = uuid.parse(req.params.id)
  const { types } = z
    .object({ types: z.array(typeInput).min(1).max(2) })
    .strict()
    .parse(req.body)
  if (new Set(types).size !== types.length) throw new HttpError(400, '请选择不同的资质')
  try {
    const ids = await transaction(async (conn) => {
      const [[old]] = await conn.execute<RowDataPacket[]>(
        `SELECT a.type,a.status,a.store_id AS storeId,org.name,a.institution_id AS orgId,
          (SELECT COUNT(*) FROM h5_institution_proofs p WHERE p.application_id=a.id) AS proofs
         ${applicationFrom} WHERE a.id=? AND org.owner_user_id=? FOR UPDATE`,
        [source, req.user.id]
      )
      if (!old || !Object.hasOwn(legacySplits, old.type)) throw new HttpError(404, '未找到可拆分的旧申请')
      if (!old.proofs || types.some((type) => !legacySplits[old.type as LegacyType].includes(type)))
        throw new HttpError(400, '所选资质与原申请材料不匹配')
      const [children] = await conn.execute<RowDataPacket[]>(
        'SELECT id,type FROM h5_institution_applications WHERE source_application_id=?',
        [source]
      )
      if (!['pending', 'approved'].includes(old.status) && !(old.status === 'withdrawn' && children.length))
        throw new HttpError(409, '请按新的资质要求重新申请')
      const site = old.storeId ? await ownedSite(conn, req.user.id, old.storeId) : undefined
      const org = await resolveSubject(conn, req.user.id, site, old.name, site ? undefined : old.orgId)
      const ids: string[] = []
      for (const type of types) {
        const previous = children.find((row) => row.type === type)
        if (previous) {
          ids.push(previous.id)
          continue
        }
        const id = randomUUID()
        await conn.execute(
          `INSERT INTO h5_institution_applications
           (id,institution_id,type,source_application_id,registered_name,store_id,site_address,site_latitude,site_longitude,phone,reference_no,notes)
           SELECT ?,?,?,a.id,COALESCE(a.registered_name,org.name),a.store_id,a.site_address,a.site_latitude,a.site_longitude,a.phone,a.reference_no,a.notes
           FROM h5_institution_applications a JOIN h5_institutions org ON org.id=a.institution_id WHERE a.id=?`,
          [id, org, type, source]
        )
        await conn.execute(
          `INSERT INTO h5_institution_proofs (application_id,position,image)
          SELECT ?,position,image FROM h5_institution_proofs WHERE application_id=?`,
          [id, source]
        )
        ids.push(id)
      }
      if (old.status === 'pending')
        await conn.execute(
          "UPDATE h5_institution_applications SET status='withdrawn',reason='申请人已选择独立资质，材料已转入新申请' WHERE id=?",
          [source]
        )
      return ids
    })
    res.json({ ids })
  } catch (e) {
    if ((e as { code?: string }).code === 'ER_DUP_ENTRY')
      throw new HttpError(409, '该主体已有该项申请或认证，请查看资质记录')
    throw e
  }
})

institutionsRouter.post('/applications/:id/withdraw', requireAuth, async (req, res) => {
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE h5_institution_applications a JOIN h5_institutions org ON org.id=a.institution_id
    SET a.status='withdrawn' WHERE a.id=? AND org.owner_user_id=? AND a.status IN ('pending','approved')`,
    [uuid.parse(req.params.id), req.user.id]
  )
  if (!result.affectedRows) throw new HttpError(409, '申请状态已变更，请刷新')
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
    `SELECT ${appFields},u.display_name AS applicant,site.address AS currentAddress ${applicationFrom}
    JOIN users u ON u.id=org.owner_user_id WHERE (? IS NULL OR a.status=?) AND (? IS NULL OR a.type=?)
    ORDER BY a.submitted_at DESC,a.id LIMIT 21 OFFSET ?`,
    [status ?? null, status ?? null, type ?? null, type ?? null, (page - 1) * 20]
  )
  res.json({ items: items.slice(0, 20), hasMore: items.length > 20 })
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
  const { status, reason } = z
    .object({
      status: z.enum(['approved', 'rejected', 'revoked']),
      reason: z.string().trim().max(400).default(''),
    })
    .strict()
    .parse(req.body)
  if (status !== 'approved' && !reason) throw new HttpError(400, '请填写原因，便于申请人查看')
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE h5_institution_applications a JOIN h5_institutions org ON org.id=a.institution_id
    LEFT JOIN h5_stores site ON site.id=a.store_id SET a.status=?,a.reason=?,a.reviewed_by=?,a.reviewed_at=UTC_TIMESTAMP(3)
    WHERE a.id=? AND a.status=? ${status === 'revoked' ? '' : "AND a.type NOT IN ('merchant','hospital','school')"} ${status === 'approved' ? 'AND ' + usableSite : ''}`,
    [status, reason, req.user.id, uuid.parse(req.params.id), status === 'revoked' ? 'approved' : 'pending']
  )
  if (!result.affectedRows) throw new HttpError(409, '申请状态或经营地点已变化，请刷新后核对')
  res.json({ ok: true })
})

institutionsRouter.post('/applications/:id/publications', requireAuth, async (req, res) => {
  const applicationId = uuid.parse(req.params.id)
  const input = z
    .object({
      type: contentInput,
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
  const template = institutionContent[input.type]
  const enrollment = template.kind === 'enrollment'
  const product = template.kind === 'product'
  if (enrollment && (!input.startsAt || Date.parse(input.startsAt) <= Date.now()))
    throw new HttpError(400, '请选择未来的开课或活动时间')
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
    const [[application]] = await conn.execute<RowDataPacket[]>(
      `SELECT a.type,a.store_id AS storeId,COALESCE(site.name,org.display_name,org.name) AS name ${applicationFrom}
      WHERE a.id=? AND org.owner_user_id=? AND ${approvedApplication} FOR UPDATE`,
      [applicationId, req.user.id]
    )
    if (
      !application ||
      !isQualification(application.type) ||
      !institutionPermissions[application.type].includes(input.type)
    )
      throw new HttpError(403, '该机构未取得此项发布权限')
    const [[previous]] = await conn.execute<RowDataPacket[]>(
      `SELECT id,institution_content AS type FROM h5_catalog_items
      WHERE institution_application_id=? AND institution_request_key=? FOR SHARE`,
      [applicationId, input.requestKey]
    )
    if (previous) {
      if (previous.type !== input.type) throw new HttpError(409, '此次提交已用于另一种内容，请重新发布')
      return previous.id as string
    }
    if (isClinical(application.type) && (input.venue || input.location))
      throw new HttpError(400, '诊疗项目使用已认证门店的地址')
    const point = input.location && mapPointToWgs84(input.location)
    const district = point && districtForPoint(point.latitude, point.longitude)
    const id = await createCatalogItem(
      {
        module: template.module,
        category: input.productCategory ?? template.category,
        kind: template.kind,
        title: input.title,
        description: input.description,
        provider: application.name,
        storeId: application.storeId,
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
      `UPDATE h5_catalog_items SET institution_application_id=?,institution_content=?,institution_request_key=?,
      institution_latitude=?,institution_longitude=? WHERE id=?`,
      [applicationId, input.type, input.requestKey, point?.latitude ?? null, point?.longitude ?? null, id]
    )
    if (product)
      await conn.execute('INSERT INTO h5_product_covers (item_id,image) VALUES (?,?)', [id, images[0]])
    for (const [index, image] of images.entries()) {
      await conn.execute(
        'INSERT INTO h5_institution_content_images (item_id,position,image) VALUES (?,?,?)',
        [id, index + 1, image]
      )
    }
    return id
  })
  res.status(201).json({ id: itemId, module: template.module })
})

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
    `SELECT COALESCE(site.name,org.display_name,org.name) AS name, a.type,a.store_id AS storeId,site.name AS storeName,site.address,a.phone,
      a.public_details AS publicDetails,org.bio,org.contact_phone AS contactPhone,org.avatar_version AS avatarVersion
    ${applicationFrom} WHERE org.id=? AND ${approvedApplication} ORDER BY a.submitted_at,a.id`,
    [id]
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
      phone: first.contactPhone || first.phone,
      avatarVersion: first.avatarVersion,
      qualifications,
    },
  })
})
