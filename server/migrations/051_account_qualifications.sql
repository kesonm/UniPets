SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='h5_institutions' AND column_name='account_type'), 'DO 0',
 'ALTER TABLE h5_institutions ADD COLUMN account_type VARCHAR(24) NULL,
  MODIFY COLUMN identity_key VARCHAR(125) GENERATED ALWAYS AS
    (CASE WHEN site_key IS NOT NULL THEN CONCAT(''site:'',site_key)
     WHEN account_type IS NOT NULL THEN CONCAT(''type:'',account_type) ELSE CONCAT(''name:'',name) END) STORED,
  ADD UNIQUE KEY owner_qualification (owner_user_id,account_type)');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='h5_institution_applications' AND column_name='site_city_code'), 'DO 0',
 'ALTER TABLE h5_institution_applications ADD COLUMN site_city_code CHAR(6) NULL');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;
