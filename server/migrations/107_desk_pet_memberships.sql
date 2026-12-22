-- Give existing accounts one trial from rollout. New accounts use users.created_at.
CREATE TABLE IF NOT EXISTS desk_pet_trial_starts (
  user_id CHAR(36) PRIMARY KEY,
  starts_at DATETIME(3) NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO desk_pet_trial_starts (user_id,starts_at)
SELECT id,UTC_TIMESTAMP(3) FROM users;

CREATE TABLE IF NOT EXISTS desk_pet_grants (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  months TINYINT UNSIGNED NOT NULL,
  payment_ref VARCHAR(80) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL UNIQUE,
  amount_cents INT UNSIGNED NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by CHAR(36) NOT NULL,
  revoked_at DATETIME(3) NULL,
  revoked_by CHAR(36) NULL,
  reason VARCHAR(100) NULL,
  INDEX idx_desk_pet_grants_user (user_id,revoked_at,expires_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CHECK (months IN (1,12) AND amount_cents>0 AND expires_at>starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
