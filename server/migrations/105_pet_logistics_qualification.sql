ALTER TABLE h5_store_qualifications
  MODIFY COLUMN type ENUM('petStore','serviceAgency','petLogistics','petHospital','petClinic','rescue','charity','petSchool','training') NOT NULL;

CREATE OR REPLACE ALGORITHM=MERGE SQL SECURITY INVOKER VIEW h5_institution_applications AS
  SELECT * FROM h5_store_qualifications;

INSERT INTO h5_qualification_permissions (qualification_type, action, priority, enabled) VALUES
  ('petLogistics', 'nearby', 4, 0),
  ('petLogistics', 'goods', 4, 0),
  ('petLogistics', 'admission', 4, 0),
  ('petLogistics', 'classNotice', 4, 0),
  ('petLogistics', 'petClass', 4, 0),
  ('petLogistics', 'ownerClass', 4, 0),
  ('petLogistics', 'careerClass', 4, 0),
  ('petLogistics', 'petTask', 4, 0),
  ('petLogistics', 'ownerTask', 4, 0),
  ('petLogistics', 'hotel', 4, 0),
  ('petLogistics', 'outing', 4, 0),
  ('petLogistics', 'guide', 4, 0),
  ('petLogistics', 'place', 1, 1),
  ('petLogistics', 'project', 4, 0),
  ('petLogistics', 'projectNews', 4, 0),
  ('petLogistics', 'donation', 4, 0),
  ('petLogistics', 'petition', 4, 0),
  ('petLogistics', 'recruitment', 4, 0),
  ('petLogistics', 'ambassador', 4, 0),
  ('petLogistics', 'charityBundle', 4, 0),
  ('petLogistics', 'adoption', 4, 0),
  ('petLogistics', 'volunteer', 4, 0),
  ('petLogistics', 'rescueNews', 4, 0),
  ('petLogistics', 'farewell', 4, 0),
  ('petLogistics', 'storage', 4, 0),
  ('petLogistics', 'blessing', 4, 0),
  ('petLogistics', 'offlineActivity', 4, 0),
  ('petLogistics', 'job', 4, 1)
ON DUPLICATE KEY UPDATE id = id;

UPDATE h5_qualification_permissions
  SET enabled = 0
  WHERE qualification_type = 'serviceAgency' AND action = 'place';

INSERT INTO h5_store_qualifications (
  id, institution_id, type, store_id, site_address, site_latitude, site_longitude,
  phone, reference_no, notes, status, reason, submitted_at, reviewed_at, reviewed_by,
  registered_name, public_details, source_application_id, site_city_code, applicant_user_id,
  profile_name, profile_address, profile_latitude, profile_longitude, profile_city_code, expires_at
)
SELECT
  UUID(), q.institution_id, 'petLogistics', q.store_id, q.site_address, q.site_latitude, q.site_longitude,
  q.phone, q.reference_no, q.notes, 'approved', '', q.submitted_at, COALESCE(q.reviewed_at, UTC_TIMESTAMP(3)), q.reviewed_by,
  q.registered_name, q.public_details, q.id, q.site_city_code, q.applicant_user_id,
  q.profile_name, q.profile_address, q.profile_latitude, q.profile_longitude, q.profile_city_code, q.expires_at
FROM h5_store_qualifications q
WHERE q.type = 'serviceAgency'
  AND q.status = 'approved'
  AND q.store_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM h5_catalog_items i
    WHERE i.store_id = q.store_id
      AND i.institution_application_id = q.id
      AND i.institution_content = 'place'
  )
  AND NOT EXISTS (
    SELECT 1 FROM h5_store_qualifications existing
    WHERE existing.store_id = q.store_id
      AND existing.type = 'petLogistics'
      AND existing.status IN ('pending', 'approved')
  );

UPDATE h5_catalog_items i
JOIN h5_store_qualifications old_q ON old_q.id = i.institution_application_id AND old_q.type = 'serviceAgency'
JOIN h5_store_qualifications new_q ON new_q.store_id = old_q.store_id AND new_q.type = 'petLogistics' AND new_q.status = 'approved'
SET i.original_qualification_id = COALESCE(i.original_qualification_id, i.institution_application_id),
    i.institution_application_id = new_q.id,
    i.updated_at = i.updated_at
WHERE i.institution_content = 'place';

INSERT INTO h5_store_permission_history (store_id, operator_id, action, qualification_type, reason)
SELECT q.store_id, q.reviewed_by, '拆分独立资质', 'petLogistics', '原服务机构名下宠物专线已迁移至独立宠物物流资质'
FROM h5_store_qualifications q
WHERE q.type = 'petLogistics'
  AND q.source_application_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM h5_store_permission_history h
    WHERE h.store_id = q.store_id AND h.qualification_type = 'petLogistics' AND h.action = '拆分独立资质'
  );
