import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'
import { paidCartFixture } from './cart-fixture.js'

test('check-in, redemption, cancellation and partner approvals settle once per account',async () => {
  const server = createApp().listen(0,'127.0.0.1')
  await once(server,'listening')
  const address = server.address()
  assert.ok(address && typeof address==='object')
  const root='http://127.0.0.1:'+address.port+'/api'
  const accounts:string[]=[]
  const product=randomUUID()
  const store=randomUUID()
  const [priorGift]=await rows<{contents:string}>("SELECT contents FROM h5_partner_gifts WHERE tier='star'")
  async function request(cookie:string,path:string,method='GET',body?:unknown,status=200) {
    const response=await fetch(root+path,{method,body:JSON.stringify(body),
      headers:{'Content-Type':'application/json',Origin:config.origins[0],Cookie:cookie}})
    const json=await response.json()
    assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(json))
    return {json,cookie:response.headers.get('set-cookie')?.split(';')[0]??''}
  }
  async function signup() {
    const result=await request('','/auth/register','POST',{username:'partner_'+randomUUID().slice(0,8),password:'integration-fixture'},201)
    accounts.push(result.json.user.id)
    return result
  }
  try {
    const member=await signup()
    const admin=await signup()
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?',[admin.json.user.id])
    await db.execute(`INSERT INTO h5_catalog_items
      (id,module,kind,category,title,provider,description,published,stock,price_cents)
      VALUES (?,'shop','product','toy','test toy','test shop','test reward',TRUE,4,1001)`,[product])
    const self=(path:string,method='GET',body?:unknown,status=200) => request(member.cookie,path,method,body,status)
    const review=(path:string,method='GET',body?:unknown,status=200) => request(admin.cookie,'/admin/partners'+path,method,body,status)
    const hub='/h5/catalog/partners'
    await self('/admin/partners/goods/'+product,'PUT',{points:10},403)
    await review('/goods/'+product,'PUT',{points:10})
    const status=async ()=>(await self(hub+'/rewards?statusOnly=1')).json
    assert.deepEqual(await status(), {checkedIn:false})
    const signins = await Promise.all([0,1].map(()=>self(hub+'/checkin','POST',{})))
    assert.deepEqual(signins.map(r => r.json.awardedPoints).sort((a,b) => a-b),[0,10])
    assert.ok(signins.every(r => r.json.balance === 10 && r.json.day === signins[0].json.day))
    assert.deepEqual(await status(), {checkedIn:true})
    const summary=async ()=>(await self(hub+'/rewards')).json
    assert.equal((await summary()).balance,10)
    assert.ok((await summary()).items.some((item:{id:string})=>item.id===product))
    const items=[{itemId:product,unitCents:1001,quantity:1}]
    const redemption={points:10,items,requestKey:randomUUID()}
    const orders=await Promise.all([0,1].map(()=>self('/h5/orders','POST',redemption)))
    assert.equal(orders[0].json.order.id,orders[1].json.order.id)
    assert.equal(orders[0].json.order.totalCents,0)
    assert.equal((await summary()).balance,0)
    await self('/h5/orders','POST',{...redemption,requestKey:randomUUID()},409)
    await Promise.all([0,1].map(()=>self('/h5/orders/'+orders[0].json.order.id+'/cancel','POST',{})))
    assert.equal((await summary()).balance,10)

    const form={name:'测试联系人',phone:'13900000000',note:'合作意向'}
    const giftContents='测试玩具一件 '+product
    await review('/gifts/star','PUT',{contents:giftContents})
    const offers=(await request('',hub+'/gifts')).json.items
    assert.ok(offers.some((g:{contents:string})=>g.contents===giftContents))
    for(const kind of ['host','creator','franchise']) {
      const body=kind==='host' ? {...form,tier:'star',giftContents} : kind==='creator'
        ? {...form,accounts:[{platform:'平台一',handle:'sample',followers:60},{platform:'平台二',handle:'sample',followers:40}]} : form
      await self(hub+'/application/'+kind,'POST',body,201)
      const app=(await self(hub+'/application/'+kind)).json.application
      assert.equal(app.status,'pending')
      const path='/applications/'+app.id
      if(kind==='host') {
        assert.equal(app.feeCents,29900)
        assert.equal(app.giftContents,giftContents)
        await review(path,'POST',{status:'approved',note:''},400)
        await self('/h5/orders','POST',{items,requestKey:randomUUID(),expectedPercent:88},409)
      }
      await review(path,'POST',{status:'approved',note:'验证完成',reference:randomUUID()})
      assert.equal((await self(hub+'/application/'+kind)).json.application.status,'approved')
      if(kind==='host') {
        await review(path+'/fulfill','POST',{note:'到店领取'})
        assert.equal((await self(hub+'/application/host')).json.application.deliveryNote,'到店领取')
        await review(path+'/fulfill','POST',{note:'重复领取'},409)
      }
    }
    assert.ok((await self('/h5/creator-account')).json.creator)
    const discounted={items,requestKey:randomUUID(),expectedPercent:88}
    await self('/h5/orders','POST',discounted,402)
    const [unpurchased]=await rows('SELECT stock FROM h5_catalog_items WHERE id=?',[product])
    assert.equal(unpurchased.stock,4)
    const sale=await paidCartFixture(member.json.user.id,discounted,881)
    assert.equal(sale.totalCents,881)

    const owner=member.json.user
    const getAdmin=async(path:string)=>(await request(admin.cookie,'/admin/'+path)).json
    const applications=(await review('/applications?status=approved&kind=host&q='+owner.publicId)).json.items
    assert.equal(applications.length,1)
    assert.equal(applications[0].publicId,owner.publicId)
    assert.ok(applications[0].payment_reference)
    const appPath='/applications/'+applications[0].id
    const pause={action:'pause',reason:'审核测试',expectedStatus:'approved',expectedTier:'star'}
    await self('/admin/partners'+appPath+'/manage','POST',pause,403)
    await review(appPath+'/manage','POST',pause)
    await review(appPath+'/manage','POST',pause,409)
    assert.equal((await self(hub+'/application/host')).json.application.status,'paused')
    await review(appPath+'/manage','POST',{...pause,action:'restore',expectedStatus:'paused'})
    const platinum=(await review('/gifts')).json.items.find((p:{tier:string})=>p.tier==='platinum')
    await review(appPath+'/manage','POST',{...pause,action:'tier',tier:'platinum',revision:platinum.revision})
    const adjusted=(await self(hub+'/application/host')).json.application
    assert.equal(adjusted.percent,platinum.percent)
    assert.equal(adjusted.feeCents,29900)
    assert.equal(adjusted.deliveryNote,'到店领取')
    const history=(await review(appPath+'/history')).json
    assert.equal(Number(history.summary.savings),120)
    assert.equal(history.items[0].action,'调整等级')
    assert.ok((await review('/points?q='+owner.publicId)).json.items.length>0)

    const pet=randomUUID()
    await db.execute("INSERT INTO pets(id,user_id,name,notes) VALUES (?,?,'测试宠物','')",[pet,owner.id])
    await db.execute("INSERT INTO h5_stores(id,owner_user_id,name) VALUES (?,?,'测试门店')",[store,owner.id])
    assert.equal((await getAdmin('members/users/'+owner.id)).record.storeName,'测试门店')
    assert.equal((await getAdmin('members/pets/'+pet)).record.registration,'未登记')
    assert.equal((await getAdmin('members/stores/'+store)).record.ownerId,owner.publicId)
    assert.equal((await getAdmin('users?q='+owner.publicId)).items[0].id,owner.id)
    assert.equal((await getAdmin('stores/bound?q='+owner.publicId)).items[0].id,store)

    const settings=await getAdmin('home-settings')
    const home={revision:settings.revision,layout:structuredClone(settings.layout)}
    home.layout.entries.reverse()
    home.layout.lanes.deal.interval=6100
    const duplicate=structuredClone(home)
    duplicate.layout.entries[1].id=duplicate.layout.entries[0].id
    await self('/admin/home-settings','PUT',home,403)
    await request(admin.cookie,'/admin/home-settings','PUT',duplicate,400)
    await request(admin.cookie,'/admin/home-settings','PUT',home)
    try {
      await request(admin.cookie,'/admin/home-settings','PUT',home,409)
      assert.deepEqual((await request('','/h5/home-settings')).json,{layout:home.layout})
    } finally {
      await request(admin.cookie,'/admin/home-settings','PUT',{revision:settings.revision+1,layout:settings.layout})
    }
    const current=(await review('/gifts')).json.items.find((p:{tier:string})=>p.tier==='star')
    const plan={contents:current.contents,priceCents:38800,percent:81,revision:current.revision}
    await review('/gifts/star','PUT',plan)
    try{
      await review('/gifts/star','PUT',plan,409)
      const publicPlan=(await request('',hub+'/gifts')).json.items.find((p:{tier:string})=>p.tier==='star')
      assert.equal(publicPlan.percent,81)
      assert.equal(publicPlan.priceCents,38800)
      const applicant=await signup()
      const body={...form,tier:'star',giftContents}
      await request(applicant.cookie,hub+'/application/host','POST',body,409)
      const quoted={...body,expectedFee:38800,expectedPercent:81}
      await request(applicant.cookie,hub+'/application/host','POST',quoted,201)
      const first=(await request(applicant.cookie,hub+'/application/host')).json.application
      await review('/applications/'+first.id,'POST',{status:'rejected',note:'提交材料不全'})
      await request(applicant.cookie,hub+'/application/host','POST',quoted,201)
      const retry=(await request(applicant.cookie,hub+'/application/host')).json.application
      const events=(await review('/applications/'+retry.id+'/history')).json.items
      assert.deepEqual(events.map((e:{action:string})=>e.action),['重新申请','退回申请','申请入驻'])
      assert.equal(events[1].reason,'提交材料不全')
    } finally {
      await review('/gifts/star','PUT',{contents:current.contents,priceCents:current.priceCents,
        percent:current.percent,revision:current.revision+1})
    }

  } finally {
    if(priorGift) await db.execute("UPDATE h5_partner_gifts SET contents=? WHERE tier='star'",[priorGift.contents])
    else await db.execute("DELETE FROM h5_partner_gifts WHERE tier='star'")
    await db.execute('DELETE FROM h5_stores WHERE id=?',[store])
    for (const owner of accounts) await db.execute('DELETE FROM users WHERE id=?',[owner])
    await db.execute('DELETE FROM h5_catalog_items WHERE id=?',[product])
    await new Promise<void>((resolve,reject)=>server.close(err=>err ? reject(err) : resolve()))
    await db.end()
  }
})
