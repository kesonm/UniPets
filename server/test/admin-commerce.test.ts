import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import { commerceRouter } from '../src/admin-commerce.js'
import { checkAdmin } from '../src/admin-system.js'
import { publicUserId } from '../src/auth.js'
import { config } from '../src/config.js'
import { db,rows } from '../src/db.js'
import { HttpError } from '../src/errors.js'
import { approveStoreFixture, clearStoreFixtureQualifications } from './store-qualification.js'

// Run only in a migrated test database. The signed provider stub below only accepts a GET.
test('admin commerce • permissions, list filters, fulfilment and atomic full-refund handoff', async () => {
  const manager=randomUUID(),customer=randomUUID(),product=randomUUID(),orderId=randomUUID(),
    signup=randomUUID(),activity=randomUUID(),store=randomUUID(),booking=randomUUID(),
    trade='pc'+randomBytes(15).toString('hex'),tid=randomUUID()
  const credential=mkdtempSync(join(tmpdir(),'pc-commerce-keys-'))
  const key=generateKeyPairSync('rsa',{modulusLength:2048})
  const privateFile=join(credential,'merchant.pem'),publicFile=join(credential,'platform.pem')
  writeFileSync(privateFile,key.privateKey.export({format:'pem',type:'pkcs8'}))
  writeFileSync(publicFile,key.publicKey.export({format:'pem',type:'spki'}))
  const env={...process.env},appid=config.wechatAppId,original=globalThis.fetch
  delete process.env.WECHAT_PAY_CERT_PATH
  delete process.env.WECHAT_PAY_API_V3_KEY_PATH
  Object.assign(process.env,{
    WECHAT_PAY_MCH_ID:'1230000109',WECHAT_PAY_SERIAL_NO:'0123',WECHAT_PAY_PUBLIC_KEY_ID:'PUB_KEY_ID_TEST',
    WECHAT_PAY_PRIVATE_KEY_PATH:privateFile,WECHAT_PAY_PUBLIC_KEY_PATH:publicFile,WECHAT_PAY_API_V3_KEY:randomBytes(16).toString('hex'),
    WECHAT_PAY_NOTIFY_URL:'https://example.invalid/api/wechat-pay/notify',
  })
  config.wechatAppId='wxTestCommerce'
  let verifiedAmount=3990
  globalThis.fetch=async(url,options)=>{
    assert.equal(options?.method,'GET')
    assert.equal(new URL(String(url)).pathname,'/v3/pay/transactions/out-trade-no/'+trade)
    const body=JSON.stringify({transaction_id:tid,amount:{total:verifiedAmount,currency:'CNY'},
      appid:config.wechatAppId,mchid:process.env.WECHAT_PAY_MCH_ID,out_trade_no:trade,trade_state:'SUCCESS'})
    const stamp=String(Math.floor(Date.now()/1000)),nonce=randomUUID()
    const signature=sign('RSA-SHA256',Buffer.from([stamp,nonce,body,''].join('\n')),key.privateKey).toString('base64')
    return new Response(body,{headers:{'Wechatpay-Nonce':nonce,'Wechatpay-Timestamp':stamp,
      'Wechatpay-Serial':'PUB_KEY_ID_TEST','Wechatpay-Signature':signature}})
  }
  const app=express()
  app.use(express.json())
  app.use((req,_res,next)=>{
    req.user={id:manager,username:'manager',displayName:'商家客服',createdAt:'',publicId:'',avatarVersion:null}
    req.isAdmin=false
    next()
  })
  app.use(checkAdmin)
  app.use('/commerce',commerceRouter)
  const errors:ErrorRequestHandler=(e,_req,res,_next)=>{
    res.status(e instanceof HttpError ? e.status : e instanceof ZodError ? 400 : 500).json({error:e.message})
  }
  app.use(errors)
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address=server.address()
  assert.ok(address && typeof address==='object')
  const base='http://127.0.0.1:'+address.port+'/commerce/'
  async function send(path:string,body?:object,expected=200){
    const res=await original(base+path,{
      method:body?'PATCH':'GET',headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,
    })
    const result=await res.json()
    assert.equal(res.status,expected,path+' '+JSON.stringify(result).slice(0,420))
    return result
  }

  try {
    for(const id of [manager,customer]) await db.execute("INSERT INTO users(id,username,display_name,password_hash) VALUES(?,?,'验收用户','')",[id,id.slice(0,18)])
    const who=publicUserId((await rows('SELECT public_number AS n FROM users WHERE id=?',[customer]))[0].n)
    await db.execute("INSERT INTO admin_access(user_id,role) VALUES(?,'support')",[manager])
    await db.execute(`INSERT INTO h5_catalog_items(id,module,kind,category,title,provider,description,stock,price_cents)
      VALUES(?,'shop','product','toy','商品','门店','测试',5,3990)`,[product])
    await db.execute('INSERT INTO h5_orders(id,user_id,request_key,total_cents) VALUES(?,?,?,3990)',[orderId,customer,randomUUID()])
    await db.execute(`INSERT INTO h5_order_items(order_id,item_id,title,provider,unit_cents,quantity)
      VALUES(?,?,'商品','门店',3990,1)`,[orderId,product])
    await db.execute(`INSERT INTO h5_wechat_receipts(trade_no,transaction_id,user_id,kind,business_id,total_cents,result)
      VALUES(?,?,?,'cart',?,3990,JSON_OBJECT())`,[trade,tid,customer,orderId])
    await db.execute(`INSERT INTO h5_travel_bookings(id,item_id,user_id,pet_id,pet_name,travel_day,phone,details)
      VALUES(?,?,?,?,'小猫',CURDATE(),'123456789','出行')`,[booking,product,customer,randomUUID()])
    await db.execute("INSERT INTO h5_stores(id,name,owner_user_id,phone) VALUES(?,'测试学校',?,'0791-00000000')",[store,manager])
    await approveStoreFixture(store,'training')
    await db.execute(`INSERT INTO h5_offline_activities(id,store_id,qualification_id,user_id,title,description,starts_at,ends_at,signup_deadline,venue,safety_tags)
      SELECT ?,store_id,id,?,'活动','测试',UTC_TIMESTAMP()-INTERVAL 1 HOUR,UTC_TIMESTAMP()+INTERVAL 1 HOUR,UTC_TIMESTAMP(),'场地',JSON_ARRAY()
      FROM h5_store_qualifications WHERE store_id=?`,[activity,manager,store])
    await db.execute(`INSERT INTO h5_offline_activity_signups(id,user_id,activity_id,contact_phone,checkin_code)
      VALUES(?,?,?,'123456789','PC-ACT-123456')`,[signup,customer,activity])
    await send('refunds',undefined,403)
    await send('payments',undefined,403)
    const query='?from=2000-01-01&to=2099-01-01&q='+who
    for (const tab of ['orders','support-orders','engagements','signups','travel','adoptions','courses','checkins']) {
      const page=await send(tab+query)
      assert.ok(Array.isArray(page.items))
      if (tab==='orders') assert.equal(page.items[0].items[0].title,'商品')
    }
    await send('signups/'+signup,{action:'redeem',code:'PC-ACT-999999'},409)
    await send('signups/'+signup,{action:'redeem',code:'PC-ACT-123456'})
    await send('signups/'+signup,{action:'redeem',code:'PC-ACT-123456'},409)
    await send('travel/'+booking,{action:'completed'},409)
    for(const action of ['accepted','started','completed']) await send('travel/'+booking,{action})
    await send('orders/'+orderId,{action:'confirm'})
    await send('orders/'+orderId,{action:'confirm'},409)
    // Legacy service tickets, even those mentioning refunds, do not authorize a refund decision.
    await db.execute("INSERT INTO h5_order_support(order_id,message) VALUES(?,'咨询退货退款流程')",[orderId])
    await send('orders/'+orderId,{action:'complete'},409)
    await send('refunds/'+trade,{action:'approve'},403)
    const decision='orders/'+orderId+'/refund'
    await db.execute("UPDATE admin_access SET role='finance' WHERE user_id=?",[manager])
    assert.equal((await send('payments'+query)).paid,3990)
    assert.equal((await send('refunds'+query)).total,0)
    assert.equal((await send('orders'+query+'&status=review')).total,0)
    const service=(await send('support-orders'+query)).items[0]
    const approval={action:'approve',reason:'核对退货后全额退款',orderStatus:'confirmed',cents:3990}
    const ordinary={...approval,supportAt:service.supportAt,message:service.note}
    await send('refunds/'+trade,ordinary,409)
    await send(decision,ordinary,409)
    await db.execute("UPDATE h5_order_support SET message='整单退货退款',refund_review='pending' WHERE order_id=?",[orderId])
    const pending=(await send('refunds'+query)).items[0]
    assert.equal(pending.status,'review')
    assert.equal(pending.items[0].quantity,1)
    const ticket={message:pending.note,supportAt:pending.supportAt}
    const refund={...approval,...ticket}
    const inReview='orders'+query+'&status=review'
    const order=(await send(inReview)).items[0]
    assert.equal(order.id,orderId)
    assert.equal(order.status,'confirmed')
    assert.equal(order.refundReview,'pending')
    assert.equal(order.canReviewRefund,true)
    for (const role of ['support','operations']) {
      await db.execute('UPDATE admin_access SET role=? WHERE user_id=?',[role,manager])
      assert.equal((await send(inReview)).items[0].canReviewRefund,false)
      await send(decision,refund,403)
      await send(decision,{action:'reject',...ticket,reason:'客服不能审批'},403)
      await send('support-orders/'+orderId,{action:'resolve',...ticket,reason:'不能作为普通售后结束'},409)
    }
    await db.execute("UPDATE admin_access SET role='finance' WHERE user_id=?",[manager])
    await send('orders/'+orderId,{action:'complete'},409)
    await send('refunds/'+trade,{...refund,message:'历史消息'},409)
    await send(decision,{...refund,orderStatus:'submitted'},409)
    await send(decision,{...refund,cents:1},409)
    verifiedAmount=1
    await send('refunds/'+trade,refund,409)
    verifiedAmount=3990
    assert.equal((await rows('SELECT stock FROM h5_catalog_items WHERE id=?',[product]))[0].stock,5)
    assert.equal((await send(inReview)).total,1)
    await send('refunds/'+trade,refund)
    await send('refunds/'+trade,refund,409)
    await send(decision,refund,409)
    assert.equal((await send(inReview)).total,0)
    assert.equal((await send('refunds'+query)).items[0].status,'requested')
    assert.equal((await send('orders'+query)).items[0].status,'cancelled')
    assert.equal((await rows('SELECT stock FROM h5_catalog_items WHERE id=?',[product]))[0].stock,6)
    assert.equal((await send('orders/'+orderId+'/history')).events.length,2)
  } finally {
    globalThis.fetch=original
    config.wechatAppId=appid
    for(const name of Object.keys(process.env)) if(name.startsWith('WECHAT_PAY_') && !(name in env))delete process.env[name]
    Object.assign(process.env,env)
    server.close()
    unlinkSync(privateFile);unlinkSync(publicFile);rmdirSync(credential)
    await db.execute('DELETE FROM h5_commerce_events WHERE operator_id=?',[manager])
    await db.execute('DELETE FROM admin_audit WHERE user_id=?',[manager])
    await db.execute('DELETE FROM admin_access WHERE user_id=?',[manager])
    await db.execute('DELETE FROM h5_wechat_receipts WHERE trade_no=?',[trade])
    await db.execute('DELETE FROM h5_orders WHERE id=?',[orderId])
    await db.execute('DELETE FROM h5_catalog_items WHERE id=?',[product])
    await clearStoreFixtureQualifications([store])
    await db.execute('DELETE FROM h5_stores WHERE id=?',[store])
    await db.execute('DELETE FROM users WHERE id IN (?,?)',[manager,customer])
    await db.end()
  }
})
