import { refreshStoreGrants } from './store-permissions.js'
import { createHash, randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import sharp from 'sharp'
import { z } from 'zod'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { requireAuth } from './auth.js'
import { storePublicId } from './store-identity.js'
import { db, rows, transaction } from './db.js'
import { coordinatesInput, districtForPoint, serviceCityInput } from './districts.js'
import { HttpError } from './errors.js'
import { mapPointToWgs84, wgs84ToMapPoint } from './map-coordinates.js'

export const h5StoreBindingRouter = Router()
const route = '/catalog/stores'
const maxLogoBytes = 8 * 1024 * 1024
const logoImageInput = z.string().max(4 * Math.ceil(maxLogoBytes / 3) + 32, '请选择 8 MB 以内的门店 Logo')
export const storeProfileInput = z.object({
  name:z.string().trim().min(1,'请填写门店名称').max(120),
  address:z.string().trim().min(1,'请填写门店地址').max(160),
  phone:z.string().trim().max(40).refine(servicePhone,'请填写有效的联系电话'),
  location:coordinatesInput,
  cityCode:serviceCityInput.optional(),
  logoImage:logoImageInput.optional(),
}).strict()
const profileInput = storeProfileInput

export async function prepareStoreRecord(raw: z.infer<typeof storeProfileInput>) {
  const fields = storeProfile(raw)
  const logo = raw.logoImage ? await resizeStoreLogo(raw.logoImage) : null
  return { fields, logo }
}

async function resizeStoreLogo(dataUrl: string) {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
  if (!match) throw new HttpError(400, '请选择 JPG、PNG 或 WebP 格式的门店 Logo')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > maxLogoBytes) throw new HttpError(413, '请选择 8 MB 以内的门店 Logo')
  try {
    const source = sharp(bytes, { limitInputPixels: 25_000_000 })
    const { format, pages } = await source.metadata()
    if (format !== match[1] || (pages ?? 1) !== 1) throw new Error('Invalid store logo')
    const image = await source.rotate().resize(256, 256, { fit: 'cover', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer()
    const version = createHash('sha256').update(image).digest('hex').slice(0, 16)
    return { image, version }
  } catch {
    throw new HttpError(400, '门店 Logo 无法读取，请重新选择')
  }
}
export interface StoreContact {
  area: string|null
  cityCode: string|null
  districtCode: string|null
  phone: string
}

export function hasStoreContact(store: StoreContact) {
  return Boolean((store.area || store.cityCode || store.districtCode) && servicePhone(store.phone))
}

function isDuplicate(error: unknown) {
  return (error as {code?:string})?.code === 'ER_DUP_ENTRY'
}

function storeLocation(point: z.infer<typeof coordinatesInput>) {
  const coordinates = mapPointToWgs84(point)
  return {coordinates,district:districtForPoint(coordinates.latitude,coordinates.longitude)}
}

export function retailRegistrationKey(city: string, name: string, address: string) {
  const identity = [name,address].map(value => value.normalize('NFKC').toLowerCase().replace(/\s+/g,''))
  return createHash('sha256').update(JSON.stringify([city,...identity])).digest()
}

function storeProfile({name,address,phone,location,cityCode}: z.infer<typeof profileInput>) {
  const {coordinates,district} = storeLocation(location)
  const city = district?.serviceCityCode ?? cityCode
  if (!city) throw new HttpError(400,'请补选门店所在城市')
  const key = retailRegistrationKey(city,name,address)
  return [name,address,phone,district?.id ?? null,city,coordinates.latitude,coordinates.longitude,key] as const
}

h5StoreBindingRouter.get(route + '/:id/logo', async (req,res) => {
  const id = z.string().uuid().parse(req.params.id)
  const [store] = await rows<{image:Buffer|null}>('SELECT logo_image AS image FROM h5_stores WHERE id=? AND enabled=TRUE',[id])
  if (!store?.image) throw new HttpError(404,'门店暂未设置 Logo')
  res.type('webp').send(store.image)
})

h5StoreBindingRouter.get(route + '/mine', requireAuth, async (req,res) => {
  const stores = await rows<StoreContact & {id:string;publicId:string;name:string;address:string;enabled:number;latitude:number|null;longitude:number|null;logoVersion:string|null}>(`SELECT
    id,${storePublicId('public_number')} AS publicId,name,address,phone,enabled,area,city_code AS cityCode,district_code AS districtCode,
    logo_version AS logoVersion,
    CAST(latitude AS DOUBLE) AS latitude, CAST(longitude AS DOUBLE) AS longitude
    FROM h5_stores WHERE owner_user_id=? ORDER BY created_at DESC,id`, [req.user.id])
  res.json({stores:stores.map(({id,publicId,name,address,phone,enabled,latitude,longitude,logoVersion,...region}) => ({
    id,publicId,name,address,phone,enabled:Boolean(enabled),ready:hasStoreContact({...region,phone}),cityCode:region.cityCode,
    location:latitude === null || longitude === null ? null : wgs84ToMapPoint({latitude,longitude}),
    logoVersion,
  }))})
})

h5StoreBindingRouter.post(route + '/mine', requireAuth, async (req,res) => {
  const profile = profileInput.parse(req.body)
  const fields = storeProfile(profile)
  const logo = profile.logoImage ? await resizeStoreLogo(profile.logoImage) : null
  try {
    const result = await transaction(async conn => {
      await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[req.user.id])
      const [[existing]] = await conn.execute<RowDataPacket[]>('SELECT id FROM h5_stores WHERE owner_user_id=? FOR UPDATE',[req.user.id])
      if (existing) return {id: String(existing.id), created:false}
      const id = randomUUID()
      await conn.execute(`INSERT INTO h5_stores(id,owner_user_id,name,address,phone,district_code,city_code,latitude,longitude,registration_key,logo_version,logo_image)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,[id,req.user.id,...fields,logo?.version ?? null,logo?.image ?? null])
      return {id,created:true}
    })
    res.status(result.created ? 201 : 200).json(result)
  } catch (error) {
    if (isDuplicate(error)) throw new HttpError(409,'同名同地址的门店已登记，请核对门店资料')
    throw error
  }
})

h5StoreBindingRouter.post([route + '/bind', route + '/binding-code/check'], requireAuth, (_req,res) => {
  res.status(410).json({error:'请从「我的」申请门店'})
})

h5StoreBindingRouter.post(route + '/location', requireAuth, (req,res) => {
  const {district} = storeLocation(coordinatesInput.parse(req.body))
  res.json({district:district ?? null})
})

h5StoreBindingRouter.put(route + '/mine/:id', requireAuth, async (req,res) => {
  const id = z.string().uuid().parse(req.params.id)
  const profile = profileInput.parse(req.body)
  const fields = storeProfile(profile)
  const logo = profile.logoImage === undefined ? null : await resizeStoreLogo(profile.logoImage)
  try {
    await transaction(async conn=>{
    const [result] = logo
      ? await conn.execute<ResultSetHeader>(`UPDATE h5_stores
          SET name=?,address=?,phone=?,district_code=?,city_code=?,latitude=?,longitude=?,registration_key=?,logo_version=?,logo_image=?
          WHERE id=? AND owner_user_id=?`,[...fields,logo.version,logo.image,id,req.user.id])
      : await conn.execute<ResultSetHeader>(`UPDATE h5_stores
          SET name=?,address=?,phone=?,district_code=?,city_code=?,latitude=?,longitude=?,registration_key=?
          WHERE id=? AND owner_user_id=?`,[...fields,id,req.user.id])
    if (!result.affectedRows) throw new HttpError(404,'门店不存在')
    await refreshStoreGrants(conn,id)
    })
  } catch (error) {
    if (isDuplicate(error)) throw new HttpError(409,'同名同地址的门店已绑定，请核对门店资料')
    throw error
  }
  res.json({ok:true})
})

h5StoreBindingRouter.get(route + '/resolve/:kind/:id', async (req,res) => {
  const {kind,id} = z.object({kind:z.enum(['org','qualification']),id:z.string().uuid()}).parse(req.params)
  const current = kind === 'qualification'
    ? 'SELECT store_id FROM h5_store_qualifications WHERE id=?'
    : 'SELECT site_key AS store_id FROM h5_store_subject_links WHERE id=?'
  const [store] = await rows(`SELECT s.id FROM h5_stores s JOIN
    (SELECT store_id FROM h5_store_aliases WHERE kind=? AND old_id=? UNION ${current}) links ON links.store_id=s.id
    WHERE s.enabled=TRUE AND s.owner_user_id IS NOT NULL LIMIT 1`,[kind,id,id])
  if (!store) throw new HttpError(404,'门店不存在或已停用')
  res.json({storeId:store.id})
})

h5StoreBindingRouter.get(route + '/number/:number', async (req,res) => {
  const number = z.string().regex(/^MD[0-9]{8,18}$/i).parse(req.params.number)
  const [store] = await rows('SELECT id,name FROM h5_stores WHERE public_number=? AND enabled=TRUE AND owner_user_id IS NOT NULL',[number.slice(2)])
  if (!store) throw new HttpError(404,'未找到这个门店号')
  res.json({store})
})
