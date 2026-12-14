ALTER TABLE h5_product_reviews
  ADD COLUMN quality_score TINYINT UNSIGNED NULL CHECK (quality_score BETWEEN 1 AND 5),
  ADD COLUMN accuracy_score TINYINT UNSIGNED NULL CHECK (accuracy_score BETWEEN 1 AND 5),
  ADD COLUMN packaging_score TINYINT UNSIGNED NULL CHECK (packaging_score BETWEEN 1 AND 5),
  ADD COLUMN fulfillment_score TINYINT UNSIGNED NULL CHECK (fulfillment_score BETWEEN 1 AND 5),
  ADD COLUMN value_score TINYINT UNSIGNED NULL CHECK (value_score BETWEEN 1 AND 5);
