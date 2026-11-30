ALTER TABLE h5_institution_applications MODIFY type ENUM('merchant','hospital','rescue','charity','school','petStore','serviceAgency','petHospital','petClinic','petSchool','training') NOT NULL;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='h5_institutions' AND column_name='identity_key'), 'DO 0',
 'ALTER TABLE h5_institutions ADD COLUMN site_key CHAR(36) NULL, ADD COLUMN identity_key VARCHAR(125) GENERATED ALWAYS AS (IF(site_key IS NULL,CONCAT(''name:'',name),CONCAT(''site:'',site_key))) STORED, ADD UNIQUE KEY publisher_identity(owner_user_id,identity_key), ADD COLUMN bio VARCHAR(500) NOT NULL DEFAULT '''', ADD COLUMN display_name VARCHAR(120) NULL, ADD COLUMN contact_phone VARCHAR(40) NULL, ADD COLUMN avatar MEDIUMBLOB NULL, ADD COLUMN avatar_version CHAR(36) NULL');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;

SET @name_index = (SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='h5_institutions' AND non_unique=0 GROUP BY index_name HAVING GROUP_CONCAT(column_name ORDER BY seq_in_index)='owner_user_id,name' LIMIT 1);
SET @ddl = IF(@name_index IS NULL,'DO 0',CONCAT('ALTER TABLE h5_institutions DROP INDEX `',@name_index,'`'));
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;

UPDATE h5_institutions org
JOIN (SELECT institution_id,MIN(store_id) AS site FROM h5_institution_applications GROUP BY institution_id HAVING COUNT(store_id)=COUNT(*) AND COUNT(DISTINCT store_id)=1) grouped ON grouped.institution_id=org.id
JOIN (SELECT store_id FROM h5_institution_applications GROUP BY store_id HAVING COUNT(DISTINCT institution_id)=1) single_org ON single_org.store_id=grouped.site
JOIN h5_stores site ON site.id=grouped.site AND site.owner_user_id=org.owner_user_id
SET org.site_key=site.id WHERE org.site_key IS NULL;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='h5_institution_applications' AND column_name='source_application_id'), 'DO 0',
 'ALTER TABLE h5_institution_applications ADD COLUMN registered_name VARCHAR(120) NULL, ADD COLUMN public_details VARCHAR(800) NOT NULL DEFAULT '''', ADD COLUMN source_application_id CHAR(36) NULL, ADD UNIQUE KEY qualification_split(source_application_id,type), ADD FOREIGN KEY(source_application_id) REFERENCES h5_institution_applications(id) ON DELETE SET NULL');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;
