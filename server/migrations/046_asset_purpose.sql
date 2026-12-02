ALTER TABLE assets
  ADD COLUMN purpose ENUM('album', 'post') NOT NULL DEFAULT 'album' AFTER kind,
  ADD INDEX idx_assets_user_pet_purpose (user_id, pet_id, purpose, kind);

UPDATE assets a
JOIN pets p ON p.id = a.pet_id
SET a.purpose = 'post'
WHERE a.kind = 'photo'
  AND a.id <> COALESCE(p.avatar_asset_id, '')
  AND a.name LIKE 'AI 示意图%';
