ALTER TABLE h5_partner_applications
  MODIFY status ENUM('pending','approved','rejected','paused','revoked') NOT NULL DEFAULT 'pending';

CREATE TABLE IF NOT EXISTS h5_partner_plans (
  tier ENUM('star','platinum','diamond') PRIMARY KEY,
  fee_cents INT UNSIGNED NOT NULL,
  discount_percent TINYINT UNSIGNED NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  CHECK (fee_cents > 0 AND discount_percent BETWEEN 1 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO h5_partner_plans (tier,fee_cents,discount_percent)
VALUES ('star',29900,88),('platinum',98000,78),('diamond',480000,68);

CREATE TABLE IF NOT EXISTS h5_points_rule (
  id TINYINT UNSIGNED PRIMARY KEY,
  daily_points INT UNSIGNED NOT NULL,
  CHECK (daily_points BETWEEN 1 AND 100000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO h5_points_rule (id,daily_points) VALUES (1,10);

CREATE TABLE IF NOT EXISTS h5_partner_history (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  application_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  kind ENUM('franchise','creator','host') NOT NULL,
  action VARCHAR(60) NOT NULL,
  status VARCHAR(20) NOT NULL,
  tier VARCHAR(20),
  discount_percent TINYINT UNSIGNED NOT NULL,
  fee_cents INT UNSIGNED NOT NULL,
  operator_id CHAR(36),
  reason VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY partner_events (user_id,kind,id),
  KEY application_events (application_id,id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO h5_partner_history
  (application_id,user_id,kind,action,status,tier,discount_percent,fee_cents,operator_id,reason,created_at)
SELECT a.id,a.user_id,a.kind,'迁入原有申请',a.status,a.tier,a.discount_percent,a.fee_cents,
       a.reviewer_id,a.review_note,COALESCE(a.reviewed_at,a.created_at)
FROM h5_partner_applications a
WHERE NOT EXISTS (SELECT 1 FROM h5_partner_history e WHERE e.application_id=a.id);
