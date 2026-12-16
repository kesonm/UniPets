-- Preserve all published records and moderator hides. A private draft has no review entry.
INSERT INTO publication_reviews (kind,source_id,action,user_id,store_id,title,state,submitted_at)
SELECT 'post',id,'post',user_id,store_id,title,IF(hidden_at IS NULL,'approved','blocked'),created_at
  FROM h5_posts
UNION ALL SELECT 'story',id,IF(media_type='video','video','story'),user_id,store_id,title,IF(hidden_at IS NULL,'approved','blocked'),published_at
  FROM h5_stories WHERE published_at IS NOT NULL
UNION ALL SELECT 'postComment',id,'postComment',user_id,NULL,LEFT(body,60),'approved',created_at FROM h5_post_comments
UNION ALL SELECT 'storyComment',id,'storyComment',user_id,NULL,LEFT(body,60),'approved',created_at FROM h5_story_comments
UNION ALL SELECT 'serviceComment',id,'serviceComment',user_id,NULL,LEFT(body,60),'approved',created_at FROM h5_service_comments
UNION ALL SELECT 'productReview',id,'productReview',user_id,NULL,LEFT(content,60),'approved',created_at FROM h5_product_reviews
UNION ALL SELECT 'storeReview',MD5(CONCAT(store_id,':',user_id)),'storeReview',user_id,store_id,COALESCE(NULLIF(LEFT(content,60),''),'门店评分'),'approved',updated_at
  FROM h5_store_reviews
UNION ALL SELECT 'meetup',id,'meetup',owner_id,NULL,title,'approved',UTC_TIMESTAMP(3) FROM h5_pet_meetups
UNION ALL SELECT 'matchProfile',m.pet_id,'matchProfile',p.user_id,NULL,p.name,'approved',m.updated_at
  FROM h5_match_profiles m JOIN pets p ON p.id=m.pet_id
UNION ALL SELECT 'groupMessage',id,'groupMessage',user_id,NULL,LEFT(body,60),'approved',created_at FROM h5_group_messages
ON DUPLICATE KEY UPDATE source_id=publication_reviews.source_id;
