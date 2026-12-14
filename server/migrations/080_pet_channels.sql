INSERT IGNORE INTO h5_service_categories (id,label,position) VALUES ('trimming','宠物修剪',15);
SET @pet_channel_ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='h5_offline_activities' AND column_name='performance_type'),'DO 0',
  'ALTER TABLE h5_offline_activities ADD performance_type VARCHAR(16) NULL, ADD INDEX idx_performance_start (performance_type,starts_at)');
PREPARE pet_channel_stmt FROM @pet_channel_ddl;
EXECUTE pet_channel_stmt;
DEALLOCATE PREPARE pet_channel_stmt;
SET @pet_channel_ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='h5_offline_activity_signups' AND column_name='participant_role'),'DO 0',
  'ALTER TABLE h5_offline_activity_signups ADD participant_role VARCHAR(16) NULL');
PREPARE pet_channel_stmt FROM @pet_channel_ddl;
EXECUTE pet_channel_stmt;
DEALLOCATE PREPARE pet_channel_stmt;
CREATE TABLE IF NOT EXISTS h5_travel_bookings (
  id CHAR(36) PRIMARY KEY,
  item_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  pet_id CHAR(36) NOT NULL,
  pet_name VARCHAR(100) NOT NULL,
  travel_day DATE NOT NULL,
  checkout_day DATE NULL,
  phone VARCHAR(32) NOT NULL,
  details VARCHAR(500) NOT NULL,
  status ENUM('requested','accepted','started','completed','cancelled') NOT NULL DEFAULT 'requested',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_travel_booking_item (item_id,created_at),
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
UPDATE h5_catalog_items SET category='disclosure' WHERE institution_content='projectNews' AND module='charity';
