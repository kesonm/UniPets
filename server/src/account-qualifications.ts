import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { isClinical, isQualification, qualifications } from '../../shared/institutions.mjs'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { requireAuth } from './auth.js'
import { db, rows, transaction } from './db.js'
import { coordinatesInput, districtForPoint, serviceCityInput } from './districts.js'
import { HttpError } from './errors.js'
import { retailRegistrationKey } from './h5-store-binding.js'
import { applicationFrom, approvedApplication } from './institution-access.js'
import { mapPointToWgs84 } from './map-coordinates.js'
import { postImagesInput, readPostImage } from './post-images.js'

export const accountQualifications = Router()
const uuid = z.string().uuid()
const applicationInput = z.object({
  name: z.string().trim().min(2, '请填写证照上的机构全称').max(120),
  phone: z.string().trim().max(40).refine(servicePhone, '请填写机构联系电话'),
  reference: z.string().trim().max(120),
  notes: z.string().trim().max(800),
  address: z.string().trim().max(160).default(''),
  location: coordinatesInput.optional(),
  cityCode: serviceCityInput.optional(),
  proofs: postImagesInput,
}).strict()

export async function lockQualificationOwner(conn: PoolConnection, owner: string) {
  await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [owner])
}

async function ownedRetailSite(conn: Pick<PoolConnection, 'execute'>, userId: string) {
  const [[site]] = await conn.execute<RowDataPacket[]>(`SELECT s.id,s.name,s.phone,s.address,s.enabled FROM h5_stores s
    WHERE s.owner_user_id=? AND NOT EXISTS (SELECT 1 FROM h5_institutions org
      WHERE org.site_key=s.id AND org.account_type='serviceAgency') ORDER BY s.created_at,s.id LIMIT 1`,[userId])
  return site
}

accountQualifications.get('/retail/mine', requireAuth, async (req,res) => {
  res.json({store: await ownedRetailSite(db,req.user.id) ?? null})
})

