-- Keep the receipt ledger authoritative. Audit entries are written in the business transaction.
CREATE TABLE IF NOT EXISTS h5_commerce_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  resource VARCHAR(24) NOT NULL,
  record_id VARCHAR(36) NOT NULL,
  operator_id CHAR(36) NOT NULL,
  operation VARCHAR(48) NOT NULL,
  reason VARCHAR(400) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY commerce_record (resource,record_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_activity_redemptions (
  signup_id CHAR(36) PRIMARY KEY,
  operator_id CHAR(36) NOT NULL,
  checked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (signup_id) REFERENCES h5_offline_activity_signups(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
