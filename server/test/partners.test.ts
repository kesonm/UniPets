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
  } finally {
    if(priorGift) await db.execute("UPDATE h5_partner_gifts SET contents=? WHERE tier='star'",[priorGift.contents])
    else await db.execute("DELETE FROM h5_partner_gifts WHERE tier='star'")
    for (const owner of accounts) await db.execute('DELETE FROM users WHERE id=?',[owner])
    await db.execute('DELETE FROM h5_catalog_items WHERE id=?',[product])
    await new Promise<void>((resolve,reject)=>server.close(err=>err ? reject(err) : resolve()))
    await db.end()
  }
})
