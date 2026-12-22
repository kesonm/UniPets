-- Deleting a pet, reference photo or generation must not reset either account limit.
CREATE TABLE IF NOT EXISTS desk_pet_usage (
  generation_id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  INDEX idx_desk_pet_usage_user (user_id, created_at),
  INDEX idx_desk_pet_usage_completed (user_id, completed),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO desk_pet_usage (generation_id, user_id, created_at, completed)
SELECT id, user_id, created_at, status='completed' FROM desk_pet_generations
WHERE status IN ('completed','queued','running') OR created_at>=UTC_TIMESTAMP(3)-INTERVAL 1 DAY;
