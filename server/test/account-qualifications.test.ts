import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { qualificationIds, institutionPermissions, institutionContent, type QualificationType } from '../../shared/institutions.mjs'
import { createApp } from '../src/app.js'
import { db, rows } from '../src/db.js'
import { config } from '../src/config.js'

test('account applications, review and public homes are independent for all eight qualifications', async () => {
  const server = createApp().listen(0,'127.0.0.1')
  await once(server,'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const origin = 'http://127.0.0.1:'+addr.port+'/api'
  const root = '/h5/catalog/institutions', hub = root+'/qualifications'
  const review = '/admin/stores/institutions/'
  const users:string[]=[], items:string[]=[], stores:string[]=[]
  async function request(path:string, cookie='', method='GET', body?:unknown) {
    const res = await fetch(origin+path,{method,body:JSON.stringify(body),headers:{Origin:config.origins[0],
      'Content-Type':'application/json',...(cookie ? {Cookie:cookie} : {})}})
    const data = await res.json()
    return {status:res.status,data,cookie:res.headers.get('set-cookie')?.split(';')[0] || ''}
  }
  async function member() {
    const r = await request('/auth/register','','POST',{username:'qual_'+randomUUID().slice(0,8),password:'account-qualification-fixture'})
    assert.equal(r.status,201); users.push(r.data.user.id)
    return {id:r.data.user.id as string,cookie:r.cookie}
  }
  try {
    const owner = await member(), admin = await member()
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?',[admin.id])
    const photo='data:image/png;base64,'+(await sharp({create:{width:8,height:8,channels:3,background:'#ceb8a0'}}).png().toBuffer()).toString('base64')
    const form={name:'同名机构'+randomUUID().slice(0,6),phone:'0791-23456789',reference:'审核专用',notes:'私有说明',proofs:[photo]}
    const venue={address:'红谷滩区测试路一号',location:{latitude:28.68,longitude:115.85},cityCode:'360100'}
    const ids = new Map<QualificationType,string>()
    const apply = (type:QualificationType,data:object) => request(hub+'/'+type+'/applications',owner.cookie,'POST',data)
    assert.equal((await request(hub+'/rescue/applications','','POST',form)).status,401)
    assert.equal((await apply('petHospital',form)).status,400)
    const pair=await Promise.all([apply('rescue',form),apply('rescue',form)])
    assert.deepEqual(pair.map(r=>r.status).sort(),[201,409])
    ids.set('rescue',pair.find(r=>r.status===201)!.data.id)
    for (const type of qualificationIds.filter(t=>t!=='rescue')) {
      const r=await apply(type,['petStore','serviceAgency','petHospital','petClinic'].includes(type)?{...form,...venue}:form)
      assert.equal(r.status,201,type+': '+r.data.error);ids.set(type,r.data.id)
    }
    assert.equal((await request('/h5/catalog/stores/mine',owner.cookie)).data.stores.length,0)
    const work = (await request(root+'/workspace',owner.cookie)).data.items
    assert.equal(new Set(work.map((a:{institutionId:string})=>a.institutionId)).size,8)
    for (const [type,id] of ids) {
      assert.equal((await request(hub+'/'+id)).status,404)
      assert.equal((await request(review+id,owner.cookie,'PATCH',{status:'approved'})).status,403)
      const responses=await Promise.all([1,2].map(()=>request(review+id,admin.cookie,'PATCH',{status:'approved'})))
      assert.deepEqual(responses.map(r=>r.status).sort(),[200,409],type)
      const pub=(await request(hub+'/'+id)).data.profile
      assert.equal(pub.type,type); assert.equal(pub.name,form.name)
      for (const field of ['notes','proofs','reference','applicant','ownerId']) assert.equal(pub[field],undefined)
      if (['petStore','serviceAgency'].includes(type)) {assert.ok(pub.storeId);stores.push(pub.storeId)}
      else assert.equal(pub.storeId,null)
      const details={publicDetails:'单独展示'+type}
      assert.equal((await request(hub+'/'+id+'/details',admin.cookie,'PUT',details)).status,403)
      assert.equal((await request(hub+'/'+id+'/details',owner.cookie,'PUT',details)).status,200)
      assert.equal((await apply(type,{...form,...venue})).status,409)
      const publication=root+'/applications/'+id+'/publications'
      const draft={type:'specialty',title:'测试业务'+type,description:'测试资料',requestKey:randomUUID(),images:[photo]}
      if (type !== 'petHospital') assert.equal((await request(publication,owner.cookie,'POST',draft)).status,403)
      const chosen=institutionPermissions[type][0]
      const extra=chosen==='goods'?{productCategory:'food',priceCents:100,stock:3}:institutionContent[chosen].kind==='enrollment'?{startsAt:new Date(Date.now()+86400000).toISOString(),stock:2}:{}
      const posted=await request(publication,owner.cookie,'POST',{...draft,type:chosen,...extra})
      assert.equal(posted.status,201,type+': '+posted.data.error)
      items.push(posted.data.id);assert.equal(posted.data.module,institutionContent[chosen].module)
      const list=(await request('/h5/catalog?qualificationId='+id)).data.listings
      assert.deepEqual(list.map((r:{id:string})=>r.id),[posted.data.id])
      assert.equal(list[0].qualificationId,id)
    }
    assert.equal(new Set(stores).size,2)
    const retail=(await request(hub+'/retail/mine',owner.cookie)).data.store
    const retailGrant=ids.get('petStore')!, agency=ids.get('serviceAgency')!, rescue=ids.get('rescue')!
    assert.equal(retail.id,(await request(hub+'/'+retailGrant)).data.profile.storeId)
    const serviceStore=(await request(hub+'/'+agency)).data.profile.storeId
    const nearby={category:'grooming',title:'独立服务',description:'洗护测试',priceCents:1000,images:[photo]}
    assert.equal((await request('/h5/catalog/service-posts',owner.cookie,'POST',{...nearby,storeId:retail.id})).status,403)
    const service=await request('/h5/catalog/service-posts',owner.cookie,'POST',{...nearby,storeId:serviceStore})
    assert.equal(service.status,201,service.data.error);items.push(service.data.id)
    assert.equal((await request('/h5/catalog/service-posts/'+service.data.id)).data.post.qualificationId,agency)
    const jobs={title:'测试岗位',category:'grooming',employmentType:'part-time',salary:'面议',description:'测试内容'}
    assert.notEqual((await request('/h5/jobs/mine/'+serviceStore,owner.cookie,'POST',jobs)).status,201)
    await db.execute('UPDATE h5_stores SET enabled=FALSE WHERE id=?',[retail.id])
    assert.equal((await request(hub+'/'+retailGrant)).status,404)
    assert.equal((await request(hub+'/'+agency)).status,200)
    assert.equal((await request(hub+'/'+rescue)).status,200)
    assert.equal((await request(root+'/applications/'+rescue+'/withdraw',owner.cookie,'POST',{})).status,200)
    assert.equal((await request(hub+'/'+rescue)).status,404)
    const again=await apply('rescue',form)
    assert.equal(again.status,201)
    assert.equal((await request(review+again.data.id,admin.cookie,'PATCH',{status:'rejected',reason:'请补充材料'})).status,200)
    assert.equal((await apply('rescue',form)).status,201)
  } finally {
    server.close();server.closeAllConnections()
    for(const id of items) await db.execute('DELETE FROM h5_catalog_items WHERE id=?',[id])
    for(const id of users) {
      const owned=await rows<{id:string}>('SELECT id FROM h5_stores WHERE owner_user_id=?',[id]);stores.push(...owned.map(s=>s.id))
      await db.execute('DELETE FROM h5_institutions WHERE owner_user_id=?',[id])
    }
    for(const id of new Set(stores)) await db.execute('DELETE FROM h5_stores WHERE id=?',[id])
    for(const id of users) await db.execute('DELETE FROM users WHERE id=?',[id])
  }
})
