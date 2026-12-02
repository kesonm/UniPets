CREATE TABLE IF NOT EXISTS h5_product_images (
  item_id CHAR(36) NOT NULL,
  slot ENUM('main', 'detail') NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  image MEDIUMBLOB NOT NULL,
  PRIMARY KEY (item_id, slot, position),
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_product_skus (
  id CHAR(36) NOT NULL PRIMARY KEY,
  item_id CHAR(36) NOT NULL,
  name VARCHAR(80) NOT NULL,
  price_cents INT UNSIGNED NOT NULL,
  stock INT UNSIGNED NOT NULL DEFAULT 0,
  position TINYINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_h5_product_skus_item (item_id, position),
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS h5_product_reviews (
  id CHAR(36) NOT NULL PRIMARY KEY,
  item_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  rating ENUM('good', 'bad') NOT NULL,
  content VARCHAR(500) NOT NULL,
  sku_name VARCHAR(80) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_h5_product_reviews_item (item_id, rating, created_at DESC),
  FOREIGN KEY (item_id) REFERENCES h5_catalog_items(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE h5_order_items
  ADD COLUMN sku_key VARCHAR(36) NOT NULL DEFAULT '' AFTER item_id,
  ADD COLUMN sku_id CHAR(36) NULL AFTER sku_key,
  ADD COLUMN sku_name VARCHAR(80) NULL AFTER title,
  ADD KEY idx_h5_order_items_item (item_id),
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (order_id, item_id, sku_key);

ALTER TABLE h5_store_draft_images
  ADD COLUMN slot ENUM('main', 'detail') NOT NULL DEFAULT 'main' AFTER draft_id,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (draft_id, slot, position);
