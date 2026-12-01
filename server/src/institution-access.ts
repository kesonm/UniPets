import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { qualificationIds, type QualificationType } from '../../shared/institutions.mjs'
import { HttpError } from './errors.js'

export const applicationFrom = `FROM h5_institution_applications a
  JOIN h5_institutions org ON org.id=a.institution_id LEFT JOIN h5_stores site ON site.id=a.store_id`

export const usableSite = `((a.store_id IS NULL AND org.site_key IS NULL AND org.account_type=a.type)
  OR (a.store_id IS NOT NULL AND site.enabled=TRUE AND site.owner_user_id=org.owner_user_id
  AND (a.type NOT IN ('petHospital','petClinic') OR (site.address=a.site_address AND site.latitude<=>a.site_latitude AND site.longitude<=>a.site_longitude))))`
export const approvedApplication = `a.status='approved' AND ${usableSite}`
export const institutionItemVisible = `(i.institution_application_id IS NULL OR EXISTS
  (SELECT 1 ${applicationFrom} WHERE a.id=i.institution_application_id AND ${approvedApplication}))`
function catalogGrantField(field: 'id' | 'institution_id') {
  return `CASE WHEN i.institution_application_id IS NOT NULL THEN
    ${field === 'id' ? 'i.institution_application_id' : '(SELECT a.institution_id FROM h5_institution_applications a WHERE a.id=i.institution_application_id)'}
    WHEN i.store_id IS NOT NULL AND (i.kind='product' OR i.module='services') THEN
      (SELECT a.${field} ${applicationFrom} WHERE a.store_id=i.store_id
        AND a.type=IF(i.kind='product','petStore','serviceAgency') AND ${approvedApplication}
        ORDER BY a.id LIMIT 1) END`
}
export const catalogInstitutionId = catalogGrantField('institution_id')
export const catalogQualificationId = catalogGrantField('id')

// Lock the grant until the publication commits, including when another request withdraws it.
export async function storeGrant(
  connection: Pick<PoolConnection, 'execute'>,
  storeId: string,
  owner: string,
  type?: QualificationType
) {
  const types = type ? [type] : qualificationIds
  const [[grant]] = await connection.execute<RowDataPacket[]>(
    `SELECT a.id ${applicationFrom} WHERE a.store_id=? AND org.owner_user_id=?
     AND a.type IN (${types.map(() => '?').join(',')}) AND ${approvedApplication}
     ORDER BY a.id LIMIT 1 FOR SHARE`,
    [storeId, owner, ...types]
  )
  if (!grant)
    throw new HttpError(
      403,
      type === 'petStore'
        ? '请先取得该门店的宠物门店资质'
        : type === 'serviceAgency'
          ? '请先取得该门店的服务机构资质'
          : '请先取得该门店的发布资质'
    )
  return grant.id as string
}
