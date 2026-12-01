SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='h5_stores' AND column_name='logo_version'), 'DO 0',
  'ALTER TABLE h5_stores ADD COLUMN logo_version CHAR(16) NULL, ADD COLUMN logo_image MEDIUMBLOB NULL');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;
