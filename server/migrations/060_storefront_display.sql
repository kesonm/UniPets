CREATE TABLE IF NOT EXISTS h5_storefront_display (
  store_id CHAR(36) NOT NULL PRIMARY KEY,
  quick_sections JSON NOT NULL,
  featured_kind VARCHAR(16) NULL,
  featured_id CHAR(36) NULL,
  FOREIGN KEY (store_id) REFERENCES h5_stores(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
