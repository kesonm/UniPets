export const applicationFrom = `FROM h5_institution_applications a
  JOIN h5_institutions org ON org.id=a.institution_id LEFT JOIN h5_stores site ON site.id=a.store_id`

// A clinic's licence covers the specific premises reviewed by the administrator.
export const usableSite = `(a.store_id IS NULL OR (site.enabled=TRUE AND site.owner_user_id=org.owner_user_id
  AND (a.type<>'hospital' OR (site.address=a.site_address AND site.latitude<=>a.site_latitude AND site.longitude<=>a.site_longitude))))`
export const approvedApplication = `a.status='approved' AND ${usableSite}`
export const institutionItemVisible = `(i.institution_application_id IS NULL OR EXISTS
  (SELECT 1 ${applicationFrom} WHERE a.id=i.institution_application_id AND ${approvedApplication}))`
export const catalogInstitutionId = `CASE
  WHEN i.institution_application_id IS NOT NULL THEN
    (SELECT a.institution_id FROM h5_institution_applications a WHERE a.id=i.institution_application_id)
  WHEN i.store_id IS NOT NULL AND (i.kind='product' OR i.module='services') THEN
    (SELECT a.institution_id ${applicationFrom} WHERE a.store_id=i.store_id AND a.type='merchant' AND ${approvedApplication})
  END`
