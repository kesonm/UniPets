import { Router } from 'express'
import { z } from 'zod'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { communityDetail, communityMedia, setCommunityVisibility } from './community-review.js'
import { defaultMode, labels, event, type ReviewRow, type ReviewState } from './review-core.js'
import { publicUserIdSql } from './admin-members.js'
import { storePublicId } from './store-identity.js'
import { resolvePublication } from './store-permissions.js'
import { requireAuth } from './auth.js'
import { institutionContent } from '../../shared/institutions.mjs'

export const reviewAdmin = Router({ caseSensitive: true })
export const reviewMine = Router()
const num=z.coerce.number().int().positive().safe()
const reason=z.string().trim().min(1,'请填写原因').max(500)
const paging=z.coerce.number().int().min(1).max(1000000).default(1)
const movement=z.enum(['approved','rejected','blocked','pending'])
type Decision=z.infer<typeof movement>
const names:Record<string,string>={...labels,medical:'医疗',charity:'公益',travel:'出行',education:'教育',immortality:'纪念'}
const channels:Record<string,string[]>={
  comments:['postComment','storyComment','serviceComment','groupMessage'],ratings:['productReview','storeReview'],
  activities:['offlineActivity','runway','contest','show','exhibition'],tasks:['petTask','ownerTask'],social:['post','matchProfile'],
  works:['story','video'],meetups:['meetup'],jobs:['job'],products:['goods'],services:['nearby'],
}
for(const [key,value] of Object.entries(institutionContent)){
  if(key!=='goods') (channels[value.module]??=[value.module]).push(key)
}
const columns=`r.id,r.source_id AS sourceId,r.kind,r.action,r.title,r.revision,r.state,r.reason,
  r.rule_note AS note,r.submitted_at AS submittedAt,r.reviewed_at AS reviewedAt,u.display_name AS author,
  ${publicUserIdSql('u.public_number')} AS publicId,s.name AS storeName,${storePublicId('s.public_number')} AS storeNumber,
  op.display_name AS reviewer`
const joins=`FROM publication_reviews r LEFT JOIN users u ON u.id=r.user_id
  LEFT JOIN h5_stores s ON s.id=r.store_id LEFT JOIN users op ON op.id=r.reviewer_id`
const labelled=(r:RowDataPacket)=>({...r,label:names[r.action]||r.action})
async function reviewById(id:number){
  const [item]=await rows<ReviewRow>('SELECT * FROM publication_reviews WHERE id=?',[id])
  if(!item) throw new HttpError(404,'记录不存在')
  return item
}

