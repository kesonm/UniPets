import { createHash } from 'node:crypto'
import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { requireAuth } from './auth.js'
import { db, rows } from './db.js'
import { coordinatesInput, districtForPoint, serviceCityInput } from './districts.js'
import { HttpError } from './errors.js'
import { mapPointToWgs84, wgs84ToMapPoint } from './map-coordinates.js'

export const h5StoreBindingRouter = Router()
const route = '/catalog/stores'
const profileInput = z.object({
  name:z.string().trim().min(1,'请填写门店名称').max(120),
  address:z.string().trim().min(1,'请填写门店地址').max(160),
  phone:z.string().trim().max(40).refine(servicePhone,'请填写有效的联系电话'),
  location:coordinatesInput,
  cityCode:serviceCityInput.optional(),
}).strict()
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

h5StoreBindingRouter.get(route + '/mine', requireAuth, async (req,res) => {
  const stores = await rows<StoreContact & {id:string;name:string;address:string;enabled:number;latitude:number|null;longitude:number|null}>(`SELECT
    id,name,address,phone,enabled,area,city_code AS cityCode,district_code AS districtCode,
    CAST(latitude AS DOUBLE) AS latitude, CAST(longitude AS DOUBLE) AS longitude
    FROM h5_stores WHERE owner_user_id=? ORDER BY created_at DESC,id`, [req.user.id])
  res.json({stores:stores.map(({id,name,address,phone,enabled,latitude,longitude,...region}) => ({
    id,name,address,phone,enabled:Boolean(enabled),ready:hasStoreContact({...region,phone}),cityCode:region.cityCode,
    location:latitude === null || longitude === null ? null : wgs84ToMapPoint({latitude,longitude}),
  }))})
})

h5StoreBindingRouter.post([route + '/bind', route + '/binding-code/check'], requireAuth, (_req,res) => {
  res.status(410).json({error:'请从「我的」选择机构类型，提交资质审核'})
})

h5StoreBindingRouter.post(route + '/location', requireAuth, (req,res) => {
  const {district} = storeLocation(coordinatesInput.parse(req.body))
  res.json({district:district ?? null})
})

h5StoreBindingRouter.put(route + '/mine/:id', requireAuth, async (req,res) => {
  const id = z.string().uuid().parse(req.params.id)
  const fields = storeProfile(profileInput.parse(req.body))
  try {
    const [result] = await db.execute<ResultSetHeader>(`UPDATE h5_stores
      SET name=?,address=?,phone=?,district_code=?,city_code=?,latitude=?,longitude=?,registration_key=IF(EXISTS (SELECT 1 FROM h5_institutions org WHERE org.site_key=h5_stores.id AND org.account_type='serviceAgency'),NULL,?)
      WHERE id=? AND owner_user_id=?`,[...fields,id,req.user.id])
    if (!result.affectedRows) throw new HttpError(404,'门店不存在')
  } catch (error) {
    if (isDuplicate(error)) throw new HttpError(409,'同名同地址的门店已绑定，请核对门店资料')
    throw error
  }
  res.json({ok:true})
})
