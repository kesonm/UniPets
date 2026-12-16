import type { Response } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { photoThumbnail, storagePath } from './assets.js'
import { rows } from './db.js'
import { HttpError } from './errors.js'
import { requirePublishingStore } from './h5-storefront.js'
import { submitReview, withdrawReview } from './review-core.js'

// Store reviews have a composite key. Hash the persisted values, not the user's spelling of a UUID.
export const storeReviewKey = "MD5(CONCAT(r.store_id,':',r.user_id))"
const sources = {
  postComment: ['h5_post_comments', 'r.id', "CONCAT('动态 · ',(SELECT title FROM h5_posts WHERE id=r.post_id),CHAR(10),r.body)"],
  storyComment: ['h5_story_comments', 'r.id', "CONCAT('创作 · ',(SELECT title FROM h5_stories WHERE id=r.story_id),CHAR(10),r.body)"],
  serviceComment: ['h5_service_comments', 'r.id', "CONCAT('服务 · ',(SELECT title FROM h5_catalog_items WHERE id=r.item_id),CHAR(10),r.body)"],
  productReview: ['h5_product_reviews', 'r.id', `CONCAT_WS(CHAR(10),(SELECT title FROM h5_catalog_items WHERE id=r.item_id),
    r.sku_name,IF(r.rating='good','好评','差评'),IF(r.quality_score IS NULL,NULL,CONCAT('质量 / 描述 / 包装 / 履约 / 性价比  ',
      CONCAT_WS(' · ',r.quality_score,r.accuracy_score,r.packaging_score,r.fulfillment_score,r.value_score))),r.content)`],
  storeReview: ['h5_store_reviews', storeReviewKey, `CONCAT('质量 / 态度 / 卫生 / 性价比 / 准确性  ',
    CONCAT_WS(' · ',r.quality,r.attitude,r.hygiene,r.value_score,r.accuracy),CHAR(10),r.content)`],
  meetup: ['h5_pet_meetups', 'r.id', `CONCAT_WS(CHAR(10),r.venue,DATE_FORMAT(r.starts_at+INTERVAL 8 HOUR,'%Y-%m-%d %H:%i'),CONCAT(r.capacity,' 人'))`],
  matchProfile: ['h5_match_profiles', 'r.pet_id', "CONCAT_WS(CHAR(10),r.area,CASE r.intent WHEN 'friends' THEN '交友' WHEN 'dating' THEN '相亲' ELSE '交友与相亲' END,r.introduction)"],
  groupMessage: ['h5_group_messages', 'r.id', "CONCAT('社群 · ',(SELECT title FROM h5_catalog_items WHERE id=r.group_id),CHAR(10),r.body)"],
} as const

export function communityVisible(kind: keyof typeof sources, idExpression: string) {
  // Untracked legacy rows remain readable. A pending, rejected or removed item must not affect totals.
  return `NOT EXISTS (SELECT 1 FROM publication_reviews pr
    WHERE pr.kind='${kind}' AND pr.source_id=${idExpression} AND pr.state<>'approved')`
}

export function submitCommunityText(conn: PoolConnection, kind: keyof typeof sources, id: string, userId: string, body: string,
  title = Array.from(body).slice(0,60).join(''), storeId?: string) {
  return submitReview(conn,{kind,sourceId:id,action:kind,userId,title,body,storeId})
}

function getSource(kind: string) {
  if (!Object.hasOwn(sources,kind)) throw new HttpError(409,'不支持的审核类型')
  return sources[kind as keyof typeof sources]
}
export async function setCommunityVisibility(conn: PoolConnection,kind: string,sourceId: string,visible: boolean) {
  if (kind === 'post' || kind === 'story') {
    const table = kind === 'post' ? 'h5_posts' : 'h5_stories'
    const [[source]] = await conn.execute<RowDataPacket[]>(`SELECT user_id,store_id ${kind==='story' ? ',media_type,video_key' : ''} FROM ${table}
      WHERE id=? ${kind==='story' ? 'AND published_at IS NOT NULL' : ''} FOR UPDATE`,[sourceId])
    if (!source) throw new HttpError(409,'内容已删除或撤回')
    if (visible && source.store_id) await requirePublishingStore(conn,source.store_id,source.user_id)
    if (visible && source.media_type==='video' && !source.video_key) throw new HttpError(409,'视频尚未上传，暂不能通过审核')
    await conn.execute(`UPDATE ${table} SET hidden_at=IF(?,NULL,COALESCE(hidden_at,UTC_TIMESTAMP(3))) WHERE id=?`,[visible,sourceId])
    return
  }
  // These types read publication_reviews directly. Lock the source to avoid approving a deleted item.
  const [table,key] = getSource(kind)
  const [[source]] = await conn.execute<RowDataPacket[]>(`SELECT ${kind==='meetup' ? 'starts_at<=UTC_TIMESTAMP(3) AS expired' : '1'}
    FROM ${table} r WHERE ${key}=? FOR UPDATE`,[sourceId])
  if (!source) throw new HttpError(409,'内容已删除或撤回')
  if (visible && source.expired) throw new HttpError(409,'集合时间已过，请退回修改')
}

