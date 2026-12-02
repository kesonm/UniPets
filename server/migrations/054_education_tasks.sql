CREATE TABLE IF NOT EXISTS h5_education_tasks (
  id CHAR(36) PRIMARY KEY,
  qualification_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  track ENUM('pet', 'owner') NOT NULL,
  stage ENUM('kindergarten', 'primary', 'advanced', 'novice', 'career') NOT NULL,
  title VARCHAR(120) NOT NULL,
  summary VARCHAR(500) NOT NULL DEFAULT '',
  badge_name VARCHAR(60) NOT NULL DEFAULT '',
  steps JSON NOT NULL,
  cover_image MEDIUMBLOB NULL,
  published TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_edu_tasks_browse (published, track, stage, updated_at),
  INDEX idx_edu_tasks_qual (qualification_id, updated_at),
  CONSTRAINT fk_edu_tasks_qual FOREIGN KEY (qualification_id) REFERENCES h5_institution_applications(id) ON DELETE CASCADE,
  CONSTRAINT fk_edu_tasks_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_education_task_checkins (
  id CHAR(36) PRIMARY KEY,
  task_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  pet_id CHAR(36) NULL,
  subject_key VARCHAR(36) NOT NULL,
  step_index TINYINT UNSIGNED NOT NULL,
  note VARCHAR(300) NOT NULL DEFAULT '',
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_edu_checkin (task_id, user_id, subject_key, step_index),
  INDEX idx_edu_checkin_user (user_id, subject_key, task_id),
  CONSTRAINT fk_edu_checkin_task FOREIGN KEY (task_id) REFERENCES h5_education_tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_edu_checkin_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_edu_checkin_pet FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
