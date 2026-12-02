ALTER TABLE h5_catalog_items
  ADD COLUMN store_category VARCHAR(32) NULL DEFAULT NULL AFTER category,
  ADD KEY idx_h5_catalog_store_category (store_id, kind, published, store_category);
