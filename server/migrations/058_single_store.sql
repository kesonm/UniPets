CREATE TABLE IF NOT EXISTS h5_store_aliases (
  kind ENUM('store','org','qualification') NOT NULL,
  old_id CHAR(36) NOT NULL,
  store_id CHAR(36) NOT NULL,
  PRIMARY KEY(kind,old_id),
  FOREIGN KEY(store_id) REFERENCES h5_stores(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='h5_stores' AND column_name='public_number'),'DO 0','ALTER TABLE h5_stores ADD public_number BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, ADD UNIQUE KEY store_public_number(public_number)');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
ALTER TABLE h5_posts MODIFY pet_id CHAR(36) NULL;
ALTER TABLE h5_stories MODIFY pet_id CHAR(36) NULL;
