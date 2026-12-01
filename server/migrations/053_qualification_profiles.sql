SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='h5_institution_applications' AND column_name='applicant_user_id'), 'DO 0',
  'ALTER TABLE h5_institution_applications
   ADD COLUMN applicant_user_id CHAR(36) NULL,
   ADD CONSTRAINT qualification_applicant FOREIGN KEY (applicant_user_id) REFERENCES users(id) ON DELETE SET NULL,
   ADD COLUMN profile_name VARCHAR(120) NULL,
   ADD COLUMN profile_address VARCHAR(160) NULL,
   ADD COLUMN profile_latitude DECIMAL(10,7) NULL,
   ADD COLUMN profile_longitude DECIMAL(10,7) NULL,
   ADD COLUMN profile_logo MEDIUMBLOB NULL,
   ADD COLUMN profile_logo_version CHAR(16) NULL');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;

UPDATE h5_institution_applications a JOIN h5_institutions org ON org.id=a.institution_id
SET a.applicant_user_id=org.owner_user_id WHERE a.applicant_user_id IS NULL;
