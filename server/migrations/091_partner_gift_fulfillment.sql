CREATE TABLE IF NOT EXISTS h5_partner_gifts (
  tier ENUM('star','platinum','diamond') PRIMARY KEY,
  contents VARCHAR(500) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
ALTER TABLE h5_partner_applications
  ADD COLUMN gift_contents VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN delivery_note VARCHAR(180) NOT NULL DEFAULT '',
  ADD COLUMN fulfilled_at DATETIME(3) NULL;
