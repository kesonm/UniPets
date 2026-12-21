ALTER TABLE h5_pet_health
  MODIFY COLUMN kind ENUM('case','diagnosis','exam','consultation','medicine','care') NOT NULL,
  ADD COLUMN hospital VARCHAR(120) NULL AFTER title,
  ADD COLUMN doctor VARCHAR(60) NULL AFTER hospital,
  ADD COLUMN diagnosis VARCHAR(500) NULL AFTER doctor,
  ADD COLUMN treatment VARCHAR(1000) NULL AFTER diagnosis;

ALTER TABLE h5_travel_bookings
  ADD COLUMN pet_identity_number VARCHAR(32) NULL AFTER pet_name,
  ADD INDEX idx_travel_booking_pet (pet_id, travel_day);
