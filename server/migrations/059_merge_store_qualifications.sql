SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='h5_stores' AND index_name='one_store_per_account'),'DO 0','ALTER TABLE h5_stores ADD UNIQUE KEY one_store_per_account(owner_user_id)');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
