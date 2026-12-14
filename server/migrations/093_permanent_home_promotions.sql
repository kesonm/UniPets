ALTER TABLE h5_home_promotions
  ADD COLUMN slot_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ADD UNIQUE KEY promotion_slot (slot_id),
  ADD KEY promotion_list (placement, slot_id);
