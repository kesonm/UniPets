import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { type QualificationType } from '../../shared/institutions.mjs'
import { HttpError } from './errors.js'

export const applicationFrom = `FROM h5_store_qualifications a
  JOIN h5_store_subject_links org ON org.id=a.institution_id LEFT JOIN h5_stores site ON site.id=a.store_id`

export const usableLocation = `(site.enabled=TRUE AND site.owner_user_id=org.owner_user_id
  AND (a.type NOT IN ('petHospital','petClinic') OR (site.address=a.site_address AND site.latitude<=>a.site_latitude AND site.longitude<=>a.site_longitude)))`
export const usableSite = `(${usableLocation} AND (a.expires_at IS NULL OR a.expires_at>UTC_TIMESTAMP(3)))`
export const approvedApplication = `a.status='approved' AND ${usableSite}`
export function hasRule(expression: string) {
  return `EXISTS (SELECT 1 FROM h5_qualification_permissions p
    WHERE p.qualification_type=a.type AND p.action=${expression} AND p.enabled=1)`
}
export const catalogAction =
  "CASE WHEN i.kind='product' THEN 'goods' WHEN i.module='services' THEN 'nearby' ELSE i.institution_content END"
export const institutionItemVisible = `((i.institution_application_id IS NULL AND i.original_qualification_id IS NULL AND i.institution_content IS NULL) OR EXISTS
  (SELECT 1 ${applicationFrom} WHERE a.id=i.institution_application_id AND a.store_id=i.store_id AND ${approvedApplication} AND ${hasRule(catalogAction)}))`
export const activityAuthorized = `(${approvedApplication} AND (act.store_id IS NULL OR act.store_id=a.store_id)
  AND act.user_id=site.owner_user_id AND ${hasRule("'offlineActivity'")})`
export const taskAuthorized = `(${approvedApplication} AND (t.store_id IS NULL OR t.store_id=a.store_id)
  AND t.user_id=site.owner_user_id AND ${hasRule("IF(t.track='pet','petTask','ownerTask')")})`
export const jobAuthorized = `((j.store_id=a.store_id AND ${approvedApplication} AND ${hasRule("'job'")})
  OR (j.qualification_id IS NULL AND j.original_qualification_id IS NULL AND EXISTS
  (SELECT 1 ${applicationFrom} WHERE a.store_id=j.store_id AND ${approvedApplication} AND ${hasRule("'job'")})))`
function catalogGrantField(field: 'id' | 'institution_id') {
  return `CASE WHEN i.institution_application_id IS NOT NULL THEN
    ${field === 'id' ? 'i.institution_application_id' : '(SELECT a.institution_id FROM h5_store_qualifications a WHERE a.id=i.institution_application_id)'}
    WHEN i.store_id IS NOT NULL AND (i.kind='product' OR i.module='services') THEN
      (SELECT a.${field} ${applicationFrom} WHERE a.store_id=i.store_id
        AND ${hasRule(catalogAction)} AND ${approvedApplication}
        ORDER BY a.id LIMIT 1) END`
}
export const catalogInstitutionId = catalogGrantField('institution_id')
export const catalogQualificationId = catalogGrantField('id')

// Lock the grant until the publication commits, including when another request withdraws it.
export async function storeGrant(
  connection: Pick<PoolConnection, 'execute'>,
  storeId: string,
  owner: string,
  type?: QualificationType,
) {
  const action = type === 'petStore' ? 'goods' : type === 'serviceAgency' ? 'nearby' : 'job'
  const grants = await publicationGrants(connection, storeId, owner, action, true)
  if (!grants.length) throw new HttpError(403, '当前门店未取得对应发布权限')
  return grants[0].qualificationId
}

export async function publicationGrants(
  connection: Pick<PoolConnection, 'execute'>,
  storeId: string,
  owner?: string,
  action?: string,
  lock = false,
) {
  const [grants] = await connection.execute<
    (RowDataPacket & { action: string; qualificationId: string; type: QualificationType })[]
  >(
    `SELECT a.id AS qualificationId,a.type,p.action ${applicationFrom}
    JOIN h5_qualification_permissions p ON p.qualification_type=a.type AND p.enabled=1
    WHERE a.store_id=? AND ${approvedApplication}
    ${owner ? 'AND site.owner_user_id=?' : ''} ${action ? 'AND p.action=?' : ''}
    ORDER BY p.priority,p.qualification_type,a.id ${lock ? 'FOR SHARE' : ''}`,
    [storeId, ...(owner ? [owner] : []), ...(action ? [action] : [])],
  )
  return grants
}
