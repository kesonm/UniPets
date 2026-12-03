import { createHash } from 'node:crypto'
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { avatarImage, requireAuth, resizeAvatar } from './auth.js'
import { rows, transaction } from './db.js'
import { coordinatesInput, districtForPoint, serviceCityInput } from './districts.js'
import { HttpError } from './errors.js'
import { retailRegistrationKey } from './h5-store-binding.js'
import { applicationFrom, approvedApplication } from './institution-access.js'
import { mapPointToWgs84, wgs84ToMapPoint } from './map-coordinates.js'

export const qualificationProfiles = Router()
const uuid = z.string().uuid()
// Only the two independently provisioned commercial qualifications own a storefront.
// Older grants can reference a shared site and must keep their edits scoped to the grant.
const commercialSite = "(a.type IN ('petStore','serviceAgency') AND org.account_type=a.type AND org.site_key=site.id)"
function profileValue(store: string, own: string, fallback: string) {
  return `COALESCE(IF(${commercialSite},site.${store},NULL),a.${own},${fallback})`
}
export const publicName = profileValue('name','profile_name','a.registered_name,org.display_name,org.name')
export const publicAddress = profileValue('address','profile_address','a.site_address,site.address')
export const publicCity = profileValue('city_code','profile_city_code','a.site_city_code,site.city_code')
export const publicLatitude = profileValue('latitude','profile_latitude','a.site_latitude,site.latitude')
export const publicLongitude = profileValue('longitude','profile_longitude','a.site_longitude,site.longitude')
export const publicLogoVersion = profileValue('logo_version','profile_logo_version','org.avatar_version')
const logoImage = profileValue('logo_image','profile_logo','org.avatar')

qualificationProfiles.get('/:id', async (req,res) => {
  const [record] = await rows(`SELECT a.id,a.type,${publicName} AS name,${publicLogoVersion} AS logoVersion,
    a.public_details AS publicDetails,a.phone,a.store_id AS storeId,${publicAddress} AS address,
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

const profileChanges = z.object({
  name:z.string().trim().min(2,'机构名称至少 2 个字').max(120).optional(),
  logoImage:avatarImage.optional(),
  place:z.object({
    address:z.string().trim().min(1,'请填写定位地址').max(160),
    location:coordinatesInput, cityCode:serviceCityInput.optional(),
  }).strict().optional(),
}).strict().refine(input => Object.keys(input).length > 0,'没有要保存的修改')

qualificationProfiles.put('/:id/profile', requireAuth, async (req,res) => {
  const id = uuid.parse(req.params.id), changes = profileChanges.parse(req.body)
  const image = changes.logoImage === undefined ? null : await resizeAvatar(changes.logoImage)
  const version = image && createHash('sha256').update(image).digest('hex').slice(0,16)
  const place = changes.place
  const point = place && mapPointToWgs84(place.location)
  const district = point && districtForPoint(point.latitude,point.longitude)
  const city = district?.serviceCityCode || place?.cityCode
  try {
    await transaction(async conn => {
      const [[grant]] = await conn.execute<RowDataPacket[]>(`SELECT a.type,site.id AS storeId,site.city_code AS city,
        site.name AS storeName,site.address AS storeAddress,${commercialSite} AS commercial
        ${applicationFrom} WHERE a.id=? AND org.owner_user_id=? AND ${approvedApplication} FOR UPDATE`,[id,req.user.id])
      if (!grant) throw new HttpError(403,'只有该机构的认证账号可以编辑主页')
      // Storefronts, carts and nearby discovery all read the commercial site directly.
      // Other profiles keep public edits separate from the submitted evidence and licensed address.
      const site = Boolean(grant.commercial)
      const fields: string[] = [], values: (string|number|Buffer|null)[] = []
      if (changes.name !== undefined) {
        fields.push(site ? 'name=?' : 'profile_name=?')
        values.push(changes.name)
      }
      if (image && version) {
        fields.push(site ? 'logo_image=?,logo_version=?' : 'profile_logo=?,profile_logo_version=?')
        values.push(image,version)
      }
      if (place && point) {
        fields.push(site ? 'address=?,latitude=?,longitude=?' : 'profile_address=?,profile_latitude=?,profile_longitude=?')
        values.push(place.address,point.latitude,point.longitude)
        if (site) {
          if (!city) throw new HttpError(400,'请补选经营地点所在城市')
          fields.push('city_code=?,district_code=?,area=NULL')
          values.push(city,district?.id ?? null)
        } else {
          fields.push('profile_city_code=?')
          values.push(city ?? null)
        }
      }
      if (site && grant.type === 'petStore' && (changes.name || place)) {
        const siteCity = city || grant.city
        fields.push('registration_key=?')
        values.push(siteCity ? retailRegistrationKey(siteCity,changes.name ?? grant.storeName,place?.address ?? grant.storeAddress) : null)
      }
      await conn.execute(`UPDATE ${site ? 'h5_stores' : 'h5_institution_applications'} SET ${fields.join(',')} WHERE id=?`,
        [...values,site ? grant.storeId : id])
      if (changes.name) await conn.execute(`UPDATE h5_catalog_items SET provider=?,updated_at=updated_at
        WHERE institution_application_id=?`,[changes.name,id])
    })
  } catch (error) {
    if ((error as {code?:string}).code === 'ER_DUP_ENTRY') throw new HttpError(409,'该名称和地址已用于其他门店')
    throw error
  }
  res.json({ok:true})
})
