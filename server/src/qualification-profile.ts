import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from './auth.js'
import { rows } from './db.js'
import { HttpError } from './errors.js'
import { applicationFrom, approvedApplication } from './institution-access.js'
import { wgs84ToMapPoint } from './map-coordinates.js'

export const qualificationProfiles = Router()
const uuid = z.string().uuid()
export const publicName = 'site.name'
export const publicAddress = 'site.address'
export const publicCity = 'site.city_code'
export const publicLatitude = 'site.latitude'
export const publicLongitude = 'site.longitude'
export const publicLogoVersion = 'site.logo_version'
const logoImage = 'site.logo_image'

qualificationProfiles.get('/:id', async (req,res) => {
  const [record] = await rows(`SELECT a.id,a.type,${publicName} AS name,${publicLogoVersion} AS logoVersion,
    a.public_details AS publicDetails,site.phone,a.store_id AS storeId,${publicAddress} AS address,
    CAST(${publicLatitude} AS DOUBLE) AS latitude,CAST(${publicLongitude} AS DOUBLE) AS longitude,
    ${publicCity} AS cityCode ${applicationFrom} WHERE a.id=? AND ${approvedApplication}`,
    [uuid.parse(req.params.id)])
  if (!record) throw new HttpError(404,'该资质主页暂不可用')
  const {latitude,longitude,...profile} = record
  const location = latitude == null || longitude == null ? null : wgs84ToMapPoint({latitude,longitude})
  res.json({profile:{...profile,location}})
})

qualificationProfiles.get('/:id/logo', async (req,res) => {
  const [row] = await rows(`SELECT ${logoImage} AS image ${applicationFrom} WHERE a.id=? AND ${approvedApplication}`,
    [uuid.parse(req.params.id)])
  if (!row?.image) throw new HttpError(404,'该机构暂无 Logo')
  res.set('Cache-Control','no-cache').type('webp').send(row.image)
})

qualificationProfiles.put('/:id/profile', requireAuth, (_req,res) => {
  res.status(409).json({error:'请在门店主页的设置中修改统一资料'})
})
