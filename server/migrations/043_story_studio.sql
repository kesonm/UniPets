ALTER TABLE h5_stories
  ADD COLUMN category ENUM('daily', 'storybook', 'guide', 'funny') NOT NULL DEFAULT 'daily' AFTER title;

CREATE TABLE IF NOT EXISTS h5_story_scene_images (
  story_id CHAR(36) NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  image MEDIUMBLOB NOT NULL,
  PRIMARY KEY (story_id, position),
  FOREIGN KEY (story_id) REFERENCES h5_stories(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_story_comments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  story_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  body VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_h5_story_comments_story (story_id, created_at DESC),
  FOREIGN KEY (story_id) REFERENCES h5_stories(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
