import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { rows } from './db.js'
import { HttpError } from './errors.js'
import { businessActions } from './publication-policy.js'

export const communityLabels:Record<string,string> = {
  post:'社交动态',story:'图文创作',video:'视频创作',meetup:'宠友拼玩',postComment:'动态评论',
  storyComment:'作品评论',serviceComment:'服务评论',productReview:'商品评价',storeReview:'门店评价',
  matchProfile:'交友档案',groupMessage:'社群消息',
}
export const labels:Record<string,string> = {
  ...communityLabels,...Object.fromEntries(businessActions.map(a=>[a.id,a.label])),
  runway:'宠物走秀',contest:'宠物赛事',show:'宠物演出',exhibition:'宠物展览',
}
export const defaultMode=(action:string)=>Object.hasOwn(communityLabels,action)?'screen':'manual'
export type ReviewState='approved'|'pending'|'rejected'|'blocked'|'withdrawn'
export interface ReviewRow extends RowDataPacket {
  id:number; kind:string; source_id:string; action:string; user_id:string|null; store_id:string|null; title:string;
  revision:number; state:ReviewState; reason:string
}
export async function event(conn:PoolConnection,id:number,actor:string|null,state:ReviewState,reason:string){
  await conn.execute(`INSERT INTO publication_review_events(review_id,revision,actor_id,state,reason)
    SELECT id,revision,?,?,? FROM publication_reviews WHERE id=?`,[actor,state,reason,id])
}

interface Submission {
  sourceId:string; kind:string; action:string; title:string; body:string; userId:string; storeId?:string|null; media?:boolean
}
export async function submitReview(conn:PoolConnection,data:Submission):Promise<'approved'|'pending'|'blocked'> {
  const {kind,sourceId,action,userId}=data
  const [[old]]=await conn.execute<ReviewRow[]>('SELECT * FROM publication_reviews WHERE kind=? AND source_id=? FOR UPDATE',[kind,sourceId])
  if(old?.user_id && old.user_id!==userId) throw new HttpError(403,'只能修改自己的发布')
  if(old?.state==='blocked') throw new HttpError(409,'平台已下架，请在审核进度中申请复核')
  const [[rule]]=await conn.execute<RowDataPacket[]>('SELECT mode FROM publication_rules WHERE action=?',[action])
  const mode=rule?.mode??defaultMode(action)
  const text=(data.title+data.body).normalize('NFKC').replace(/[\s\u200b-\u200f]/g,'')
  const [customWords]=await conn.execute<RowDataPacket[]>('SELECT word FROM admin_risk_words')
  const lowerText=text.toLowerCase()
  const matchedCustom=customWords.find(w=>typeof w.word==='string'&&w.word.trim()&&lowerText.includes(w.word.trim().toLowerCase()))?.word
  const risk=/赌博|博彩|刷单|代开发票|裸聊|代收款|加微[信Xx]|高额返利|无抵押贷款|套现|https?:\/\/|www\./i.test(text) || Boolean(matchedCustom)
  const note=old&&['rejected','withdrawn'].includes(old.state)?'退回后重新提交':matchedCustom?`命中敏感词「${matchedCustom}」`:risk?'文字或外链待复核':data.media?'含图片或视频':mode==='manual'?'人工审核':'本地文字筛查通过'
  const state=note==='本地文字筛查通过'?'approved':'pending'
  const title=Array.from(data.title).slice(0,500).join('')
  await conn.execute(`INSERT INTO publication_reviews(kind,source_id,action,user_id,store_id,title,state,rule_note,reviewed_at)
    VALUES(?,?,?,?,?,?,?,?,IF(?='approved',UTC_TIMESTAMP(3),NULL))
    ON DUPLICATE KEY UPDATE revision=revision+1,action=VALUES(action),store_id=VALUES(store_id),user_id=VALUES(user_id),
      title=VALUES(title),state=VALUES(state),rule_note=VALUES(rule_note),reason='',reviewer_id=NULL,reviewed_at=VALUES(reviewed_at),submitted_at=UTC_TIMESTAMP(3)`,
    [kind,sourceId,action,userId,data.storeId??null,title,state,note,state])
  const [[current]]=await conn.execute<RowDataPacket[]>('SELECT id FROM publication_reviews WHERE kind=? AND source_id=?',[kind,sourceId])
  await event(conn,current.id,userId,state,note)
  return state
}

export async function withdrawReview(conn:PoolConnection,kind:string,sourceId:string) {
  const [[r]]=await conn.execute<ReviewRow[]>('SELECT * FROM publication_reviews WHERE kind=? AND source_id=? FOR UPDATE',[kind,sourceId])
  if(!r||r.state==='withdrawn'||r.state==='blocked') return
  await conn.execute("UPDATE publication_reviews SET state='withdrawn',revision=revision+1 WHERE id=?",[r.id])
  await event(conn,r.id,r.user_id,'withdrawn','发布者撤回')
}

export async function reviewStatus(kind:string,id:string) {
  const [r]=await rows<{state:ReviewState}>('SELECT state FROM publication_reviews WHERE kind=? AND source_id=?',[kind,id])
  return r?.state
}
export async function submitCatalog(conn:PoolConnection,sourceId:string,userId:string,media=true) {
  const [[i]]=await conn.execute<RowDataPacket[]>('SELECT * FROM h5_catalog_items WHERE id=? FOR UPDATE',[sourceId])
  const action=i.institution_content??(i.kind==='product'?'goods':'nearby')
  const status=await submitReview(conn,{kind:'catalog',sourceId,userId,action,storeId:i.store_id,title:i.title,body:i.description,media})
  await conn.execute('UPDATE h5_catalog_items SET published=? WHERE id=?',[status==='approved',sourceId])
  return status
}
export async function productUploadGuard(conn:PoolConnection,id:string) {
  const [[r]]=await conn.execute<RowDataPacket[]>("SELECT state FROM publication_reviews WHERE kind='catalog' AND source_id=? FOR UPDATE",[id])
  if(r && !['rejected','withdrawn'].includes(r.state)) throw new HttpError(409,'商品已提交，请先撤回再修改图片')
}