accountQualifications.post('/:type/applications', requireAuth, async (req, res) => {
  const type = String(req.params.type)
  if (!isQualification(type)) throw new HttpError(400, '请选择有效的资质类型')
  const input = applicationInput.parse(req.body)
  if (!input.proofs.length) throw new HttpError(400, '请上传机构证明材料')
  if ((isClinical(type) || type === 'charity') && !input.reference) throw new HttpError(400, '请填写对应的证照编号')
  const point = input.location && mapPointToWgs84(input.location)
  const city = point && (districtForPoint(point.latitude, point.longitude)?.serviceCityCode || input.cityCode)
  const images = await Promise.all(input.proofs.map(readPostImage))
  const id = randomUUID(), owner = req.user.id
  try {
    await transaction(async conn => {
      await lockQualificationOwner(conn, owner)
      const [[active]] = await conn.execute<RowDataPacket[]>(
        `SELECT a.id ${applicationFrom} WHERE org.owner_user_id=? AND a.type=? AND a.status IN ('approved','pending') LIMIT 1 FOR UPDATE`,
        [owner, type])
      if (active) throw new HttpError(409, '这项资质已申请，请查看当前进度')
      const [[previous]] = await conn.execute<RowDataPacket[]>('SELECT id,site_key FROM h5_institutions WHERE owner_user_id=? AND account_type=?', [owner,type])
      let siteId: string | null = previous?.site_key ?? null
      let orgId = previous?.id as string | undefined
      if (type === 'petStore' && !siteId) {
        const retail = await ownedRetailSite(conn,owner)
        siteId = retail?.id ?? null
      }
      const [[site]] = await conn.execute<RowDataPacket[]>('SELECT * FROM h5_stores WHERE id=? AND owner_user_id=? AND enabled=TRUE FOR SHARE',[siteId,owner])
      if (siteId && !site) throw new HttpError(409, '经营地点已变更或停用，请先核对资料')
      const keepAddress = site && type === 'petStore'
      if (!keepAddress && qualifications[type].site && (!input.address || !point)) throw new HttpError(400, '请填写并定位该机构的经营地址')
      if (!keepAddress && (type === 'serviceAgency' || type === 'petStore') && !city) throw new HttpError(400, '请补选经营地点所在城市')
      if (site && !orgId) {
        const [[existing]] = await conn.execute<RowDataPacket[]>('SELECT id FROM h5_institutions WHERE owner_user_id=? AND site_key=?', [owner, siteId])
        orgId = existing?.id
      }
      if (!orgId) {
        orgId = randomUUID()
        await conn.execute('INSERT INTO h5_institutions(id,owner_user_id,site_key,name,account_type) VALUES (?,?,?,?,?)',
          [orgId, owner, siteId, input.name, type])
      }
      await conn.execute(`INSERT INTO h5_institution_applications
        (id,institution_id,type,registered_name,phone,reference_no,notes,store_id,site_address,site_latitude,site_longitude,site_city_code)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [id,orgId,type,input.name,input.phone,input.reference,input.notes,siteId,
        keepAddress ? site.address : input.address || null, keepAddress ? site.latitude : point?.latitude ?? null,
        keepAddress ? site.longitude : point?.longitude ?? null, keepAddress ? site.city_code : city ?? null])
      for (const [i, image] of images.entries()) await conn.execute(
        'INSERT INTO h5_institution_proofs(application_id,position,image) VALUES (?,?,?)',[id,i+1,image])
    })
  } catch (e) {
    if ((e as {code?:string}).code === 'ER_DUP_ENTRY') throw new HttpError(409,'这项资质已申请，请查看当前进度')
    throw e
  }
  res.status(201).json({id})
})

// Goods and nearby service posts use existing fulfilment, geosearch and contact APIs.
// Give each independently approved business its own location in the approval transaction.
export async function prepareCommercialSite(conn: PoolConnection, id: string) {
  const [[a]] = await conn.execute<RowDataPacket[]>(`SELECT a.type,a.registered_name,a.store_id,a.site_address,a.site_city_code,
      a.site_latitude,a.site_longitude,a.phone,org.id AS orgId,org.owner_user_id AS owner
    FROM h5_institution_applications a JOIN h5_institutions org ON org.id=a.institution_id
    WHERE a.id=? AND a.status='pending' AND a.type IN ('petStore','serviceAgency')
      AND org.account_type=a.type AND (a.store_id IS NULL OR (a.type='serviceAgency' AND a.store_id=org.site_key)) FOR UPDATE`, [id])
  if (!a) return
  const area = districtForPoint(Number(a.site_latitude),Number(a.site_longitude))
  if (a.store_id) {
    await conn.execute(`UPDATE h5_stores SET name=?,phone=?,address=?,city_code=?,district_code=?,latitude=?,longitude=?
      WHERE id=? AND owner_user_id=? AND enabled=TRUE`,
      [a.registered_name,a.phone,a.site_address,a.site_city_code,area?.id ?? null,a.site_latitude,a.site_longitude,a.store_id,a.owner])
    return
  }
  const siteId = randomUUID()
  const key = a.type === 'petStore' ? retailRegistrationKey(a.site_city_code,a.registered_name,a.site_address) : null
  try {
    await conn.execute(`INSERT INTO h5_stores(id,owner_user_id,name,address,phone,city_code,district_code,latitude,longitude,registration_key)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,[siteId,a.owner,a.registered_name,a.site_address,a.phone,a.site_city_code,area?.id ?? null,a.site_latitude,a.site_longitude,key])
  } catch (error) {
    if ((error as {code?:string}).code === 'ER_DUP_ENTRY') throw new HttpError(409,'该名称和地址已有宠物门店，请核对申请资料')
    throw error
  }
  await conn.execute('UPDATE h5_institutions SET site_key=? WHERE id=?', [siteId,a.orgId])
  await conn.execute('UPDATE h5_institution_applications SET store_id=? WHERE id=?',[siteId,id])
}

accountQualifications.get('/:id', async (req,res) => {
  const [profile] = await rows(`SELECT a.id,a.type,COALESCE(a.registered_name,org.name) AS name,a.public_details AS publicDetails,
    a.phone,a.store_id AS storeId,COALESCE(a.site_address,site.address) AS address
    ${applicationFrom} WHERE a.id=? AND ${approvedApplication}`,[uuid.parse(req.params.id)])
  if (!profile) throw new HttpError(404,'该资质主页暂不可用')
  res.json({profile})
})

accountQualifications.put('/:id/details', requireAuth, async (req,res) => {
  const {publicDetails} = z.object({publicDetails:z.string().trim().max(800)}).strict().parse(req.body)
  const [result] = await db.execute<ResultSetHeader>(`UPDATE h5_institution_applications a
    JOIN h5_institutions org ON org.id=a.institution_id LEFT JOIN h5_stores site ON site.id=a.store_id
    SET a.public_details=? WHERE a.id=? AND org.owner_user_id=? AND ${approvedApplication}`, [publicDetails,uuid.parse(req.params.id),req.user.id])
  if (!result.affectedRows) throw new HttpError(403, '该资质不可编辑')
  res.json({ok:true})
})