reviewAdmin.get('/',async(req,res)=>{
  const {channel,action,q,state,page}=z.object({channel:z.string().optional(),action:z.string().optional(),
    q:z.string().trim().max(120).default(''),state:z.enum(['pending','approved','blocked','withdrawn','rejected']).optional(),page:paging}).parse(req.query)
  const filters:string[]=['TRUE'],args:(string|number)[]=[]
  const subset=channel&&Object.hasOwn(channels,channel)?channels[channel]:null
  if(channel&&!subset) throw new HttpError(400,'无效栏目')
  if(subset){ filters.push('r.action IN ('+subset.map(()=>'?').join(',')+')'); args.push(...subset) }
  if(action){filters.push('r.action=?');args.push(action)}
  if(q){
    filters.push(`LOCATE(?,CONCAT_WS(' ',r.title,r.source_id,s.name,u.display_name,${publicUserIdSql('u.public_number')},${storePublicId('s.public_number')}))>0`)
    args.push(q)
  }
  const where=joins+' WHERE '+filters.join(' AND ')
  const [items,totals]=await Promise.all([
    rows(`SELECT ${columns} ${where} ${state?'AND r.state=?':''} ORDER BY r.submitted_at DESC,r.id DESC LIMIT 21 OFFSET ?`,[...args,...(state?[state]:[]),(page-1)*20]),
    rows(`SELECT r.state,COUNT(*) AS total ${where} GROUP BY r.state`,args)
  ])
  res.json({items:items.slice(0,20).map(labelled),hasMore:items.length>20,totals:Object.fromEntries(totals.map(t=>[t.state,t.total])),
    types:(subset??Object.keys(names)).map(id=>({id,label:names[id]}))})
})
reviewAdmin.get('/rules',async(_req,res)=>{
  const rules=new Map((await rows('SELECT action,mode FROM publication_rules')).map(r=>[r.action,r.mode]))
  res.json({items:Object.entries(labels).map(([action,label])=>({action,label,mode:rules.get(action)??defaultMode(action)}))})
})
reviewAdmin.put('/rules',async(req,res)=>{
  const input=z.array(z.object({action:z.string().refine(x=>Object.hasOwn(labels,x)),mode:z.enum(['screen','manual'])})).min(1).max(100).parse(req.body)
  await transaction(async c=>{
    for(const {action,mode} of input)
      await c.execute('INSERT INTO publication_rules(action,mode) VALUES(?,?) ON DUPLICATE KEY UPDATE mode=VALUES(mode)',[action,mode])
  })
  res.json({ok:true})
})
reviewAdmin.get('/risk-words',async(_req,res)=>{
  const items=await rows<{word:string}>('SELECT word FROM admin_risk_words ORDER BY created_at DESC,word')
  res.json({words:items.map(i=>i.word)})
})
reviewAdmin.put('/risk-words',async(req,res)=>{
  const {words}=z.object({words:z.array(z.string().trim().min(1).max(60)).max(200)}).strict().parse(req.body)
  const unique=[...new Set(words.map(w=>w.trim()).filter(Boolean))]
  await transaction(async conn=>{
    await conn.execute('DELETE FROM admin_risk_words')
    for(const word of unique){
      await conn.execute('INSERT INTO admin_risk_words(word,created_by) VALUES(?,?)',[word,req.user.id])
    }
  })
  res.json({words:unique})
})
reviewAdmin.post('/batch',async(req,res)=>{
  const {items,state,reason:why}=z.object({
    items:z.array(z.object({id:num,revision:num}).strict()).min(1,'请至少选择一条记录').max(50,'单次最多批量处理 50 条'),
    state:z.enum(['approved','rejected']),
    reason:z.string().trim().max(500).default(''),
  }).strict().parse(req.body)
  if(state==='rejected'&&!why) throw new HttpError(400,'批量驳回时请填写处理原因')
  let succeeded=0
  const failed:{id:number;message:string}[]=[]
  for(const item of items){
    try{
      await transaction(async conn=>{
        const [[r]]=await conn.execute<ReviewRow[]>('SELECT * FROM publication_reviews WHERE id=? FOR UPDATE',[item.id])
        if(!r||item.revision!==r.revision) throw new HttpError(409,'状态已变更')
        await transition(conn,r,state,req.user.id,why)
      })
      succeeded++
    }catch(e){
      failed.push({id:item.id,message:e instanceof Error?e.message:'处理失败'})
    }
  }
  res.json({succeeded,failed})
})
reviewAdmin.get('/history',async(req,res)=>{
  const {page,q,state,from,to}=z.object({
    page:paging,
    q:z.string().trim().max(120).default(''),
    state:z.enum(['pending','approved','blocked','withdrawn','rejected']).optional(),
    from:z.string().date().optional(),
    to:z.string().date().optional(),
  }).parse(req.query)
  const where:string[]=['TRUE'],args:(string|number)[]=[]
  if(q){ where.push("LOCATE(?,CONCAT_WS(' ',r.title,e.reason,u.display_name,r.source_id))>0"); args.push(q) }
  if(state){ where.push('e.state=?'); args.push(state) }
  if(from){ where.push('e.created_at>=DATE_SUB(?,INTERVAL 8 HOUR)'); args.push(from) }
  if(to){ where.push('e.created_at<DATE_ADD(?,INTERVAL 16 HOUR)'); args.push(to) }
  const items=await rows(`SELECT e.id,e.state,e.created_at AS createdAt,e.reason,e.revision,u.display_name AS actor,r.action,r.title
    FROM publication_review_events e JOIN publication_reviews r ON r.id=e.review_id LEFT JOIN users u ON u.id=e.actor_id
    WHERE ${where.join(' AND ')} ORDER BY e.id DESC LIMIT 21 OFFSET ?`,[...args,(page-1)*20])
  res.json({items:items.slice(0,20).map(labelled),hasMore:items.length>20})
})
reviewAdmin.get('/reports',async(req,res)=>{
  const {page,q,from,to}=z.object({
    page:paging,
    q:z.string().trim().max(120).default(''),
    from:z.string().date().optional(),
    to:z.string().date().optional(),
  }).parse(req.query)
  const where:string[]=[`p.resolved_at IS ${req.query.resolved==='1'?'NOT':''} NULL`],args:(string|number)[]=[]
  if(q){ where.push("LOCATE(?,CONCAT_WS(' ',r.title,p.reason,p.result,reporter.display_name,s.name,u.display_name))>0"); args.push(q) }
  if(from){ where.push('p.created_at>=DATE_SUB(?,INTERVAL 8 HOUR)'); args.push(from) }
  if(to){ where.push('p.created_at<DATE_ADD(?,INTERVAL 16 HOUR)'); args.push(to) }
  const items=await rows(`SELECT ${columns},p.id AS reportId,p.reason AS report,p.result,p.created_at AS reportedAt,reporter.display_name AS reporter
    ${joins} JOIN publication_reports p ON p.review_id=r.id LEFT JOIN users reporter ON p.reporter_id=reporter.id
    WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT 21 OFFSET ?`,[...args,(page-1)*20])
  res.json({items:items.slice(0,20).map(labelled),hasMore:items.length>20})
})
reviewAdmin.post('/reports/:id',async(req,res)=>{
  const {result}=z.object({result:reason}).parse(req.body)
  await transaction(async conn=>{
    const [r]=await conn.execute<ResultSetHeader>('UPDATE publication_reports SET result=?,operator_id=?,resolved_at=UTC_TIMESTAMP(3) WHERE id=? AND resolved_at IS NULL',
      [result,req.user.id,num.parse(req.params.id)])
    if(!r.affectedRows) throw new HttpError(409,'该举报已处理')
  })
  res.json({ok:true})
})

