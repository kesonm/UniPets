CREATE TABLE IF NOT EXISTS h5_partner_applications (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  kind ENUM('franchise','creator','host') NOT NULL,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  note VARCHAR(600) NOT NULL,
  accounts JSON NOT NULL,
  tier ENUM('star','platinum','diamond') NULL,
  fee_cents INT UNSIGNED NOT NULL DEFAULT 0,
  discount_percent TINYINT UNSIGNED NOT NULL DEFAULT 100,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  review_note VARCHAR(300) NOT NULL DEFAULT '',
  payment_reference VARCHAR(120) NULL UNIQUE,
  reviewer_id CHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY (user_id,kind),
  INDEX (status,created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_daily_checkins (
  user_id CHAR(36) NOT NULL,
  day DATE NOT NULL,
  PRIMARY KEY (user_id, day),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE h5_catalog_items ADD COLUMN reward_points INT UNSIGNED NULL;
ALTER TABLE h5_orders ADD COLUMN points_spent INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN discount_percent TINYINT UNSIGNED NOT NULL DEFAULT 100;
