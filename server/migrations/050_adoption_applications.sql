CREATE TABLE IF NOT EXISTS h5_adoption_cases (
  item_id CHAR(36) PRIMARY KEY,
  pet_name VARCHAR(60) NOT NULL DEFAULT '',
  pet_type ENUM('cat','dog','rabbit','other') NULL,
  city VARCHAR(60) NOT NULL DEFAULT '',
  requirements VARCHAR(500) NOT NULL DEFAULT '',
  status ENUM('open','matching','adopted') NOT NULL DEFAULT 'open',
  selected_user_id CHAR(36) NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 0,
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE,
  FOREIGN KEY (selected_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_adoption_requests (
  item_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  note VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (item_id,user_id),
  INDEX adoption_inbox (item_id,created_at,user_id),
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
