-- The migration helper handles existing foreign keys and backfills legacy application IDs.
CREATE TABLE IF NOT EXISTS h5_qualification_permissions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  qualification_type VARCHAR(32) NOT NULL,
  action VARCHAR(40) NOT NULL,
  priority TINYINT UNSIGNED NOT NULL,
  enabled BOOLEAN NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY permission_action_type (action,qualification_type),
  KEY active_permissions (qualification_type,enabled,action,priority),
  CHECK (priority BETWEEN 1 AND 99)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_store_permission_history (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  store_id CHAR(36) NULL,
  operator_id CHAR(36) NULL,
  action VARCHAR(80) NOT NULL,
  qualification_type VARCHAR(32) NULL,
  reason VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY store_history (store_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
