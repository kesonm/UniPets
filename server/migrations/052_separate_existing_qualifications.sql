CREATE TEMPORARY TABLE qualification_moves (
  application_id CHAR(36) PRIMARY KEY, old_org CHAR(36) NOT NULL, new_org CHAR(36) NOT NULL,
  owner_id CHAR(36) NOT NULL, type VARCHAR(24) NOT NULL, old_site CHAR(36) NOT NULL, new_site CHAR(36) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

START TRANSACTION;

INSERT INTO qualification_moves
SELECT a.id,org.id,UUID(),org.owner_user_id,a.type,s.id,IF(a.type='serviceAgency' AND a.status='approved',UUID(),NULL)
FROM h5_institution_applications a
JOIN h5_institutions org ON org.id=a.institution_id
JOIN h5_stores s ON s.id=a.store_id AND s.owner_user_id=org.owner_user_id AND s.enabled=TRUE
WHERE org.account_type IS NULL AND a.type<>'petStore' AND a.status IN ('pending','approved')
AND (a.type NOT IN ('petHospital','petClinic') OR (s.address=a.site_address AND s.latitude<=>a.site_latitude AND s.longitude<=>a.site_longitude))
AND NOT EXISTS (SELECT 1 FROM h5_institutions direct WHERE direct.owner_user_id=org.owner_user_id AND direct.account_type=a.type)
AND NOT EXISTS (SELECT 1 FROM h5_institution_applications other JOIN h5_institutions o ON o.id=other.institution_id
  WHERE o.owner_user_id=org.owner_user_id AND other.type=a.type AND other.id<>a.id AND other.status IN ('pending','approved'));

INSERT INTO h5_stores (id,owner_user_id,name,address,phone,area,city_code,district_code,latitude,longitude,enabled)
SELECT m.new_site,m.owner_id,COALESCE(a.registered_name,s.name),s.address,a.phone,s.area,s.city_code,s.district_code,s.latitude,s.longitude,s.enabled
FROM qualification_moves m JOIN h5_stores s ON s.id=m.old_site JOIN h5_institution_applications a ON a.id=m.application_id
WHERE m.new_site IS NOT NULL;

INSERT INTO h5_institutions (id,owner_user_id,account_type,site_key,name)
SELECT m.new_org,m.owner_id,m.type,m.new_site,COALESCE(a.registered_name,org.name)
FROM qualification_moves m JOIN h5_institution_applications a ON a.id=m.application_id JOIN h5_institutions org ON org.id=m.old_org;

UPDATE h5_catalog_items i JOIN qualification_moves m ON i.store_id=m.old_site AND m.type='serviceAgency' AND m.new_site IS NOT NULL
SET i.updated_at=i.updated_at,i.institution_application_id=m.application_id
WHERE i.institution_application_id IS NULL AND i.module='services' AND i.kind NOT IN ('group','product');

UPDATE h5_catalog_items i JOIN qualification_moves m ON m.application_id=i.institution_application_id
JOIN h5_stores s ON s.id=m.old_site
SET i.updated_at=i.updated_at,i.venue=IF(m.new_site IS NULL,COALESCE(i.venue,s.address),i.venue),
    i.area=IF(m.new_site IS NULL,COALESCE(i.area,s.district_code,s.area),i.area),
    i.institution_latitude=IF(m.new_site IS NULL,COALESCE(i.institution_latitude,s.latitude),i.institution_latitude),
    i.institution_longitude=IF(m.new_site IS NULL,COALESCE(i.institution_longitude,s.longitude),i.institution_longitude),
    i.store_id=m.new_site;

SET @move_service_drafts = IF(EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='h5_store_drafts'),
 'UPDATE h5_store_drafts d JOIN qualification_moves m ON m.old_site=d.store_id AND m.type=''serviceAgency'' AND m.new_site IS NOT NULL
  SET d.updated_at=d.updated_at,d.store_id=m.new_site WHERE d.kind=''service''','DO 0');
PREPARE move_drafts FROM @move_service_drafts;
EXECUTE move_drafts;
DEALLOCATE PREPARE move_drafts;

UPDATE h5_institution_applications a JOIN qualification_moves m ON m.application_id=a.id JOIN h5_stores s ON s.id=m.old_site
SET a.institution_id=m.new_org,a.store_id=m.new_site,a.site_city_code=s.city_code;

UPDATE h5_institutions org
JOIN (SELECT org2.owner_user_id,MIN(a.institution_id) AS retail_org
  FROM h5_institution_applications a JOIN h5_institutions org2 ON org2.id=a.institution_id
  WHERE a.type='petStore' AND a.status IN ('approved','pending') AND a.store_id=org2.site_key
  GROUP BY org2.owner_user_id HAVING COUNT(*)=1) retail ON retail.retail_org=org.id
LEFT JOIN h5_institutions existing ON existing.owner_user_id=org.owner_user_id AND existing.account_type='petStore'
SET org.account_type='petStore' WHERE org.account_type IS NULL AND existing.id IS NULL;

COMMIT;
DROP TEMPORARY TABLE qualification_moves;