// Media is available for review before it becomes publicly readable. No arbitrary file paths.
const images:Record<string,[string,string,string,string?]>={
  main:['catalog','h5_product_images','item_id'," AND slot='main'"],detail:['catalog','h5_product_images','item_id'," AND slot='detail'"],
  sku:['catalog','h5_product_skus','item_id',' AND image IS NOT NULL'],service:['catalog','h5_service_post_images','item_id'],
  project:['catalog','h5_institution_content_images','item_id'],activity:['activity','h5_offline_activity_images','activity_id'],
  job:['job','h5_store_job_images','job_id']
}
const sourceTable:Record<string,string>={catalog:'h5_catalog_items',task:'h5_education_tasks',activity:'h5_offline_activities',job:'h5_store_jobs'}
async function detail(r:ReviewRow){
  if(!Object.hasOwn(sourceTable,r.kind))return communityDetail(r.kind,r.source_id)
  const id=r.source_id
  const [item]=await rows(`SELECT * FROM ${sourceTable[r.kind]} WHERE id=?`,[id])
  if(!item)throw new HttpError(409,'原内容已删除')
  const media:string[]=[]
  for(const [key,[kind,table,fk,extra]] of Object.entries(images)){
    if(kind!==r.kind)continue
    const list=await rows(`SELECT position FROM ${table} WHERE ${fk}=?${extra||''} ORDER BY position`,[id])
    media.push(...list.map(p=>key+'-'+p.position))
  }
  if(item.cover_image)media.push('cover')
  if(r.kind==='catalog'&&!media.length&&(await rows('SELECT 1 FROM h5_product_covers WHERE item_id=?',[id])).length) media.push('cover')
  const skus=r.action==='goods'?await rows('SELECT name,price_cents AS priceCents,stock FROM h5_product_skus WHERE item_id=? ORDER BY position',[id]):[]
  const [adoption]=r.action==='adoption'?await rows('SELECT pet_name,pet_type,city,requirements FROM h5_adoption_cases WHERE item_id=?',[id]):[]
  const [grant]=await rows('SELECT type,status,expires_at AS expiresAt FROM h5_store_qualifications WHERE id=?',[item.qualification_id??item.institution_application_id??null])
  const lines=[
    item.internal_demo?'内部演示岗位，不能公开':null,item.description||item.summary,item.venue,item.external_url,item.contact_phone,
    item.custom_category||item.category,item.store_category,item.employment_type,item.salary,item.badge_name,item.certificate_title,
    item.starts_at && '开始时间 '+item.starts_at.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}),
    item.ends_at && '结束时间 '+item.ends_at.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}),
    item.signup_deadline && '报名截止 '+item.signup_deadline.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}),
    item.pet_policy,item.allowed_species,item.safety_tags?.join(' · '),
    item.price_cents!=null?'金额 ¥'+(item.price_cents/100).toFixed(2):null,
    (item.stock??item.capacity)!=null?'库存或名额 '+(item.stock??item.capacity):null,
    ...(adoption?Object.values(adoption):[]),...(item.steps||[]).map((s:unknown)=>typeof s==='object'?Object.values(s as object).join(' · '):String(s))]
  return {body:lines.filter(Boolean).join('\n'),images:media,skus,grant}
}
reviewAdmin.get('/:id/media/:key',async(req,res)=>{
  const r=await reviewById(num.parse(req.params.id))
  const key=req.params.key
  res.set('Cache-Control','private, no-store')
  if(!Object.hasOwn(sourceTable,r.kind)) return communityMedia(r.kind,r.source_id,key,res)
  const [prefix,idx]=key.split('-')
  let sql:string
  const args:(string|number)[]=[r.source_id]
  if(key==='cover'&&r.kind==='task')sql='SELECT cover_image AS image FROM h5_education_tasks WHERE id=?'
  else if(key==='cover'&&r.kind==='catalog')sql='SELECT image FROM h5_product_covers WHERE item_id=?'
  else {
    if(!Object.hasOwn(images,prefix)||images[prefix][0]!==r.kind)throw new HttpError(404,'配图不存在')
    const [,table,fk,extra]=images[prefix]
    sql=`SELECT image FROM ${table} WHERE ${fk}=?${extra||''} AND position=?`
    args.push(num.parse(idx))
  }
  const [img]=await rows(sql,args)
  if(!img?.image)throw new HttpError(404,'配图不存在')
  res.type('webp').send(img.image)
})
reviewAdmin.get('/:id',async(req,res)=>{
  const r=await reviewById(num.parse(req.params.id))
  const history=await rows(`SELECT e.state,e.revision,e.reason,e.created_at AS createdAt,u.display_name AS actor FROM publication_review_events e
    LEFT JOIN users u ON e.actor_id=u.id WHERE review_id=? ORDER BY e.id DESC LIMIT 100`,[r.id])
  const content=r.state==='withdrawn'?{body:'发布者已撤回内容'}:await detail(r)
  res.json({...content,history,revision:r.revision,state:r.state})
})

