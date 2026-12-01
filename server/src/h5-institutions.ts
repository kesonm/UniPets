import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import {
  institutionContent,
  institutionPermissions,
  isQualification,
  isClinical,
  type QualificationType,
  type ContentType,
} from '../../shared/institutions.mjs'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { publicUserId, requireAuth } from './auth.js'
import { catalogStore, catalogVisible, createCatalogItem } from './catalog.js'
import { db, rows, transaction } from './db.js'
import { coordinatesInput, districtForPoint } from './districts.js'
import { HttpError } from './errors.js'
import { applicationFrom, approvedApplication, usableSite } from './institution-access.js'
import { ownedSite, resolveSubject } from './publisher-subject.js'
import { accountQualifications, lockQualificationOwner, prepareCommercialSite } from './account-qualifications.js'
import { publisherProfiles } from './publisher-profiles.js'
import { publicAddress, publicLatitude, publicLogoVersion, publicLongitude, publicName } from './qualification-profile.js'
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
  site.name AS storeName, a.site_address AS siteAddress, a.phone, a.reference_no AS reference, a.notes, a.reason,
  a.submitted_at AS submittedAt, (${usableSite}) AS available,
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

institutionsRouter.post('/applications', requireAuth, async (req, res) => {
  const input = z
    .object({
      name: z.string().trim().min(2, '请填写机构全称').max(120),
      type: typeInput,
      institutionId: uuid.optional(),
      storeId: z.string({
        required_error: '请在「我的」选择资质类型',
        invalid_type_error: '请在「我的」选择资质类型',
      }).uuid('请选择已绑定的门店'),
      phone: z.string().trim().max(40).refine(servicePhone, '请填写机构联系电话'),
      reference: z.string().trim().max(120),
      notes: z.string().trim().max(800),
      proofs: postImagesInput,
    })
    .strict()
    .parse(req.body)
  if (!input.proofs.length) throw new HttpError(400, '请上传机构证明材料')
  if ((isClinical(input.type) || input.type === 'charity') && !input.reference)
    throw new HttpError(400, '请填写对应的证照编号')
  const proofs = await Promise.all(input.proofs.map(readPostImage))
  const id = randomUUID()
  try {
    await transaction(async (conn) => {
      await lockQualificationOwner(conn, req.user.id)
      const [[direct]] = await conn.execute<RowDataPacket[]>(
        `SELECT a.id ${applicationFrom} WHERE org.owner_user_id=? AND a.type=?
         AND a.status IN ('pending','approved') LIMIT 1 FOR UPDATE`, [req.user.id,input.type])
      if (direct) throw new HttpError(409,'这项资质已申请，请在「我的」查看')
      const site = await ownedSite(conn, req.user.id, input.storeId)
      const [[assigned]] = await conn.execute<RowDataPacket[]>('SELECT account_type FROM h5_institutions WHERE site_key=? AND owner_user_id=?', [site.id,req.user.id])
      if (assigned?.account_type && assigned.account_type !== input.type) throw new HttpError(400,'请从「我的」选择对应资质')
      const org = await resolveSubject(conn, req.user.id, site, input.name, input.institutionId)
      await conn.execute(
        `INSERT INTO h5_institution_applications
        (id,institution_id,applicant_user_id,registered_name,type,store_id,site_address,site_latitude,site_longitude,phone,reference_no,notes,submitted_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
        [
          id,
          org,
          req.user.id,
          input.name,
          input.type,
          input.storeId,
          site.address,
          site.latitude,
          site.longitude,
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
  const { status, reason } = z
    .object({
      status: z.enum(['approved', 'rejected', 'revoked']),
      reason: z.string().trim().max(400).default(''),
    })
    .strict()
    .parse(req.body)
  if (status !== 'approved' && !reason) throw new HttpError(400, '请填写原因，便于申请人查看')
  const id = uuid.parse(req.params.id)
  await transaction(async conn => {
    if (status === 'approved') await prepareCommercialSite(conn, id)
    const [result] = await conn.execute<ResultSetHeader>(
      `UPDATE h5_institution_applications a JOIN h5_institutions org ON org.id=a.institution_id
      LEFT JOIN h5_stores site ON site.id=a.store_id SET a.status=?,a.reason=?,a.reviewed_by=?,a.reviewed_at=UTC_TIMESTAMP(3)
      WHERE a.id=? AND a.status=? ${status === 'approved' ? 'AND ' + usableSite : ''}`,
      [status, reason, req.user.id, id, status === 'revoked' ? 'approved' : 'pending'])
    if (!result.affectedRows) throw new HttpError(409, '申请状态或经营地点已变化，请刷新后核对')
  })
  res.json({ ok: true })
})

institutionsRouter.post('/applications/:id/publications', requireAuth, async (req, res) => {
  const applicationId = uuid.parse(req.params.id)
  const input = z
    .object({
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
      `SELECT a.type,a.store_id AS storeId,${publicName} AS name,
        IF(a.type IN ('petHospital','petClinic'),a.site_address,${publicAddress}) AS address,
        IF(a.type IN ('petHospital','petClinic'),a.site_latitude,${publicLatitude}) AS latitude,
        IF(a.type IN ('petHospital','petClinic'),a.site_longitude,${publicLongitude}) AS longitude ${applicationFrom}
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
      throw new HttpError(400, '诊疗项目使用资质审核通过的地址')
    const point = input.location ? mapPointToWgs84(input.location)
      : !application.storeId && application.latitude != null && application.longitude != null
        ? {latitude:Number(application.latitude),longitude:Number(application.longitude)} : undefined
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
        venue: input.venue || (!application.storeId ? application.address : null),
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
    `SELECT a.id,${publicName} AS name, a.type,a.store_id AS storeId,site.name AS storeName,${publicAddress} AS address,a.phone,
      a.public_details AS publicDetails,org.bio,org.contact_phone AS contactPhone,${publicLogoVersion} AS avatarVersion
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
