-- Keep the first sample in the existing per-species table. The remaining
-- samples belong to the same identity and are removed with that identity.
CREATE TABLE IF NOT EXISTS pet_identity_samples (
  pet_id CHAR(36) NOT NULL,
  sample_index TINYINT UNSIGNED NOT NULL,
  species ENUM('dog','cat') NOT NULL,
  capture_digest BINARY(32) NOT NULL,
  feature_version VARCHAR(96) CHARACTER SET ascii NOT NULL,
  nose_template BLOB NOT NULL,
  PRIMARY KEY (pet_id,sample_index),
  UNIQUE KEY unique_species_capture (species,capture_digest),
  FOREIGN KEY (pet_id) REFERENCES pet_identities(pet_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Optimistic check for concurrent enrollments across accounts. Never hold
-- the issuance lock or a transaction while the vision worker runs.
CREATE TABLE IF NOT EXISTS pet_identity_revisions (
  species ENUM('dog','cat') PRIMARY KEY,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO pet_identity_revisions (species) VALUES ('dog'),('cat');
