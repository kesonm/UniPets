import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from './auth.js'
import { catalogProductHasCover, catalogProvider, catalogStore, catalogVisible, servicePostScope, servicePostVisible } from './catalog.js'
import { activityAuthorized, taskAuthorized } from './institution-access.js'
import { publicName } from './qualification-profile.js'
import { jobEmployerName, publicStoreJobScope, storeJobsFrom } from './h5-jobs.js'
import { activityFrom } from './h5-activities.js'
import { taskFrom } from './h5-education.js'
import { rows } from './db.js'

export const h5MyContentRouter = Router()
const tabs = z.enum(['published','likes','favorites','receivedLikes'])
type Tab = z.infer<typeof tabs>
const pageSize = 20
const publicStory = 's.published_at IS NOT NULL AND s.hidden_at IS NULL'

const postJoins = `LEFT JOIN pets pet ON pet.id=p.pet_id
  LEFT JOIN users u ON u.id=p.user_id
  LEFT JOIN h5_stores st ON st.id=p.store_id AND st.enabled=TRUE`
const storyJoins = `LEFT JOIN pets pet ON pet.id=s.pet_id
  LEFT JOIN users u ON u.id=s.user_id
  LEFT JOIN h5_stores st ON st.id=s.store_id AND st.enabled=TRUE`

const postFields = `'post' AS kind,p.id,p.title,p.hidden_at IS NULL AS visible,
  (p.asset_id IS NOT NULL) AS hasImage,u.display_name AS author,pet.name AS petName,
  IF(st.id IS NOT NULL,p.store_id,NULL) AS storeId,st.name AS storeName,
  (SELECT COUNT(*) FROM h5_reactions lr WHERE lr.post_id=p.id AND lr.kind='like') AS likes,
  NULL AS priceCents,p.created_at AS createdAt`

const storyFields = `'story' AS kind,s.id,s.title,s.hidden_at IS NULL AS visible,
  (EXISTS(SELECT 1 FROM assets a WHERE a.id=s.cover_asset_id AND a.kind='photo' AND a.pet_id=s.pet_id AND a.user_id=s.user_id)
    OR EXISTS(SELECT 1 FROM h5_story_scene_images img WHERE img.story_id=s.id)) AS hasImage,
  u.display_name AS author,pet.name AS petName,
  IF(st.id IS NOT NULL,s.store_id,NULL) AS storeId,st.name AS storeName,
  (SELECT COUNT(*) FROM h5_story_reactions lr WHERE lr.story_id=s.id AND lr.kind='like') AS likes,
  NULL AS priceCents,s.published_at AS createdAt`

const serviceFields = `'service' AS kind,i.id,i.title,COALESCE((${servicePostVisible}),FALSE) AS visible,
  EXISTS(SELECT 1 FROM h5_service_post_images img WHERE img.item_id=i.id) AS hasImage,
  store.name AS author,NULL AS petName,store.id AS storeId,store.name AS storeName,
  (SELECT COUNT(*) FROM h5_service_likes lr WHERE lr.item_id=i.id) AS likes,
  i.price_cents AS priceCents,i.updated_at AS createdAt`

const postGroupedFields = `'post' AS kind,p.id,p.title,TRUE AS visible,
  (p.asset_id IS NOT NULL) AS hasImage,ANY_VALUE(u.display_name) AS author,ANY_VALUE(pet.name) AS petName,
  IF(ANY_VALUE(st.id) IS NOT NULL,p.store_id,NULL) AS storeId,ANY_VALUE(st.name) AS storeName,
  (SELECT COUNT(*) FROM h5_reactions lr WHERE lr.post_id=p.id AND lr.kind='like') AS likes,
  NULL AS priceCents,p.created_at AS createdAt`

const storyGroupedFields = `'story' AS kind,s.id,s.title,TRUE AS visible,
  (EXISTS(SELECT 1 FROM assets a WHERE a.id=s.cover_asset_id AND a.kind='photo' AND a.pet_id=s.pet_id AND a.user_id=s.user_id)
    OR EXISTS(SELECT 1 FROM h5_story_scene_images img WHERE img.story_id=s.id)) AS hasImage,
  ANY_VALUE(u.display_name) AS author,ANY_VALUE(pet.name) AS petName,
  IF(ANY_VALUE(st.id) IS NOT NULL,s.store_id,NULL) AS storeId,ANY_VALUE(st.name) AS storeName,
  (SELECT COUNT(*) FROM h5_story_reactions lr WHERE lr.story_id=s.id AND lr.kind='like') AS likes,
  NULL AS priceCents,s.published_at AS createdAt`

const serviceGroupedFields = `'service' AS kind,i.id,i.title,TRUE AS visible,
  EXISTS(SELECT 1 FROM h5_service_post_images img WHERE img.item_id=i.id) AS hasImage,
  ANY_VALUE(store.name) AS author,NULL AS petName,ANY_VALUE(store.id) AS storeId,ANY_VALUE(store.name) AS storeName,
  (SELECT COUNT(*) FROM h5_service_likes lr WHERE lr.item_id=i.id) AS likes,
  i.price_cents AS priceCents,i.updated_at AS createdAt`

