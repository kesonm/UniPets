import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { qualificationIds, institutionContent, type QualificationType } from '../../shared/institutions.mjs'
import { createApp } from '../src/app.js'
import { db } from '../src/db.js'
import { config } from '../src/config.js'

test('approved institutions publish activities, tasks, guides and reviewed jobs under their own identities', async () => {
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const origin = 'http://127.0.0.1:' + addr.port + '/api'
  const root = '/h5/catalog/institutions', hub = root + '/qualifications'
  const review = '/admin/stores/institutions/'
  const users: string[] = [], items: string[] = []
  async function request(path: string, cookie = '', method = 'GET', body?: unknown) {
    const res = await fetch(origin + path, {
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
      const result = await request(root + '/applications/' + retailGrant + '/publications', owner.cookie, 'POST',
        {...goods,requestKey:randomUUID(),images:[photo]})
      assert.equal(result.status, 201, JSON.stringify(result.data))
      items.push(result.data.id)
    }
    const service = await request('/h5/catalog/service-posts',owner.cookie,'POST',{
      storeId:serviceSite,category:'grooming',title:'测试洗护',description:'洗护项目说明',priceCents:1000,images:[photo],
    })
    assert.equal(service.status, 201)
    items.push(service.data.id)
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
      assert.deepEqual((await request(employer, owner.cookie)).data.items.map((i:{id:string}) => i.id), [jobId])
      assert.equal((await request('/admin/stores/jobs/' + jobId, admin.cookie, 'PATCH', {status:'published'})).status, 200)
      const job = (await request('/h5/jobs/' + jobId)).data.job
      assert.deepEqual([job.qualificationId, job.qualificationType, job.storeName], [id,type,storeName])
      assert.equal(job.storeId, retail.storeId)
      assert.equal(job.cityCode, '360100')
      const feed = await request('/h5/jobs?qualificationId=' + id)
      assert.equal(feed.status, 200, JSON.stringify(feed.data))
      assert.deepEqual(feed.data.items.map((i:{id:string}) => i.id), [jobId])
      publishedIds.push(jobId)
    }
    const rescueJob = jobIds.get('rescue')!
    assert.equal((await request('/h5/jobs/employers/' + agency + '/' + rescueJob + '/close', owner.cookie, 'PUT', {})).status, 409)
    assert.equal((await fetch(origin + '/h5/jobs/employers/' + agency + '/' + rescueJob + '/images/1',
      {headers:{Cookie:owner.cookie}})).status, 404)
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
    for (const [type, id] of ids) {
      const result = await request('/h5/activities', owner.cookie, 'POST', {...meeting, qualificationId:id})
      if (type === 'petHospital' || type === 'petClinic') {
        assert.equal(result.status, 403)
      } else {
        assert.equal(result.status, 201, type + ': ' + JSON.stringify(result.data))
        const detail = (await request('/h5/activities/' + result.data.id)).data.activity
        assert.equal(detail.qualificationId, id)
        assert.equal(detail.cityCode, '360100')
        const listing = (await request('/h5/activities?qualificationId=' + id + '&page=1')).data
        assert.deepEqual(listing.activities.map((i:{id:string}) => i.id), [result.data.id])
        assert.equal(listing.hasMore, false)
        assert.deepEqual((await request('/h5/activities?qualificationId=' + id + '&page=2')).data.activities, [])
        if (type === 'serviceAgency') {
          const activityPath = '/h5/activities/' + result.data.id
          const signup = await request(activityPath + '/signup', admin.cookie, 'POST', {contactPhone:'0791-23456789'})
          assert.equal(signup.status, 201, JSON.stringify(signup.data))
          assert.equal((await request(activityPath, admin.cookie)).data.activity.mySignup.id, signup.data.id)
          assert.equal((await request(activityPath + '/signup', admin.cookie, 'DELETE', {})).status, 200)
        }
        publishedIds.push(result.data.id)
      }
    }
    const guest = await member()
    const pet = await request('/pets',guest.cookie,'POST',{name:'小团',species:'cat'})
    assert.equal(pet.status,201)
    const show = await request('/h5/activities',owner.cookie,'POST',{...meeting,qualificationId:agency,performanceType:'runway'})
    assert.equal(show.status,201)
    publishedIds.push(show.data.id)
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
      assert.ok(channel.data.listings.some((i:{id:string;qualificationId:string}) => i.id === posted.data.id && i.qualificationId === agency))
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
      const payload = {...lesson, qualificationId:id, track, stage:track === 'pet' ? 'primary' : 'novice'}
      const created = await request('/h5/education/tasks', owner.cookie, 'POST', {...payload, coverImage:photo})
      assert.equal(created.status, 201)
      publishedIds.push(created.data.id)
      const first = (await request('/h5/education/tasks?qualificationId=' + id + '&page=1')).data
      assert.deepEqual(first.tasks.map((t:{id:string}) => t.id), [created.data.id])
      assert.equal(first.hasMore, false)
      assert.deepEqual((await request('/h5/education/tasks?qualificationId=' + id + '&page=2')).data.tasks, [])
      assert.equal((await request('/h5/education/tasks', owner.cookie, 'POST', {...payload, qualificationId:retailGrant})).status, 403)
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
    assert.equal((await request(root + '/applications/' + rescue + '/withdraw',owner.cookie,'POST',{})).status,200)
    assert.equal((await request('/h5/jobs/' + rescueJob)).status, 404)
    assert.equal((await fetch(origin + '/h5/jobs/' + rescueJob + '/images/1')).status, 404)
    assert.equal((await request('/h5/jobs/employers/' + rescue, owner.cookie, 'POST', jobs)).status, 409)
  } finally {
    server.close()
    server.closeAllConnections()
    for (const id of items) {
      await db.execute('DELETE FROM h5_engagements WHERE item_id=?', [id])
      await db.execute('DELETE FROM h5_catalog_items WHERE id=?', [id])
    }
    for (const id of users) {
      await db.execute('DELETE FROM h5_institutions WHERE owner_user_id=?', [id])
      await db.execute('DELETE FROM h5_stores WHERE owner_user_id=?', [id])
      await db.execute('DELETE FROM users WHERE id=?', [id])
    }
    await db.end()
  }
})
