CREATE TABLE IF NOT EXISTS h5_home_promotions (
  item_id CHAR(36) NOT NULL PRIMARY KEY,
  placement ENUM('deal','hot') NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  reference_cents INT UNSIGNED NULL,
  KEY promotion_period (placement, ends_on, starts_on),
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