async function setVisibility(conn:PoolConnection,r:ReviewRow,state:Decision|'withdrawn'){
  const visible=state==='approved'
  const {kind,source_id:id}=r
  if(!Object.hasOwn(sourceTable,kind)) return setCommunityVisibility(conn,kind,id,visible)
  const table=sourceTable[kind]
  const [[item]]=await conn.execute<RowDataPacket[]>(`SELECT * FROM ${table} WHERE id=? FOR UPDATE`,[id])
  if(!item)throw new HttpError(409,'原内容已删除')
  if(visible){
    if(kind==='job'&&item.internal_demo)throw new HttpError(409,'演示岗位不能公开')
    if(item.starts_at && item.starts_at<=new Date() && r.state==='pending')throw new HttpError(409,'时间已过，请退回修改')
    if(r.store_id&&r.user_id){
      const {qualificationId}=await resolvePublication(conn,r.user_id,kind==='activity'?'offlineActivity':r.action,{storeId:r.store_id})
      const col=kind==='catalog'?'institution_application_id':'qualification_id'
      await conn.execute(`UPDATE ${table} SET ${col}=?,original_qualification_id=COALESCE(original_qualification_id,?) WHERE id=?`,[qualificationId,qualificationId,id])
    }
  }
  if(kind==='job'){
    const status=visible?'published':state==='pending'?'pending':state==='rejected'?'rejected':'closed'
    await conn.execute("UPDATE h5_store_jobs SET status=?,published_at=IF(?='published',UTC_TIMESTAMP(3),published_at) WHERE id=?",[status,status,id])
  }else await conn.execute(`UPDATE ${table} SET published=? WHERE id=?`,[visible,id])
}
async function transition(conn:PoolConnection,r:ReviewRow,state:Decision|'withdrawn',actor:string,why:string){
  if(!({pending:['approved','rejected','withdrawn'],approved:['blocked','withdrawn'],rejected:['pending'],blocked:['pending'],withdrawn:[]}[r.state] as string[]).includes(state))
    throw new HttpError(409,'记录已变更，请刷新后操作')
  if(state==='approved'&&r.user_id){
    const [[account]]=await conn.execute<RowDataPacket[]>('SELECT id FROM users WHERE id=? AND disabled_at IS NULL FOR SHARE',[r.user_id])
    if(!account)throw new HttpError(409,'发布账号不存在或已停用')
  }
  await setVisibility(conn,r,state)
  await conn.execute(`UPDATE publication_reviews SET state=?,reason=?,reviewed_at=UTC_TIMESTAMP(3),reviewer_id=?,revision=revision+1,
    submitted_at=IF(?='pending',UTC_TIMESTAMP(3),submitted_at) WHERE id=?`,[state,why,actor,state,r.id])
  await event(conn,r.id,actor,state,why)
}
reviewAdmin.post('/:id',async(req,res)=>{
  const {state,revision,reason:why}=z.object({state:movement,revision:num,reason:z.string().trim().max(500).default('')}).strict().parse(req.body)
  if(state!=='approved'&&!why)throw new HttpError(400,'请填写处理原因')
  await transaction(async conn=>{
    const [[r]]=await conn.execute<ReviewRow[]>('SELECT * FROM publication_reviews WHERE id=? FOR UPDATE',[num.parse(req.params.id)])
    if(!r||revision!==r.revision)throw new HttpError(409,'内容或审核结果已变更，请刷新')
    await transition(conn,r,state,req.user.id,why)
  })
  res.json({ok:true})
})

