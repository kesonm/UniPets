ALTER TABLE h5_catalog_items
  ADD COLUMN original_price_cents INT UNSIGNED NULL AFTER price_cents;

ALTER TABLE h5_product_skus
  ADD COLUMN original_price_cents INT UNSIGNED NULL AFTER price_cents;
