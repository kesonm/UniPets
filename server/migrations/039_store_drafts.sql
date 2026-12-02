CREATE TABLE IF NOT EXISTS h5_store_drafts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  store_id CHAR(36) NOT NULL,
  kind ENUM('product', 'service', 'job', 'post', 'story') NOT NULL,
  title VARCHAR(160) NOT NULL DEFAULT '',
  excerpt VARCHAR(240) NOT NULL DEFAULT '',
  payload JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_h5_store_drafts_owner (user_id, store_id, updated_at DESC),
  KEY idx_h5_store_drafts_kind (user_id, store_id, kind, updated_at DESC),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (store_id) REFERENCES h5_stores(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_store_draft_images (
  draft_id CHAR(36) NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  image MEDIUMBLOB NOT NULL,
  PRIMARY KEY (draft_id, position),
  FOREIGN KEY (draft_id) REFERENCES h5_store_drafts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
