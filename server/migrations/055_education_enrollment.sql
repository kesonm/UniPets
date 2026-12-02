ALTER TABLE h5_education_tasks
  MODIFY COLUMN stage ENUM('kindergarten', 'primary', 'advanced', 'novice', 'homecare', 'career') NOT NULL,
  ADD COLUMN price_cents INT UNSIGNED NOT NULL DEFAULT 0 AFTER badge_name,
  ADD COLUMN duration_label VARCHAR(40) NOT NULL DEFAULT '' AFTER price_cents,
  ADD COLUMN certificate_title VARCHAR(80) NOT NULL DEFAULT '' AFTER duration_label;

CREATE TABLE IF NOT EXISTS h5_education_enrollments (
  id CHAR(36) PRIMARY KEY,
  task_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  pet_id CHAR(36) NULL,
  subject_key VARCHAR(36) NOT NULL,
  paid_cents INT UNSIGNED NOT NULL DEFAULT 0,
  payment_status ENUM('paid', 'free') NOT NULL DEFAULT 'paid',
  certificate_no VARCHAR(40) NOT NULL DEFAULT '',
  note VARCHAR(300) NOT NULL DEFAULT '',
  enrolled_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_edu_enroll (task_id, user_id, subject_key),
  INDEX idx_edu_enroll_user (user_id, subject_key, enrolled_at),
  CONSTRAINT fk_edu_enroll_task FOREIGN KEY (task_id) REFERENCES h5_education_tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_edu_enroll_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_edu_enroll_pet FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
