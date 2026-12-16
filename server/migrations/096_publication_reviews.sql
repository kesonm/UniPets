CREATE TABLE IF NOT EXISTS publication_reviews (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
 kind VARCHAR(24) NOT NULL, source_id VARCHAR(96) NOT NULL, action VARCHAR(40) NOT NULL,
 user_id CHAR(36), store_id CHAR(36), title VARCHAR(512) NOT NULL,
 state ENUM('pending','approved','rejected','blocked','withdrawn') NOT NULL,
 reason VARCHAR(500) NOT NULL DEFAULT '', rule_note VARCHAR(200) NOT NULL DEFAULT '',
 revision INT UNSIGNED NOT NULL DEFAULT 1, submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 reviewed_at DATETIME(3), reviewer_id CHAR(36),
 UNIQUE KEY publication_source(kind,source_id), INDEX queue(state,submitted_at),
 INDEX review_owner(user_id,submitted_at), INDEX review_channel(action,state,submitted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS publication_review_events (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, review_id BIGINT UNSIGNED NOT NULL,
 revision INT UNSIGNED NOT NULL, actor_id CHAR(36), state VARCHAR(24) NOT NULL, reason VARCHAR(500) NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX history(review_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS publication_rules (
 action VARCHAR(40) PRIMARY KEY, mode ENUM('manual','screen') NOT NULL,
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS publication_reports (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, review_id BIGINT UNSIGNED NOT NULL,
 reporter_id CHAR(36) NOT NULL, reason VARCHAR(500) NOT NULL, result VARCHAR(500),
 operator_id CHAR(36), resolved_at DATETIME(3), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX inbox(resolved_at,id), INDEX by_source(review_id,reporter_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_access (
 user_id CHAR(36) PRIMARY KEY, role ENUM('operations','reviewer','finance','support') NOT NULL,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_audit (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, user_id CHAR(36) NOT NULL, method VARCHAR(12) NOT NULL,
 resource VARCHAR(250) NOT NULL, result SMALLINT NOT NULL, created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
 INDEX by_actor(user_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO publication_reviews(kind,source_id,action,user_id,store_id,title,state,submitted_at)
 SELECT 'catalog',i.id,COALESCE(i.institution_content,IF(i.kind='product','goods',IF(i.module='services','nearby',i.module))),
 COALESCE(i.publisher_user_id,s.owner_user_id),i.store_id,i.title,IF(i.published,'approved','blocked'),i.updated_at
 FROM h5_catalog_items i LEFT JOIN h5_stores s ON i.store_id=s.id
 WHERE i.kind<>'group' AND (i.store_id IS NOT NULL OR i.publisher_user_id IS NOT NULL)
 ON DUPLICATE KEY UPDATE id=publication_reviews.id;
INSERT INTO publication_reviews(kind,source_id,action,user_id,store_id,title,state,submitted_at)
 SELECT 'job',j.id,'job',s.owner_user_id,j.store_id,j.title,CASE j.status WHEN 'published' THEN 'approved' WHEN 'closed' THEN 'withdrawn' ELSE j.status END,j.created_at
 FROM h5_store_jobs j LEFT JOIN h5_stores s ON j.store_id=s.id
 ON DUPLICATE KEY UPDATE id=publication_reviews.id;
INSERT INTO publication_reviews(kind,source_id,action,user_id,store_id,title,state,submitted_at)
 SELECT 'activity',a.id,COALESCE(a.performance_type,'offlineActivity'),a.user_id,a.store_id,a.title,IF(a.published,'approved','blocked'),a.created_at FROM h5_offline_activities a
 ON DUPLICATE KEY UPDATE id=publication_reviews.id;
INSERT INTO publication_reviews(kind,source_id,action,user_id,store_id,title,state,submitted_at)
 SELECT 'task',t.id,IF(t.track='pet','petTask','ownerTask'),t.user_id,t.store_id,t.title,IF(t.published,'approved','blocked'),t.created_at FROM h5_education_tasks t
 ON DUPLICATE KEY UPDATE id=publication_reviews.id;
