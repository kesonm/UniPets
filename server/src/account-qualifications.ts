import { logStoreEvent } from './store-permissions.js'
import { randomUUID } from 'node:crypto'
import { Router, type RequestHandler } from 'express'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { isClinical, isQualification } from '../../shared/institutions.mjs'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { requireAuth } from './auth.js'
import { db, transaction } from './db.js'
import { coordinatesInput, serviceCityInput } from './districts.js'
import { HttpError } from './errors.js'
import { prepareStoreRecord, storeProfileInput } from './h5-store-binding.js'
import { resolveSubject } from './publisher-subject.js'
import { applicationFrom, approvedApplication } from './institution-access.js'
import { postImagesInput, readPostImage } from './post-images.js'
import { qualificationProfiles } from './qualification-profile.js'

export const accountQualifications = Router()
const uuid = z.string().uuid()
const applicationInput = z.object({
  name: z.string().trim().min(2, '请填写证照上的机构全称').max(120),
  phone: z.string().trim().max(40).refine(servicePhone, '请填写机构联系电话'),
  reference: z.string().trim().max(120).default(''),
  notes: z.string().trim().max(800).default(''),
  address: z.string().trim().max(160).default(''),
  location: coordinatesInput.optional(),
  cityCode: serviceCityInput.optional(),
  proofs: postImagesInput,
}).strict()

export async function lockQualificationOwner(conn: PoolConnection, owner: string) {
  await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [owner])
}

accountQualifications.get('/retail/mine', requireAuth, async (req,res) => {
  const [[store]] = await db.execute<RowDataPacket[]>('SELECT id,name,phone,address,enabled FROM h5_stores WHERE owner_user_id=?',[req.user.id])
  res.json({store:store ?? null})
})

export const submitQualification: RequestHandler = async (req, res) => {
  const type = String(req.params.type || req.body.type)
  if (!isQualification(type)) throw new HttpError(400, '请选择有效的资质类型')
  const input = applicationInput
    .extend({
      type: z.string().optional(),
      storeId: uuid.optional(),
      institutionId: uuid.optional(),
      storeProfile: storeProfileInput.optional(),
    })
    .parse(req.body)
  if (input.type && input.type !== type) throw new HttpError(400, '资质类型不一致')
  if (!input.proofs.length) throw new HttpError(400, '请上传资质证明材料')
  if ((isClinical(type) || type === 'charity') && !input.reference) throw new HttpError(400, '请填写对应的证照编号')
  const proofs = await Promise.all(input.proofs.map(readPostImage))
  const preparedStore = input.storeProfile ? await prepareStoreRecord(input.storeProfile) : null
  const owner = req.user.id
  const id = randomUUID()
  let createdStoreId: string | undefined
  try {
    await transaction(async (conn) => {
      await lockQualificationOwner(conn, owner)
      let [[site]] = await conn.execute<RowDataPacket[]>('SELECT * FROM h5_stores WHERE owner_user_id=? FOR UPDATE', [owner])
      if (!site) {
        if (!preparedStore) throw new HttpError(403, '请先填写门店资料并伴随任意一项资质一起申请')
        const newStoreId = randomUUID()
        await conn.execute(
          `INSERT INTO h5_stores(id,owner_user_id,name,address,phone,district_code,city_code,latitude,longitude,registration_key,logo_version,logo_image)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
          [newStoreId, owner, ...preparedStore.fields, preparedStore.logo?.version ?? null, preparedStore.logo?.image ?? null],
        )
        const [[created]] = await conn.execute<RowDataPacket[]>('SELECT * FROM h5_stores WHERE id=?', [newStoreId])
        site = created
        createdStoreId = newStoreId
      } else if (!site.enabled) {
        throw new HttpError(403, '当前门店已停用，暂不可申请资质')
      }
      if (input.storeId && input.storeId !== site.id) throw new HttpError(403, '申请门店不匹配')
      const org = await resolveSubject(conn, owner, site, site.name)
      if (input.institutionId && input.institutionId !== org) throw new HttpError(403, '申请主体与门店不一致')
      const [[active]] = await conn.execute<RowDataPacket[]>(
        "SELECT id FROM h5_store_qualifications WHERE store_id=? AND type=? AND status IN ('pending','approved') LIMIT 1 FOR UPDATE",
        [site.id, type],
      )
      if (active) throw new HttpError(409, '这项资质已申请，请查看当前进度')
      await conn.execute(
        `INSERT INTO h5_store_qualifications
         (id,institution_id,applicant_user_id,type,registered_name,phone,reference_no,notes,store_id,site_address,site_latitude,site_longitude,site_city_code)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, org, owner, type, input.name, input.phone, input.reference, input.notes, site.id, site.address, site.latitude, site.longitude, site.city_code],
      )
      await logStoreEvent(conn, { storeId: site.id, operatorId: owner, type, action: createdStoreId ? '开通门店并申请首项资质' : '申请资质' })
      for (const [i, proof] of proofs.entries()) {
        await conn.execute('INSERT INTO h5_institution_proofs(application_id,position,image) VALUES(?,?,?)', [id, i + 1, proof])
      }
    })
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw new HttpError(409, createdStoreId ? '同名同地址的门店已登记，请核对门店资料' : '这项资质已申请，请查看当前进度')
    }
    throw error
  }
  res.status(201).json({ id, storeId: createdStoreId })
}
accountQualifications.post('/:type/applications', requireAuth, submitQualification)

accountQualifications.use(qualificationProfiles)

accountQualifications.put('/:id/details', requireAuth, async (req,res) => {
  const {publicDetails} = z.object({publicDetails:z.string().trim().max(800)}).strict().parse(req.body)
  const [result] = await db.execute<ResultSetHeader>(`UPDATE h5_store_qualifications a
    JOIN h5_store_subject_links org ON org.id=a.institution_id LEFT JOIN h5_stores site ON site.id=a.store_id
    SET a.public_details=? WHERE a.id=? AND org.owner_user_id=? AND ${approvedApplication}`, [publicDetails,uuid.parse(req.params.id),req.user.id])
  if (!result.affectedRows) throw new HttpError(403, '该资质不可编辑')
  res.json({ok:true})
})
