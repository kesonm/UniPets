import { Router, type RequestHandler } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { db,rows,transaction } from './db.js'
import { HttpError } from './errors.js'
import { publicUserIdSql } from './admin-members.js'
import { labels } from './review-core.js'

const role=z.enum(['reviewer','finance','support','operations'])
const fulfillment='commerce/(orders|engagements|travel|adoptions|signups|courses|checkins|support-orders)'
const permissions:Record<z.infer<typeof role>,RegExp>={
  reviewer:/^\/(reviews(?!\/rules)|stores\/(institutions|jobs)|qualification-history)(\/|$)/,
  support:new RegExp('^/(support|'+fulfillment+')(/|$)'),
  finance:/^\/commerce\/(payments|refunds|orders|support-orders)(\/|$)/,
  operations:new RegExp('^/(users|members|stores|partners|pets|products|services|posts|stories|support|reviews|home-settings|qualification-history|recommendation-labels|home-promotions|service-categories|'+fulfillment+')(/|$)')
}
export const checkAdmin:RequestHandler=async(req,res,next)=>{
  const level=req.isAdmin?'admin':(await rows('SELECT role FROM admin_access WHERE user_id=?',[req.user.id]))[0]?.role
  if(!level)throw new HttpError(403,'当前账号没有管理员权限')
  res.locals.level=level
  res.set('Cache-Control','private, no-store')
  if(!['GET','HEAD'].includes(req.method)){
    const path=req.path.slice(0,250)
    res.on('finish',()=>{
      void db.execute('INSERT INTO admin_audit(user_id,method,resource,result) VALUES(?,?,?,?)',[req.user.id,req.method,path,res.statusCode])
        .catch(()=>console.error('后台操作日志写入失败'))
    })
  }
  if(level!=='admin'&&!['/me','/dashboard'].includes(req.path)&&!permissions[role.parse(level)].test(req.path))
    throw new HttpError(403,'当前岗位无此权限')
  next()
}
export const adminSystem=Router()
adminSystem.get('/dashboard',async(_req,res)=>{
  const [summary]=await rows(`SELECT (SELECT COUNT(*) FROM users) users,(SELECT COUNT(*) FROM h5_stores) stores,
    (SELECT COUNT(*) FROM publication_reviews WHERE state='pending') pending,
    (SELECT COUNT(*) FROM h5_store_qualifications WHERE status='pending') qualifications,
    (SELECT COUNT(*) FROM h5_partner_applications WHERE status='pending' AND kind='host') hosts,
    (SELECT COUNT(*) FROM h5_partner_applications WHERE status='pending' AND kind<>'host') partners,
    (SELECT COUNT(*) FROM publication_reports WHERE resolved_at IS NULL) reports,
    (SELECT COUNT(*) FROM h5_orders WHERE status='submitted') orders,
    (SELECT COUNT(*) FROM support_messages m JOIN (SELECT MAX(id) AS last_id FROM support_messages GROUP BY user_id) l ON l.last_id=m.id WHERE m.sender='user') support,
    (SELECT COUNT(*) FROM publication_reviews WHERE state='approved') approved`)
  const level=res.locals.level
  const queue=['admin','operations','reviewer'].includes(level)?await rows(`SELECT action,title,submitted_at AS submittedAt FROM publication_reviews
    WHERE state='pending' ORDER BY submitted_at,id LIMIT 7`):[]
  const trend=await rows(`SELECT DATE_FORMAT(submitted_at+INTERVAL 8 HOUR,'%Y-%m-%d') dayKey,COUNT(*) total FROM publication_reviews
    WHERE submitted_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY GROUP BY dayKey ORDER BY dayKey`)
  res.json({summary,queue:queue.map(row=>({...row,label:labels[row.action]??row.action})),trend})
})
adminSystem.get('/staff',async(_req,res)=>{
  const items=await rows(`SELECT u.username,u.display_name AS name,${publicUserIdSql('u.public_number')} publicId,
    IF(u.is_admin,'admin',a.role) AS role FROM users u LEFT JOIN admin_access a ON a.user_id=u.id
    WHERE u.is_admin OR a.user_id IS NOT NULL ORDER BY u.is_admin DESC,u.username`)
  res.json({items})
})
adminSystem.put('/staff',async(req,res)=>{
  const input=z.object({username:z.string().trim().min(3).max(32),role:role.nullable()}).strict().parse(req.body)
  await transaction(async conn=>{
    const [[u]]=await conn.execute<RowDataPacket[]>('SELECT id,is_admin,disabled_at FROM users WHERE username=? AND wechat_appid IS NULL FOR UPDATE',[input.username])
    if(!u||u.is_admin||u.id===req.user.id||(input.role&&u.disabled_at))throw new HttpError(400,'请选择已启用的普通网页账号')
    if(input.role)await conn.execute('INSERT INTO admin_access(user_id,role) VALUES(?,?) ON DUPLICATE KEY UPDATE role=VALUES(role)',[u.id,input.role])
    else await conn.execute('DELETE FROM admin_access WHERE user_id=?',[u.id])
    await conn.execute('DELETE FROM sessions WHERE user_id=?',[u.id])
    await conn.execute("INSERT INTO admin_audit(user_id,method,resource,result) VALUES(?,'ROLE',?,200)",[req.user.id,input.username+' → '+(input.role??'撤销')])
  })
  res.json({ok:true})
})
adminSystem.get('/audit',async(req,res)=>{
  const page=z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page)
  const items=await rows(`SELECT a.id,u.display_name AS actor,a.method,a.resource,a.result,a.created_at AS createdAt FROM admin_audit a
    LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 31 OFFSET ?`,[(page-1)*30])
  res.json({items:items.slice(0,30),hasMore:items.length>30})
})
