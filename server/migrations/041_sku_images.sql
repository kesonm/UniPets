ALTER TABLE h5_product_skus
  ADD COLUMN image MEDIUMBLOB NULL AFTER position;

ALTER TABLE h5_store_draft_images
  MODIFY COLUMN slot ENUM('main', 'detail', 'sku') NOT NULL DEFAULT 'main';
