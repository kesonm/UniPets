-- Temporary callback context only. No order, enrollment, ticket or inventory is created here.
CREATE TABLE IF NOT EXISTS h5_checkout_cache (
  trade_no CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  scope_key VARCHAR(120) NOT NULL,
  context JSON NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  check_after DATETIME(3) NOT NULL,
  UNIQUE KEY checkout_scope (user_id,scope_key),
  INDEX checkout_due (check_after)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Only verified successful WeChat transactions enter this ledger.
CREATE TABLE IF NOT EXISTS h5_wechat_receipts (
  trade_no CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  transaction_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  user_id CHAR(36) NOT NULL,
  kind ENUM('cart','activity','course') NOT NULL,
  business_id CHAR(36),
  total_cents INT UNSIGNED NOT NULL,
  result JSON NOT NULL,
  refund_state ENUM('requested','processing','refunded','exception') DEFAULT NULL,
  check_after DATETIME(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX receipt_business (kind,business_id,user_id),
  INDEX receipt_due (check_after)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