function activity(tab: Tab, owner: string) {
  if (tab === 'published') return {
    sql:`SELECT ${postFields},p.created_at AS activityAt,NULL AS module,NULL AS contentType,NULL AS qualificationId
        FROM h5_posts p ${postJoins} WHERE p.user_id=?
      UNION ALL SELECT ${storyFields},s.published_at,NULL,NULL,NULL FROM h5_stories s ${storyJoins}
        WHERE s.user_id=? AND s.published_at IS NOT NULL
      UNION ALL SELECT ${serviceFields},i.updated_at,i.module,NULL,i.institution_application_id FROM h5_catalog_items i ${catalogStore}
        WHERE i.publisher_user_id=? AND ${servicePostScope}
      UNION ALL SELECT IF(i.kind='product','product','catalog'),i.id,i.title,(${catalogVisible}),
        IF(i.kind='product',${catalogProductHasCover},EXISTS(SELECT 1 FROM h5_institution_content_images img WHERE img.item_id=i.id)),
        ${catalogProvider},NULL,i.store_id,store.name,NULL,i.price_cents,i.updated_at,i.updated_at,i.module,i.institution_content,i.institution_application_id
        FROM h5_catalog_items i ${catalogStore}
        WHERE (i.publisher_user_id=? OR (i.publisher_user_id IS NULL AND i.kind='product' AND store.owner_user_id=?))
        AND ((i.kind='product' AND i.published=TRUE) OR
          (i.kind<>'product' AND i.institution_content IS NOT NULL AND NOT (${servicePostScope})))
      UNION ALL SELECT 'job',j.id,j.title,(${publicStoreJobScope}),
        EXISTS(SELECT 1 FROM h5_store_job_images img WHERE img.job_id=j.id),${jobEmployerName},NULL,j.store_id,s.name,NULL,NULL,
        j.published_at,j.published_at,NULL,NULL,j.qualification_id FROM ${storeJobsFrom}
        WHERE COALESCE(org.owner_user_id,s.owner_user_id)=? AND j.published_at IS NOT NULL AND j.internal_demo=FALSE
      UNION ALL SELECT 'task',t.id,t.title,(t.published=1 AND ${taskAuthorized}),t.cover_image IS NOT NULL,
        ${publicName},NULL,t.store_id,site.name,NULL,t.price_cents,t.created_at,t.created_at,NULL,NULL,a.id ${taskFrom} WHERE t.user_id=?
      UNION ALL SELECT 'activity',act.id,act.title,(act.published=1 AND ${activityAuthorized}),
        EXISTS(SELECT 1 FROM h5_offline_activity_images img WHERE img.activity_id=act.id),
        ${publicName},NULL,act.store_id,site.name,NULL,act.price_cents,act.created_at,act.created_at,NULL,NULL,a.id ${activityFrom} WHERE act.user_id=?`,
    values:[owner,owner,owner,owner,owner,owner,owner,owner],
  }
  if (tab === 'receivedLikes') return {
    sql:`SELECT ${postGroupedFields},p.created_at AS activityAt,COUNT(*) AS receivedLikes
      FROM h5_posts p ${postJoins} JOIN h5_reactions r ON r.post_id=p.id AND r.kind='like' AND r.user_id<>p.user_id
      WHERE p.user_id=? AND p.hidden_at IS NULL GROUP BY p.id
      UNION ALL SELECT ${storyGroupedFields},s.published_at AS activityAt,COUNT(*) AS receivedLikes
      FROM h5_stories s ${storyJoins} JOIN h5_story_reactions r ON r.story_id=s.id AND r.kind='like' AND r.user_id<>s.user_id
      WHERE s.user_id=? AND ${publicStory} GROUP BY s.id
      UNION ALL SELECT ${serviceGroupedFields},i.updated_at AS activityAt,COUNT(*) AS receivedLikes
      FROM h5_catalog_items i ${catalogStore} JOIN h5_service_likes r ON r.item_id=i.id AND r.user_id<>i.publisher_user_id
      WHERE i.publisher_user_id=? AND ${servicePostVisible} GROUP BY i.id`,
    values:[owner,owner,owner],
  }
  const kind = tab === 'likes' ? 'like' : 'favorite'
  const reactions = `SELECT ${postFields},r.created_at AS activityAt
    FROM h5_reactions r JOIN h5_posts p ON p.id=r.post_id ${postJoins} WHERE r.user_id=? AND r.kind=? AND p.hidden_at IS NULL
    UNION ALL SELECT ${storyFields},s.published_at AS activityAt FROM h5_story_reactions r
      JOIN h5_stories s ON s.id=r.story_id ${storyJoins} WHERE r.user_id=? AND r.kind=? AND ${publicStory}`
  const values = [owner,kind,owner,kind]
  return tab === 'likes' ? {
    sql:`${reactions} UNION ALL SELECT ${serviceFields},i.updated_at AS activityAt
      FROM h5_service_likes r JOIN h5_catalog_items i ON i.id=r.item_id ${catalogStore}
      WHERE r.user_id=? AND ${servicePostVisible}`,
    values:[...values,owner],
  } : {sql:reactions,values}
}

h5MyContentRouter.get('/posts/mine/counts', requireAuth, async (req,res) => {
  const counts = await Promise.all(tabs.options.map(async tab => {
    const {sql,values} = activity(tab,req.user.id)
    const total = tab === 'receivedLikes' ? 'COALESCE(SUM(receivedLikes),0)' : 'COUNT(*)'
    const [result] = await rows<{count:number|string}>(`SELECT ${total} AS count FROM (${sql}) AS entries`, values)
    return [tab,Number(result.count)] as const
  }))
  res.json({counts:Object.fromEntries(counts)})
})

h5MyContentRouter.get('/posts/mine', requireAuth, async (req,res) => {
  const {tab,page} = z.object({
    tab:tabs.default('published'),page:z.coerce.number().int().min(1).max(10_000).default(1),
  }).parse(req.query)
  const {sql,values} = activity(tab,req.user.id)
  const order = tab === 'receivedLikes' ? 'receivedLikes DESC,activityAt DESC,kind,id DESC' : 'activityAt DESC,kind,id DESC'
  const items = await rows(`${sql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...values,pageSize+1,(page-1)*pageSize])
  res.json({items:items.slice(0,pageSize),hasMore:page < 10_000 && items.length > pageSize})
})