// Delete child review entries from the live queue before the foreign key cascade removes comments.
export async function withdrawDiscussion(conn: PoolConnection,kind:'post'|'story',id:string) {
  const [comments] = await conn.execute<RowDataPacket[]>(`SELECT id FROM h5_${kind}_comments WHERE ${kind}_id=? FOR UPDATE`,[id])
  for (const c of comments) await withdrawReview(conn,kind+'Comment',c.id)
  await withdrawReview(conn,kind,id)
}

export async function reviewPost(conn:PoolConnection,id:string) {
  const [[post]] = await conn.execute<RowDataPacket[]>('SELECT * FROM h5_posts WHERE id=? FOR UPDATE',[id])
  const status = await submitReview(conn,{
    kind:'post',sourceId:id,action:'post',userId:post.user_id,storeId:post.store_id,
    title:post.title,body:post.body,media:Boolean(post.asset_id),
  })
  await setCommunityVisibility(conn,'post',id,status==='approved')
  return status
}

export async function reviewStory(conn:PoolConnection,id:string) {
  const [[story]] = await conn.execute<RowDataPacket[]>(`SELECT s.*,
    EXISTS (SELECT 1 FROM h5_story_scene_images i WHERE i.story_id=s.id) AS hasImages
    FROM h5_stories s WHERE id=? FOR UPDATE`,[id])
  if (!story?.published_at) return
  const status = await submitReview(conn,{
    kind:'story',sourceId:id,action:story.media_type==='video'?'video':'story',
    userId:story.user_id,storeId:story.store_id,title:story.title,
    body:[story.location_label,...story.scenes].filter(Boolean).join('\n'),
    media:Boolean(story.hasImages || story.cover_asset_id || story.video_key || story.media_type==='video'),
  })
  await setCommunityVisibility(conn,'story',id,status==='approved')
  return status
}

export async function communityDetail(kind: string, sourceId: string):Promise<{body:string,images?:string[],video?:string}> {
  if (kind==='story') {
    const [s] = await rows(`SELECT scenes,cover_asset_id,video_key,location_label,media_type FROM h5_stories
      WHERE id=? AND published_at IS NOT NULL`,[sourceId])
    if (!s) throw new HttpError(409,'作品已撤回')
    const positions = await rows('SELECT position FROM h5_story_scene_images WHERE story_id=? ORDER BY position',[sourceId])
    const images = positions.map(r=>String(r.position))
    if (s.cover_asset_id) images.unshift('cover')
    const body = [s.location_label,...s.scenes,s.media_type==='video'&&!s.video_key?'视频尚未上传':null].filter(Boolean).join('\n\n')
    return {body,images,video:s.video_key?'video':undefined}
  }
  if (kind==='post') {
    const [p] = await rows(`SELECT p.body,p.asset_id,i.title AS attached FROM h5_posts p
      LEFT JOIN h5_post_listings l ON l.post_id=p.id LEFT JOIN h5_catalog_items i ON i.id=l.item_id
      WHERE p.id=?`,[sourceId])
    if (!p) throw new HttpError(409,'动态已删除')
    return {body:[p.body,p.attached && '关联内容 · '+p.attached].filter(Boolean).join('\n'),images:p.asset_id?['cover']:[]}
  }
  const [table,key,body] = getSource(kind)
  const [entry] = await rows(`SELECT ${body} AS body FROM ${table} r WHERE ${key}=?`,[sourceId])
  if (!entry) throw new HttpError(409,'内容已删除')
  return {body:entry.body}
}

export async function communityMedia(kind:string,sourceId:string,key:string,res:Response):Promise<void> {
  res.set('Cache-Control','private, no-store')
  if (kind==='story' && key==='video') {
    const [story] = await rows('SELECT video_key FROM h5_stories WHERE id=? AND published_at IS NOT NULL',[sourceId])
    if (!story?.video_key) throw new HttpError(404,'视频不存在')
    res.type('video/mp4').sendFile(storagePath(story.video_key),{cacheControl:false},err=>{
      if (err && !res.headersSent) res.status(404).json({error:'视频不存在'})
    })
    return
  }
  if (kind==='story' && /^[1-8]$/.test(key)) {
    const [scene] = await rows(`SELECT i.image FROM h5_story_scene_images i JOIN h5_stories s ON s.id=i.story_id
      WHERE i.story_id=? AND i.position=? AND s.published_at IS NOT NULL`,[sourceId,Number(key)])
    if (!scene) throw new HttpError(404,'分镜不存在')
    res.type('webp').send(scene.image)
    return
  }
  if ((kind==='post' || kind==='story') && key==='cover') {
    const [asset] = await rows(`SELECT a.file_key FROM ${kind==='post'?'h5_posts':'h5_stories'} c
      JOIN assets a ON a.id=c.${kind==='post'?'asset_id':'cover_asset_id'} AND a.kind='photo' AND a.user_id=c.user_id AND a.pet_id=c.pet_id
      WHERE c.id=? ${kind==='story'?'AND c.published_at IS NOT NULL':''}`,[sourceId])
    res.type('webp').send(await photoThumbnail(asset?.file_key,1600))
    return
  }
  throw new HttpError(404,'素材不存在')
}
