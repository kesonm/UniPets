SET @jobs_ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='h5_store_jobs' AND column_name='qualification_id'), 'DO 0',
  'ALTER TABLE h5_store_jobs MODIFY store_id CHAR(36) NULL,
    ADD COLUMN qualification_id CHAR(36) NULL,
    ADD INDEX idx_jobs_qualification (qualification_id,created_at,id),
    ADD CONSTRAINT fk_job_qualification FOREIGN KEY (qualification_id) REFERENCES h5_institution_applications(id) ON DELETE CASCADE');
PREPARE job_schema FROM @jobs_ddl;
EXECUTE job_schema;
DEALLOCATE PREPARE job_schema;

SET @city_ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='h5_institution_applications' AND column_name='profile_city_code'), 'DO 0',
  'ALTER TABLE h5_institution_applications ADD COLUMN profile_city_code CHAR(6) NULL');
PREPARE city_schema FROM @city_ddl;
EXECUTE city_schema;
DEALLOCATE PREPARE city_schema;

UPDATE h5_store_jobs j
JOIN h5_stores s ON s.id=j.store_id
JOIN h5_institution_applications a ON a.store_id=s.id AND a.type='petStore' AND a.status='approved'
JOIN h5_institutions org ON org.id=a.institution_id AND org.owner_user_id=s.owner_user_id
SET j.qualification_id=a.id WHERE j.qualification_id IS NULL;
