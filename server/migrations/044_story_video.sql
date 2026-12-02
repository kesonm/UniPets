ALTER TABLE h5_stories
  ADD COLUMN media_type ENUM('article', 'video') NOT NULL DEFAULT 'article' AFTER category,
  ADD COLUMN video_key VARCHAR(64) NULL AFTER cover_asset_id,
  ADD COLUMN video_duration INT UNSIGNED NULL AFTER video_key,
  ADD COLUMN video_size INT UNSIGNED NULL AFTER video_duration,
  ADD INDEX idx_h5_stories_media_pub (media_type, published_at);
