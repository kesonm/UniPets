CREATE TABLE IF NOT EXISTS h5_institutions (
  id CHAR(36) PRIMARY KEY,
  owner_user_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  UNIQUE KEY (owner_user_id,name),
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_institution_applications (
  id CHAR(36) PRIMARY KEY,
  institution_id CHAR(36) NOT NULL,
  type ENUM('merchant','hospital','rescue','charity','school') NOT NULL,
  store_id CHAR(36) NULL,
  site_address VARCHAR(160) NULL,
  site_latitude DECIMAL(10,7) NULL,
  site_longitude DECIMAL(10,7) NULL,
  phone VARCHAR(40) NOT NULL,
  reference_no VARCHAR(120) NOT NULL,
  notes VARCHAR(800) NOT NULL,
  status ENUM('pending','approved','rejected','revoked','withdrawn') NOT NULL DEFAULT 'pending',
  reason VARCHAR(400) NOT NULL DEFAULT '',
  submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reviewed_at DATETIME(3) NULL,
  reviewed_by CHAR(36) NULL,
  active_site VARCHAR(36) GENERATED ALWAYS AS
    (CASE WHEN status IN ('pending','approved') THEN COALESCE(store_id,'-') END) STORED,
  UNIQUE KEY institution_active_type (institution_id,type,active_site),
  UNIQUE KEY site_active_type (store_id,type,active_site),
  INDEX (status,submitted_at,id),
  FOREIGN KEY (institution_id) REFERENCES h5_institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (store_id) REFERENCES h5_stores(id),
  FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_institution_proofs (
  application_id CHAR(36) NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  image MEDIUMBLOB NOT NULL,
  PRIMARY KEY (application_id,position),
  FOREIGN KEY (application_id) REFERENCES h5_institution_applications(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @institution_columns = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='h5_catalog_items' AND column_name='institution_application_id'), 'DO 0',
  'ALTER TABLE h5_catalog_items
    ADD COLUMN institution_application_id CHAR(36) NULL,
    ADD COLUMN institution_content VARCHAR(24) NULL,
    ADD COLUMN institution_latitude DECIMAL(8,6) NULL,
    ADD COLUMN institution_longitude DECIMAL(9,6) NULL,
    ADD COLUMN institution_request_key VARCHAR(64) NULL,
    ADD UNIQUE KEY institution_submission (institution_application_id,institution_request_key),
    ADD FOREIGN KEY (institution_application_id) REFERENCES h5_institution_applications(id)');
PREPARE institution_stmt FROM @institution_columns;
EXECUTE institution_stmt;
DEALLOCATE PREPARE institution_stmt;

CREATE TABLE IF NOT EXISTS h5_institution_content_images (
  item_id CHAR(36) NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  image MEDIUMBLOB NOT NULL,
  PRIMARY KEY (item_id,position),
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
