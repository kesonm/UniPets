import { approveFixture, clearReviewFixtures } from './review-fixture.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { qualifications, qualificationIds, institutionPermissions, institutionContent, type QualificationType } from '../../shared/institutions.mjs'
import { createApp } from '../src/app.js'
import { db, rows } from '../src/db.js'
import { config } from '../src/config.js'

test('one account owns one store with independently reviewed qualifications and optional personal publishing', async () => {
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
    return {id:r.data.user.id as string,publicId:r.data.user.publicId as string,name:r.data.user.displayName as string,cookie:r.cookie}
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
    assert.equal((await apply('rescue',{...form,applicantUserId:admin.id})).status,400)
    const sitePath = '/h5/catalog/stores/mine'
    assert.equal((await apply('rescue',form)).status,403)
    const profile = {name:form.name,phone:form.phone,...venue}
    const openings = await Promise.all([1,2].map(()=>request(sitePath,owner.cookie,'POST',profile)))
    assert.deepEqual(openings.map(r=>r.status).sort(),[200,201],JSON.stringify(openings.map(r=>r.data)))
    const storeId = openings[0].data.id
    assert.equal(openings[1].data.id,storeId)
    stores.push(storeId)
    const publicId=(await request(sitePath,owner.cookie)).data.stores[0].publicId
    assert.match(publicId,/^MD[0-9]{8,}$/)
    assert.equal((await request('/h5/catalog/stores/number/'+publicId)).data.store.id,storeId)
    const service={storeId,category:'grooming',title:'测试洗护',description:'测试门店服务',priceCents:1000,images:[photo]}
    const job={title:'测试岗位',category:'grooming',employmentType:'part-time',salary:'面议',description:'测试内容'}
    assert.equal((await request('/h5/catalog/service-posts',owner.cookie,'POST',service)).status,403)
    assert.equal((await request('/h5/jobs/mine/'+storeId,owner.cookie,'POST',job)).status,403)
    for (const signature of [null,storeId]) {
      const body={title:'基础发布',storeId:signature}
      const post=await request('/h5/posts',owner.cookie,'POST',body)
      assert.equal(post.status,201,JSON.stringify(post.data)); assert.equal(post.data.post.storeId,signature)
      const story=await request('/h5/stories',owner.cookie,'POST',{...body,scenes:['日常记录'],publish:true})
      assert.equal(story.status,201,JSON.stringify(story.data))
      assert.equal((await request('/h5/stories/'+story.data.id)).data.story.storeId,signature)
    }
    assert.equal((await request('/h5/posts',admin.cookie,'POST',{title:'测试',storeId})).status,404)
    assert.equal((await request('/h5/posts',admin.cookie,'POST',{title:'无门店个人动态'})).status,201)
    assert.equal((await apply('rescue',{...form,storeId:randomUUID()})).status,403)
    const pair=await Promise.all([apply('rescue',form),apply('rescue',form)])
    assert.deepEqual(pair.map(r=>r.status).sort(),[201,409])
    ids.set('rescue',pair.find(r=>r.status===201)!.data.id)
    for (const type of qualificationIds.filter(t=>t!=='rescue')) {
      const r=await apply(type,qualifications[type].site?{...form,...venue}:form)
      assert.equal(r.status,201,type+': '+r.data.error);ids.set(type,r.data.id)
    }
    assert.equal((await request('/h5/catalog/stores/mine',owner.cookie)).data.stores.length,1)
    const work = (await request(root+'/workspace',owner.cookie)).data.items
    assert.equal(new Set(work.map((a:{institutionId:string})=>a.institutionId)).size,1)
    const submitted = (await request(review+'?status=pending',admin.cookie)).data.items.filter((a:{id:string})=>[...ids.values()].includes(a.id))
    assert.equal(submitted.length,qualificationIds.length)
    assert.deepEqual(new Set(submitted.map((a:{id:string})=>a.id)),new Set(ids.values()))
    for (const row of submitted) {
      assert.equal(row.storeId,storeId); assert.equal(row.storePublicId,publicId)
      assert.equal(row.applicant,owner.name)
      assert.equal(row.applicantPublicId,owner.publicId)
    }
    const approved = new Set<QualificationType>()
    for (const [type,id] of ids) {
      assert.equal((await request(hub+'/'+id)).status,404)
      assert.equal((await request(review+id,owner.cookie,'PATCH',{status:'approved'})).status,403)
      const responses=await Promise.all([1,2].map(()=>request(review+id,admin.cookie,'PATCH',{status:'approved'})))
      assert.deepEqual(responses.map(r=>r.status).sort(),[200,409],type)
      approved.add(type)
      const pub=(await request(hub+'/'+id)).data.profile
      assert.equal(pub.type,type); assert.equal(pub.name,form.name)
      for (const field of ['notes','proofs','reference','applicant','ownerId']) assert.equal(pub[field],undefined)
      assert.equal(pub.storeId,storeId)
      assert.equal((await request('/h5/catalog/stores/resolve/qualification/'+id)).data.storeId,storeId)
      const details={publicDetails:'单独展示'+type}
      assert.equal((await request(hub+'/'+id+'/details',admin.cookie,'PUT',details)).status,403)
      assert.equal((await request(hub+'/'+id+'/details',owner.cookie,'PUT',details)).status,200)
      assert.equal((await apply(type,{...form,...venue})).status,409)
      const publication=root+'/applications/'+id+'/publications'
      const draft={type:'specialty',title:'测试业务'+type,description:'测试资料',requestKey:randomUUID(),images:[photo]}
      if (!approved.has('petHospital')) assert.equal((await request(publication,owner.cookie,'POST',draft)).status,403)
      const chosen=type==='petClinic'?'sessions':institutionPermissions[type][0]
      const extra=chosen==='goods'?{productCategory:'food',priceCents:100,stock:3}:institutionContent[chosen].kind==='enrollment'?{startsAt:new Date(Date.now()+86400000).toISOString(),stock:2}:{}
      const posted=await request(publication,owner.cookie,'POST',{...draft,type:chosen,...extra})
      assert.equal(posted.status,201,type+': '+posted.data.error)
      items.push(posted.data.id);assert.equal(posted.data.module,institutionContent[chosen].module)
      assert.equal((await request('/h5/catalog/'+posted.data.id)).status,404)
      await approveFixture(origin,admin,'catalog',posted.data.id)
      const list=(await request('/h5/catalog?qualificationId='+id)).data.listings
      assert.deepEqual(list.map((r:{id:string})=>r.id),[posted.data.id])
      assert.equal(list[0].qualificationId,id)
    }
    const home='/h5/catalog/storefront/'+storeId
    assert.deepEqual(new Set((await request(home)).data.store.qualifications),new Set(qualificationIds))
    const history = await rows<{type:QualificationType}>(
      "SELECT qualification_type AS type FROM h5_store_permission_history WHERE store_id=? AND operator_id=? AND action='通过资质'",
      [storeId,admin.id])
    assert.equal(history.length,approved.size)
    assert.deepEqual(new Set(history.map(item=>item.type)),approved)
    const rename = {...profile,name:'新门店名称',logoImage:photo}
    assert.equal((await request(sitePath+'/'+storeId,admin.cookie,'PUT',rename)).status,404)
    assert.equal((await request(sitePath+'/'+storeId,owner.cookie,'PUT',rename)).status,200)
    assert.equal((await request(home)).data.store.publicId,publicId)
    for (const id of ids.values()) {
      const record=(await request(hub+'/'+id)).data.profile
      assert.equal(record.name,rename.name); assert.ok(record.logoVersion)
      assert.equal((await fetch(origin+hub+'/'+id+'/logo')).status,200)
    }
    const servicePayload={...service, requestKey:randomUUID()}
    const created=await request('/h5/catalog/service-posts',owner.cookie,'POST',servicePayload)
    assert.equal((await request('/h5/catalog/service-posts',owner.cookie,'POST',servicePayload)).data.id,created.data.id)
    assert.equal(created.status,201); items.push(created.data.id)
    const agency=ids.get('serviceAgency')!
    assert.equal((await request(root+'/applications/'+agency+'/withdraw',owner.cookie,'POST',{})).status,200)
    assert.equal((await request('/h5/catalog/service-posts',owner.cookie,'POST',service)).status,403)
    approved.delete('serviceAgency')
    assert.deepEqual((await request(home)).data.store.qualifications.sort(),[...approved].sort())
    assert.equal((await request('/h5/jobs/mine/'+storeId,owner.cookie,'POST',job)).status,201)
    const again=await apply('serviceAgency',form)
    assert.equal(again.status,201)
    assert.equal((await request(review+again.data.id,admin.cookie,'PATCH',{status:'rejected',reason:'请补充材料'})).status,200)
    assert.equal((await apply('serviceAgency',form)).status,201)
    await db.execute('UPDATE h5_stores SET enabled=FALSE WHERE id=?',[storeId])
    assert.equal((await request(home)).status,404)
    assert.equal((await request(hub+'/'+ids.get('rescue'))).status,404)
    assert.equal((await request('/h5/posts',owner.cookie,'POST',{title:'个人仍可发布'})).status,201)
  } finally {
    await clearReviewFixtures(users)
    server.close();server.closeAllConnections()
    for(const id of items) await db.execute('DELETE FROM h5_catalog_items WHERE id=?',[id])
    for(const id of users) {
      const owned=await rows<{id:string}>('SELECT id FROM h5_stores WHERE owner_user_id=?',[id]);stores.push(...owned.map(s=>s.id))
      await db.execute('DELETE j FROM h5_store_jobs j JOIN h5_stores s ON s.id=j.store_id WHERE s.owner_user_id=?',[id])
      await db.execute('DELETE FROM h5_institutions WHERE owner_user_id=?',[id])
    }
    for(const id of new Set(stores)) {
      await db.execute('DELETE FROM h5_store_permission_history WHERE store_id=?',[id])
      await db.execute('DELETE FROM h5_stores WHERE id=?',[id])
    }
    for(const id of users) await db.execute('DELETE FROM users WHERE id=?',[id])
    await db.end()
  }
})