// Old clients may still call the original single-item controls. Never skip review on restore.
export async function legacyDecision(kind:string,id:string,state:Decision,actor:string,why:string){
  return transaction(async conn=>{
    const [[r]]=await conn.execute<ReviewRow[]>('SELECT * FROM publication_reviews WHERE kind=? AND source_id=? FOR UPDATE',[kind,id])
    if(!r)return false
    if(state==='approved'&&r.state!=='pending')throw new HttpError(409,'请在内容审核中先发起复核')
    if(state!=='approved'&&!why.trim())throw new HttpError(400,'请到内容审核填写处理原因')
    await transition(conn,r,state,actor,why)
    return true
  })
}

reviewMine.use(requireAuth)
reviewMine.get('/',async(req,res)=>{
  const page=paging.parse(req.query.page)
  const items=await rows(`SELECT id,revision,source_id AS sourceId,action,title,state,reason,submitted_at AS submittedAt,
    CASE WHEN state='rejected' THEN CASE kind
      WHEN 'catalog' THEN (SELECT description FROM h5_catalog_items WHERE id=r.source_id)
      WHEN 'task' THEN (SELECT summary FROM h5_education_tasks WHERE id=r.source_id)
      WHEN 'activity' THEN (SELECT description FROM h5_offline_activities WHERE id=r.source_id)
      WHEN 'job' THEN (SELECT description FROM h5_store_jobs WHERE id=r.source_id)
    END END AS editableText FROM publication_reviews r
    WHERE user_id=? ORDER BY submitted_at DESC,id DESC LIMIT 21 OFFSET ?`,[req.user.id,(page-1)*20])
  res.json({items:items.slice(0,20).map(labelled),hasMore:items.length>20})
})
reviewMine.post('/:id/resubmit',async(req,res)=>{
  const {revision,note,edit}=z.object({
    revision:num,note:reason,
    edit:z.object({title:z.string(),text:z.string()}).strict().optional(),
  }).strict().parse(req.body)
  await transaction(async conn=>{
    const [[r]]=await conn.execute<ReviewRow[]>('SELECT * FROM publication_reviews WHERE id=? AND user_id=? FOR UPDATE',[num.parse(req.params.id),req.user.id])
    if(!r||revision!==r.revision||!['blocked','rejected'].includes(r.state))throw new HttpError(409,'状态已变化，请刷新')
    if(edit){
      if(r.state!=='rejected'||!Object.hasOwn(sourceTable,r.kind))
        throw new HttpError(409,'此记录仅支持提交复核说明')
      const title=z.string().trim().min(['task','activity'].includes(r.kind)?2:1).max(r.kind==='job'?80:120).parse(edit.title)
      const text=z.string().trim().min(r.kind==='activity'?10:r.kind==='task'?0:1)
        .max(r.kind==='task'?500:r.kind==='job'?2000:r.kind==='activity'?3000:5000).parse(edit.text)
      const field=r.kind==='task'?'summary':'description'
      await conn.execute(`UPDATE ${sourceTable[r.kind]} SET title=?,${field}=? WHERE id=?`,[title,text,r.source_id])
      await conn.execute("UPDATE publication_reviews SET title=?,rule_note='修改后重新提交' WHERE id=?",[title,r.id])
    }
    await transition(conn,r,'pending',req.user.id,note)
  })
  res.json({ok:true})
})
reviewMine.post('/report',async(req,res)=>{
  const {sourceId,kind,reason:why}=z.object({kind:z.string().min(1).max(24),sourceId:z.string().trim().min(4).max(96),reason}).parse(req.body)
  await transaction(async conn=>{
    const [[r]]=await conn.execute<ReviewRow[]>("SELECT * FROM publication_reviews WHERE kind=? AND source_id=? AND state='approved' LIMIT 1 FOR UPDATE",[kind,sourceId])
    if(!r)throw new HttpError(404,'内容不存在或已处理')
    const [[existing]]=await conn.execute<RowDataPacket[]>('SELECT id FROM publication_reports WHERE reporter_id=? AND review_id=? AND resolved_at IS NULL',[req.user.id,r.id])
    if(existing)throw new HttpError(409,'举报已受理，请勿重复提交')
    await conn.execute('INSERT INTO publication_reports(review_id,reporter_id,reason) VALUES(?,?,?)',[r.id,req.user.id,why])
  })
  res.status(201).json({ok:true})
})
