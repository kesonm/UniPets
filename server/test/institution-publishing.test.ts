import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { qualificationIds, institutionContent, type QualificationType } from '../../shared/institutions.mjs'
import { createApp } from '../src/app.js'
import { db, rows } from '../src/db.js'
import { config } from '../src/config.js'
import { approveFixture, clearReviewFixtures } from './review-fixture.js'

test('one store publishes under automatically selected qualifications and retains content on fallback', async () => {
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const origin = 'http://127.0.0.1:' + addr.port + '/api'
  // Independent administrator and storefront clients each have a per-IP request budget.
  const backOffice = createApp().listen(0, '127.0.0.1')
  await once(backOffice, 'listening')
  const officeAddress = backOffice.address()
  assert.ok(officeAddress && typeof officeAddress === 'object')
  const adminOrigin = 'http://127.0.0.1:' + officeAddress.port + '/api'
  const root = '/h5/catalog/institutions', hub = root + '/qualifications'
  const review = '/admin/stores/institutions/'
  const users: string[] = [], items: string[] = []
  async function request(path: string, cookie = '', method = 'GET', body?: unknown) {
    const res = await fetch((path.startsWith('/admin/') ? adminOrigin : origin) + path, {
      method, body: JSON.stringify(body),
      headers: { Origin: config.origins[0], 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    })
    return {status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] || ''}
  }
  async function member() {
    const result = await request('/auth/register', '', 'POST', {
      username: 'pub_' + randomUUID().slice(0,8), password: 'institution-publication-fixture',
    })
    assert.equal(result.status, 201)
    users.push(result.data.user.id)
    return { id: result.data.user.id as string, cookie: result.cookie }
  }
  try {
    const owner = await member(), admin = await member()
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?',[admin.id])
    async function approveSubmission(data: {id:string; reviewStatus:string},kind='catalog') {
      assert.equal(data.reviewStatus,'pending')
      await approveFixture(adminOrigin,admin,kind,data.id)
    }
    const photo='data:image/png;base64,'+(await sharp({create:{width:8,height:8,channels:3,background:'#ceb8a0'}}).png().toBuffer()).toString('base64')
    const ids = new Map<QualificationType,string>()
    const venue = {address:'红谷滩区测试路一号',location:{latitude:28.68,longitude:115.85},cityCode:'360100'}
    const storeName='统一门店'+randomUUID().slice(0,6)
    assert.equal((await request('/h5/catalog/stores/mine',owner.cookie,'POST',{name:storeName,phone:'0791-23456789',...venue})).status,201)
    for (const type of qualificationIds) {
      const application = await request(hub + '/' + type + '/applications', owner.cookie, 'POST', {
        name:'机构主页 ' + type, phone:'0791-23456789', reference:'测试证照', notes:'', proofs:[photo], ...venue,
      })
      assert.equal(application.status, 201, JSON.stringify(application.data))
      const id = application.data.id
      ids.set(type, id)
      assert.equal((await request(review + id, admin.cookie, 'PATCH', {status:'approved'})).status, 200)
    }
    const retailGrant = ids.get('petStore')!, agency = ids.get('serviceAgency')!, rescue = ids.get('rescue')!
    const retail = (await request(hub + '/' + retailGrant)).data.profile
    const serviceSite = (await request(hub + '/' + agency)).data.profile.storeId
    const goods = {type:'goods',title:'测试商品',description:'商品说明',productCategory:'food',priceCents:100,stock:3}
    for (let i = 0; i < 3; i++) {
      const payload = {...goods,requestKey:randomUUID(),images:[photo]}
      const [result, legacy] = await Promise.all([
        request('/h5/stores/mine/publications', owner.cookie, 'POST', {...payload, storeId:retail.storeId}),
        request(root + '/applications/' + agency + '/publications', owner.cookie, 'POST', payload),
      ])
      assert.equal(result.status, 201, JSON.stringify(result.data))
      items.push(result.data.id)
      assert.equal(legacy.status, 201)
      assert.equal(result.data.id, legacy.data.id)
      await approveSubmission(result.data)
      const detail = await request('/h5/catalog/' + result.data.id)
      assert.equal(detail.data.listing.qualificationId, retailGrant)
    }
    const service = await request('/h5/catalog/service-posts',owner.cookie,'POST',{
      storeId:serviceSite,category:'grooming',title:'测试洗护',description:'洗护项目说明',priceCents:1000,images:[photo],
    })
    assert.equal(service.status, 201)
    items.push(service.data.id)
    await approveSubmission(service.data)
    const jobs = {title:'测试岗位',category:'grooming',employmentType:'part-time',salary:'面议',description:'测试内容'}
    const jobIds = new Map<QualificationType, string>()
    const publishedIds = [...items]
    for (const [type, id] of ids) {
      const employer = '/h5/jobs/employers/' + id
      assert.equal((await request(employer, admin.cookie, 'POST', jobs)).status, 404)
      const created = await request(employer, owner.cookie, 'POST', {...jobs, images:[photo]})
      assert.equal(created.status, 201, type + ': ' + JSON.stringify(created.data))
      const jobId = created.data.id
      jobIds.set(type, jobId)
      assert.equal((await request('/h5/jobs/' + jobId)).status, 404)
      assert.deepEqual(new Set((await request(employer, owner.cookie)).data.items.map((i:{id:string}) => i.id)), new Set(jobIds.values()))
      assert.equal((await request('/admin/stores/jobs/' + jobId, admin.cookie, 'PATCH', {status:'published'})).status, 200)
      const job = (await request('/h5/jobs/' + jobId)).data.job
      assert.deepEqual([job.qualificationId, job.qualificationType, job.storeName], [retailGrant,'petStore',storeName])
      assert.equal(job.storeId, retail.storeId)
      assert.equal(job.cityCode, '360100')
      const feed = await request('/h5/jobs?storeId=' + retail.storeId)
      assert.equal(feed.status, 200, JSON.stringify(feed.data))
      assert.deepEqual(new Set(feed.data.items.map((i:{id:string}) => i.id)), new Set(jobIds.values()))
      publishedIds.push(jobId)
    }
    const rescueJob = jobIds.get('rescue')!
    assert.equal((await request('/h5/jobs/employers/' + agency + '/' + rescueJob + '/close', admin.cookie, 'PUT', {})).status, 404)
    assert.equal((await fetch(origin + '/h5/jobs/employers/' + agency + '/' + rescueJob + '/images/1',
      {headers:{Cookie:owner.cookie}})).status, 200)
    const storeJobs = (await request('/h5/catalog/storefront/' + retail.storeId + '?kind=job')).data.items
    assert.deepEqual(new Set(storeJobs.map((i:{id:string}) => i.id)), new Set(jobIds.values()))
    const oldJob = randomUUID()
    await db.execute(`INSERT INTO h5_store_jobs(id,store_id,title,category,employment_type,salary,description,status,published_at)
      VALUES (?,?,'旧岗位','sales','part-time','面议','测试旧链接','published',NOW())`, [oldJob, retail.storeId])
    const oldDetail = (await request('/h5/jobs/' + oldJob)).data.job
    assert.deepEqual([oldDetail.storeId, oldDetail.storeName], [retail.storeId, retail.name])
    const retailListings = await request('/h5/jobs?qualificationId=' + retailGrant)
    assert.ok(retailListings.data.items.some((i:{id:string}) => i.id === oldJob))
    assert.ok(!(await request('/h5/jobs?qualificationId=' + agency)).data.items.some((i:{id:string}) => i.id === oldJob))
    publishedIds.push(oldJob)

    const meeting = {title:'同城宠友交流', description:'大家一起交流各自的养宠经验和出行安排。',
      venue:'本地测试活动中心', capacity:12, images:[photo],
      startsAt:new Date(Date.now()+86400000).toISOString(), endsAt:new Date(Date.now()+90000000).toISOString()}
    const activityIds = new Set<string>()
    for (const [type, id] of ids) {
      const body = {...meeting,requestKey:randomUUID()}
      const result = await request('/h5/activities', owner.cookie, 'POST', {...body, qualificationId:id})
      assert.equal(result.status, 201, type + ': ' + JSON.stringify(result.data))
      const retry = await request('/h5/activities', owner.cookie, 'POST', {...body,storeId:retail.storeId})
      assert.equal(retry.data.id, result.data.id)
      await approveSubmission(result.data,'activity')
      const detail = (await request('/h5/activities/' + result.data.id)).data.activity
      assert.equal(detail.qualificationId, retailGrant)
      assert.equal(detail.storeId, retail.storeId)
      assert.equal(detail.cityCode, '360100')
      activityIds.add(result.data.id)
      if (type === 'serviceAgency') {
        const activityPath = '/h5/activities/' + result.data.id
        const signup = await request(activityPath + '/signup', admin.cookie, 'POST', {contactPhone:'0791-23456789'})
        assert.equal(signup.status, 201, JSON.stringify(signup.data))
        assert.equal((await request(activityPath, admin.cookie)).data.activity.mySignup.id, signup.data.id)
        assert.equal((await request(activityPath + '/signup', admin.cookie, 'DELETE', {})).status, 200)
      }
      publishedIds.push(result.data.id)
    }
    const listing = (await request('/h5/activities?storeId=' + retail.storeId + '&page=1')).data
    assert.deepEqual(new Set(listing.activities.map((i:{id:string}) => i.id)), activityIds)
    assert.equal(listing.hasMore, false)
    assert.deepEqual((await request('/h5/activities?qualificationId=' + retailGrant + '&page=2')).data.activities, [])
    const guest = await member()
    const pet = await request('/pets',guest.cookie,'POST',{name:'小团',species:'cat'})
    assert.equal(pet.status,201)
    const show = await request('/h5/activities',owner.cookie,'POST',{...meeting,storeId:retail.storeId,performanceType:'runway'})
    assert.equal(show.status,201)
    publishedIds.push(show.data.id)
    await approveSubmission(show.data,'activity')
    assert.ok((await request('/h5/activities?performance=runway')).data.activities.some((a:{id:string})=>a.id===show.data.id))
    const showPath='/h5/activities/'+show.data.id
    const entrant={contactPhone:'0791-12345678',participantRole:'contestant'}
    assert.equal((await request(showPath+'/signup',guest.cookie,'POST',entrant)).status,400)
    assert.equal((await request(showPath+'/signup',guest.cookie,'POST',{...entrant,petId:pet.data.pet.id})).status,201)
    assert.equal((await request(showPath+'/signup',admin.cookie,'POST',{...entrant,participantRole:'spectator'})).status,201)
    const roster=await request(showPath+'/signups',owner.cookie)
    assert.deepEqual(new Set(roster.data.signups.map((s:{participantRole:string})=>s.participantRole)),new Set(['contestant','spectator']))
    for (const type of ['guide','blessing','place','hotel'] as const) {
      const template = institutionContent[type]
      const posted = await request(root + '/applications/' + agency + '/publications', owner.cookie, 'POST', {
        type, title:'频道展示 ' + type, description:'查询对应机构发布的内容', requestKey:randomUUID(), images:[photo],
      })
      assert.equal(posted.status, 201)
      items.push(posted.data.id)
      await approveSubmission(posted.data)
      publishedIds.push(posted.data.id)
      if (type === 'hotel' || type === 'place') {
        const path='/h5/catalog/travel-bookings/'+posted.data.id
        const payload={petId:pet.data.pet.id,travelDay:'2099-03-01',...(type==='hotel'?{checkoutDay:'2099-03-02'}:{}),phone:'+86 18888888888',details:'交接前电话联系'}
        const first=await request(path,guest.cookie,'POST',payload)
        assert.equal(first.status,201,JSON.stringify(first.data))
        assert.equal((await request(path,guest.cookie,'POST',payload)).data.id,first.data.id)
        const update=path+'/'+first.data.id+'/status'
        assert.equal((await request(update,guest.cookie,'POST',{status:'started'})).status,403)
        for(const status of ['accepted','started','completed']) assert.equal((await request(update,owner.cookie,'POST',{status})).status,200)
        assert.equal((await request(path,guest.cookie)).data.bookings[0].status,'completed')
      }
      const channel = await request('/h5/catalog?module=' + template.module + '&category=' + template.category + '&q=' + type)
      // The legacy agency URL identifies the store. Transport routes use its logistics grant.
      const listing = channel.data.listings.find((i:{id:string}) => i.id === posted.data.id)
      assert.ok(listing, type)
      assert.equal(listing.qualificationId, type === 'place' ? ids.get('petLogistics') : agency, type)
    }
    const charityTypes = ['rescueNews','adoption','donation','petition','projectNews','volunteer','recruitment','ambassador','charityBundle'] as const
    const testedCategories = new Set<string>()
    for(const type of charityTypes){
      const template = institutionContent[type]
      const grant = type==='adoption' || type==='rescueNews' ? rescue : ids.get('charity')
      const publication = await request(root+'/applications/'+grant+'/publications',owner.cookie,'POST',{
        type,title:'公益栏目实测 '+type,description:'查看活动详情、机构及参与方式',requestKey:randomUUID(),
        ...(template.kind==='enrollment' ? {startsAt:meeting.startsAt,stock:3} : {}),
        ...(type==='adoption' ? {adoption:{petName:'小团',petType:'cat',city:'南昌市',requirements:'按时喂养'}} : {}),
      })
      assert.equal(publication.status,201,type+': '+JSON.stringify(publication.data))
      const itemId=publication.data.id
      items.push(itemId);publishedIds.push(itemId);testedCategories.add(template.category)
      await approveSubmission(publication.data)
      const listings=await request('/h5/catalog?module=charity&category='+template.category+'&q='+type)
      assert.ok(listings.data.listings.some((i:{id:string})=>i.id===itemId),type)
      assert.equal((await request('/h5/catalog/'+itemId)).data.listing.institutionContent,type)
      if(template.kind==='enrollment'){
        const enrollment=await request('/h5/catalog/'+itemId+'/participation',guest.cookie,'POST',{note:'公益物资或志愿活动报名'})
        assert.equal(enrollment.status,200)
        assert.equal(enrollment.data.engagement.status,'joined')
      }else if(type==='adoption'){
        assert.equal((await request(root+'/items/'+itemId+'/adoption/apply',guest.cookie,'POST',{phone:'13912345678',note:'有养宠经验'})).status,201)
      }
    }
    assert.equal(testedCategories.size,9)
    const lesson = {title:'每周学习计划', badgeName:'完成训练', steps:[{title:'第一项任务'},{title:'第二项任务'}]}
    for (const type of ['petSchool','training'] as const) {
      const id = ids.get(type)!
      const track = type === 'petSchool' ? 'pet' : 'owner'
      const payload = {...lesson, requestKey:randomUUID(), track, stage:track === 'pet' ? 'primary' : 'novice',coverImage:photo}
      const created = await request('/h5/education/tasks', owner.cookie, 'POST', {...payload,storeId:retail.storeId})
      assert.equal(created.status, 201)
      publishedIds.push(created.data.id)
      await approveSubmission(created.data,'task')
      const first = (await request('/h5/education/tasks?qualificationId=' + id + '&page=1')).data
      assert.deepEqual(first.tasks.map((t:{id:string}) => t.id), [created.data.id])
      assert.equal(first.tasks[0].storeId, retail.storeId)
      assert.equal(first.tasks[0].qualificationId, id)
      assert.equal(first.hasMore, false)
      assert.deepEqual((await request('/h5/education/tasks?qualificationId=' + id + '&page=2')).data.tasks, [])
      assert.equal((await request('/h5/education/tasks', owner.cookie, 'POST', {...payload, qualificationId:retailGrant})).data.id, created.data.id)
      assert.equal((await request('/h5/education/tasks', owner.cookie, 'POST', {...payload, qualificationId:randomUUID(), storeId:retail.storeId})).status, 403)
    }
    const tooLarge = 'data:image/png;base64,' + Buffer.alloc(2*1024*1024 + 1).toString('base64')
    assert.equal((await request('/h5/activities', owner.cookie, 'POST', {...meeting, qualificationId:agency, images:[tooLarge]})).status, 413)
    assert.equal((await request('/h5/education/tasks', owner.cookie, 'POST', {...lesson, track:'pet', stage:'primary',
      qualificationId:ids.get('petSchool'), coverImage:tooLarge})).status, 413)
    assert.ok(publishedIds.length > 20)
    const personalIds: string[] = []
    for (let page = 1; ; page++) {
      const result = await request('/h5/posts/mine?tab=published&page=' + page, owner.cookie)
      assert.equal(result.status, 200, JSON.stringify(result.data.error))
      personalIds.push(...result.data.items.map((item:{id:string}) => item.id))
      if (!result.data.hasMore) break
    }
    assert.equal(personalIds.length, publishedIds.length)
    assert.deepEqual(new Set(personalIds), new Set(publishedIds))
    assert.equal((await request('/h5/posts/mine/counts', owner.cookie)).data.counts.published, publishedIds.length)
    assert.equal((await request('/h5/posts/mine/counts', admin.cookie)).data.counts.published, 0)
    assert.equal((await request(root + '/applications/' + retailGrant + '/withdraw',owner.cookie,'POST',{})).status,200)
    assert.equal((await request('/h5/jobs/' + rescueJob)).data.job.qualificationId, agency)
    assert.ok((await request('/h5/jobs?qualificationId=' + agency)).data.items.some((i:{id:string}) => i.id === oldJob))
    assert.equal((await fetch(origin + '/h5/jobs/' + rescueJob + '/images/1')).status, 200)
    assert.equal((await request(showPath)).data.activity.qualificationId, agency)
    assert.equal((await request(showPath+'/signups',owner.cookie)).data.signups.length,2)
    for (const [table, itemId] of [['h5_store_jobs',rescueJob],['h5_offline_activities',show.data.id]]) {
      const [row] = await rows(`SELECT store_id,qualification_id,original_qualification_id FROM ${table} WHERE id=?`, [itemId])
      assert.deepEqual([row.store_id,row.qualification_id,row.original_qualification_id], [retail.storeId,agency,retailGrant])
    }
    assert.equal((await request('/h5/catalog/' + items[0])).status,404)
    assert.equal((await request('/h5/jobs/employers/' + retailGrant, owner.cookie, 'POST', jobs)).status, 201)
    assert.equal((await request('/h5/jobs/employers/' + agency + '/' + rescueJob + '/close', owner.cookie, 'PUT', {})).status, 200)
    assert.equal((await request('/h5/jobs/' + rescueJob)).status, 404)
    assert.equal((await fetch(origin + '/h5/jobs/' + rescueJob + '/images/1')).status, 404)

    const renewal = await request(hub + '/petStore/applications', owner.cookie, 'POST', {
      name:'机构主页 petStore', phone:'0791-23456789', reference:'换证', proofs:[photo], ...venue,
    })
    assert.equal(renewal.status, 201)
    const renewed = renewal.data.id
    // A review may replace a prior expiry. The old grant remains available for auditing.
    await db.execute('UPDATE h5_store_qualifications SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 DAY WHERE id=?',[renewed])
    const approval = await request(review + renewed, admin.cookie, 'PATCH', {status:'approved',expiresAt:null})
    assert.equal(approval.status, 200)
    assert.equal((await request('/h5/catalog/' + items[0])).data.listing.qualificationId, renewed)
    const [restored] = await rows('SELECT store_id,original_qualification_id FROM h5_catalog_items WHERE id=?',[items[0]])
    assert.deepEqual([restored.store_id,restored.original_qualification_id], [retail.storeId,retailGrant])
    assert.equal((await request(showPath)).data.activity.qualificationId, renewed)
    assert.equal((await request('/h5/jobs/' + rescueJob)).status, 404, 'a closed job must stay closed')
    await db.execute('UPDATE h5_store_qualifications SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 DAY WHERE id=?',[renewed])
    assert.equal((await request('/h5/catalog/' + items[0])).status,404)
    const blocked = await request('/h5/stores/mine/publications',owner.cookie,'POST',{...goods,requestKey:randomUUID(),images:[photo]})
    assert.equal(blocked.status,403)
    // With only the logistics grant withdrawn, the agency must not take over transport routes.
    assert.equal((await request(root + '/applications/' + ids.get('petLogistics') + '/withdraw',owner.cookie,'POST',{})).status,200)
    const remaining = (await request('/h5/stores/mine/permissions',owner.cookie)).data.permissions
    assert.ok(remaining.includes('nearby'))
    assert.ok(!remaining.includes('place'))
    const route = await request(root + '/applications/' + agency + '/publications',owner.cookie,'POST',{
      type:'place', title:'宠物专线', description:'南昌至广州', requestKey:randomUUID(), images:[photo],
    })
    assert.equal(route.status,403)
  } finally {
    server.close()
    server.closeAllConnections()
    backOffice.close()
    backOffice.closeAllConnections()
    await clearReviewFixtures(users)
    for (const id of items) {
      await db.execute('DELETE FROM h5_engagements WHERE item_id=?', [id])
      await db.execute('DELETE FROM h5_catalog_items WHERE id=?', [id])
    }
    for (const id of users) {
      await db.execute('DELETE FROM h5_education_tasks WHERE user_id=?', [id])
      await db.execute('DELETE FROM h5_offline_activities WHERE user_id=?', [id])
      await db.execute('DELETE j FROM h5_store_jobs j JOIN h5_stores s ON s.id=j.store_id WHERE s.owner_user_id=?', [id])
      await db.execute('DELETE h FROM h5_store_permission_history h JOIN h5_stores s ON s.id=h.store_id WHERE s.owner_user_id=?', [id])
      await db.execute('DELETE FROM h5_institutions WHERE owner_user_id=?', [id])
      await db.execute('DELETE FROM h5_stores WHERE owner_user_id=?', [id])
      await db.execute('DELETE FROM users WHERE id=?', [id])
    }
    await db.end()
  }
})
