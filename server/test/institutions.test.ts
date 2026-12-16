import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { qualificationIds } from '../../shared/institutions.mjs'
import { createApp } from '../src/app.js'
import { additionalRecommendationPosts } from '../src/h5-recommendations.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import { approveFixture, clearReviewFixtures } from './review-fixture.js'

// Exercises real HTTP handlers and MySQL, including competing review decisions and both public entry points.
test(
  'institution verification, scoped publishing, shared catalogue and private evidence',
  { timeout: 60000 },
  async () => {
    const server = createApp().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const origin = 'http://127.0.0.1:' + address.port + '/api',
      prefix = randomUUID().slice(0, 8)
    const root = '/h5/catalog/institutions',
      review = '/admin/stores/institutions'
    const users: string[] = [],
      stores: string[] = [],
      listings: string[] = []
    const photo =
      'data:image/png;base64,' +
      (
        await sharp({ create: { width: 6, height: 6, channels: 3, background: '#ffff00' } })
          .png()
          .toBuffer()
      ).toString('base64')
    async function request(path: string, cookie?: string, body?: unknown, method = body ? 'POST' : 'GET') {
      const res = await fetch(origin + path, {
        method,
        body: JSON.stringify(body),
        headers: {
          Origin: config.origins[0],
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
        },
      })
      return {
        status: res.status,
        data: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.arrayBuffer(),
        cookie: res.headers.get('set-cookie')?.split(';')[0],
      }
    }
    async function member(role: string) {
      const res = await request('/auth/register', undefined, {
        username: 'org_' + role + prefix,
        password: 'institution-test-fixture',
      })
      assert.equal(res.status, 201)
      users.push(res.data.user.id)
      assert.ok(res.cookie)
      return { id: res.data.user.id as string, cookie: res.cookie }
    }
    try {
      const owner = await member('owner'),
        other = await member('other'),
        admin = await member('admin')
      await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?', [admin.id])
      async function approveListing(data: { id: string; reviewStatus: string }) {
        listings.push(data.id)
        assert.equal(data.reviewStatus, 'pending')
        assert.equal((await request('/h5/catalog/' + data.id)).status, 404)
        await approveFixture(origin, admin, 'catalog', data.id)
      }
      async function makeStore(userId: string) {
        const id = randomUUID()
        stores.push(id)
        await db.execute(
          'INSERT INTO h5_stores (id,owner_user_id,name,address,phone,city_code) VALUES (?,?,?,?,?,?)',
          [id, userId, '门店' + id.slice(0, 5), '测试地址', '0791-00000000', '360100']
        )
        return id
      }
      const site = await makeStore(owner.id),
        foreign = await makeStore(other.id)
      const form = {
        name: '测试机构' + prefix,
        type: 'training',
        storeId: site,
        phone: '0791-00000000',
        reference: '登记编号',
        notes: '审核专用说明',
        proofs: [photo],
      }
      const draft = {
        requestKey: randomUUID(),
        type: 'ownerClass',
        title: '主人护理课' + prefix,
        description: '公开课程说明',
        startsAt: new Date(Date.now() + 86400000).toISOString(),
        stock: 4,
        images: [photo],
      }
      assert.equal(
        (await request(root + '/applications', owner.cookie, { ...form, storeId: foreign })).status,
        403
      )
      assert.equal((await request(root + '/applications', owner.cookie, { ...form, proofs: [] })).status, 400)
      for (const type of qualificationIds) {
        const response = await request(root + '/applications', owner.cookie, { ...form, type, storeId: null })
        assert.equal(response.status, 400, type)
      }
      assert.equal((await request(root + '/applications', admin.cookie, { ...form, storeId: undefined })).status, 403)
      assert.equal((await request(root + '/workspace', owner.cookie)).data.items.length, 0)
      const submissions = await Promise.all([
        request(root + '/applications', owner.cookie, form),
        request(root + '/applications', owner.cookie, form),
      ])
      assert.deepEqual(submissions.map((r) => r.status).sort(), [201, 409])
      const id = submissions.find((r) => r.status === 201)!.data.id
      const mine = await request(root + '/workspace', owner.cookie),
        org = mine.data.items[0].institutionId
      assert.equal(mine.data.items[0].status, 'pending')
      assert.equal((await request(root + '/workspace', other.cookie)).data.items.length, 0)
      const publish = root + '/applications/' + id + '/publications',
        orgPage = root + '/' + org,
        orgListings = '/h5/catalog?institutionId=' + org + '&page=1'
      assert.equal((await request(orgPage)).status, 404)
      assert.equal((await request(publish, owner.cookie, draft)).status, 403)
      assert.equal(
        (await request(review + '/' + id, owner.cookie, { status: 'approved' }, 'PATCH')).status,
        403
      )
      assert.equal((await request(review + '/' + id + '/proofs/1', other.cookie)).status, 403)
      assert.equal((await request(review + '/' + id + '/proofs/1', admin.cookie)).status, 200)
      assert.ok(
        (await request(review + '?status=pending', admin.cookie)).data.items.some((a: any) => a.id === id)
      )
      const approve = (expiresAt: string) => request(review + '/' + id, admin.cookie, { status: 'approved', expiresAt }, 'PATCH')
      assert.equal((await approve('2020-01-01T00:00:00Z')).status, 400)
      const expiresAt = new Date(Date.now() + 86400000).toISOString()
      const decisions = await Promise.all([approve(expiresAt), approve(expiresAt)])
      assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409])
      assert.equal((await request(root + '/workspace', owner.cookie)).data.items[0].expiresAt, expiresAt)
      assert.equal((await request(orgPage)).status, 200)
      assert.ok(!JSON.stringify((await request(orgPage)).data).includes(form.reference))
      assert.equal((await request(publish, other.cookie, draft)).status, 403)
      assert.equal(
        (await request(publish, owner.cookie, { ...draft, type: 'clinic', stock: null, startsAt: null }))
          .status,
        403
      )
      const published = await request(publish, owner.cookie, draft)
      assert.equal(published.status, 201, JSON.stringify(published.data))
      const itemId = published.data.id
      await approveListing(published.data)
      assert.equal((await request(publish, owner.cookie, draft)).data.id, itemId)
      const directory = '/h5/catalog?module=education&category=online&q=' + prefix,
        detail = '/h5/catalog/' + itemId
      const image = root + '/items/' + itemId + '/images/1'
      assert.equal((await request(orgListings)).data.listings[0].id, itemId)
      assert.equal((await request(directory)).data.listings[0].id, itemId)
      assert.equal((await request(detail)).data.listing.institutionId, org)
      assert.equal((await request(image)).status, 200)
      assert.equal((await request(detail + '/participation', other.cookie, {})).status, 200)
      assert.equal((await request(publish, owner.cookie, { ...draft, type: 'petClass' })).status, 409)
      assert.equal((await request(publish, owner.cookie, { ...draft, type: 'petClass', requestKey:randomUUID() })).status, 403)
      const school = await request(root + '/applications', owner.cookie, { ...form, type: 'petSchool' })
      assert.equal(school.status, 201)
      assert.equal(
        (await request(review + '/' + school.data.id, admin.cookie, { status: 'approved', expiresAt:null }, 'PATCH')).status,
        200
      )
      const petClass = await request(
        root + '/applications/' + school.data.id + '/publications',
        owner.cookie,
        {
          ...draft,
          type: 'petClass',
          requestKey: randomUUID(),
        }
      )
      assert.equal(petClass.status, 201)
      await approveListing(petClass.data)
      assert.equal(
        (await request('/h5/catalog/' + petClass.data.id + '/participation', other.cookie, {})).status,
        400
      )
      const rescue = await request(root + '/applications', owner.cookie, {
        ...form,
        type: 'rescue',
      })
      assert.equal(rescue.status, 201)
      // A pending application from an older client cannot be approved without a store.
      await db.execute('UPDATE h5_institution_applications SET store_id=NULL WHERE id=?', [rescue.data.id])
      assert.equal((await request(review + '/' + rescue.data.id, admin.cookie, { status: 'approved' }, 'PATCH')).status, 409)
      await db.execute('UPDATE h5_institution_applications SET store_id=? WHERE id=?', [site, rescue.data.id])
      assert.equal(
        (
          await request(
            review + '/' + rescue.data.id,
            admin.cookie,
            { status: 'rejected', reason: '请补合作证明' },
            'PATCH'
          )
        ).status,
        200
      )
      const again = await request(root + '/applications', owner.cookie, {
        ...form,
        type: 'rescue',
      })
      assert.equal(again.status, 201)
      assert.equal(
        (await request(review + '/' + again.data.id, admin.cookie, { status: 'approved' }, 'PATCH')).status,
        200
      )
      const social = await request(root + '/applications/' + again.data.id + '/publications', owner.cookie, {
        requestKey: randomUUID(),
        type: 'adoption',
        title: '同城领养' + prefix,
        description: '领养条件',
      })
      assert.equal(social.status, 201)
      await approveListing(social.data)
      assert.ok(
        (await request('/h5/catalog?module=charity&q=' + prefix)).data.listings.some(
          (i: any) => i.id === social.data.id
        )
      )
      const adoptionUrl = (item: string) => root + '/items/' + item + '/adoption'
      const legacy = adoptionUrl(social.data.id)
      assert.equal((await request(legacy)).data.status,'open')
      assert.equal((await request(legacy+'/status',owner.cookie,{status:'matching',revision:0},'PUT')).status,200)
      assert.equal((await request(legacy)).data.status,'matching')
      const adoption = await request(root+'/applications/'+again.data.id+'/publications',owner.cookie,{
        type:'adoption',requestKey:randomUUID(),title:'小橘找家'+prefix,description:'一岁橘猫',images:[photo],
        adoption:{petName:'小橘',petType:'cat',city:'南昌市',requirements:'封窗，接受回访'},
      })
      assert.equal(adoption.status,201,JSON.stringify(adoption.data))
      await approveListing(adoption.data)
      const url = adoptionUrl(adoption.data.id)
      const apply = {phone:'0791-12345678',note:'可以封窗和回访'}
      assert.equal((await request(url)).data.requirements,'封窗，接受回访')
      assert.equal((await request(url+'/apply',undefined,apply)).status,401)
      assert.equal((await request(url+'/apply',owner.cookie,apply)).status,403)
      const duplicates = await Promise.all([1,2].map(()=>request(url+'/apply',other.cookie,apply)))
      assert.deepEqual(duplicates.map(x=>x.status).sort(),[200,201])
      const inbox = (await request(url,owner.cookie)).data
      assert.equal(inbox.requests.length,1)
      assert.equal(inbox.requests[0].note,apply.note)
      assert.equal((await request(url,other.cookie)).data.applied,true)
      for (const cookie of [undefined,admin.cookie,other.cookie]) {
        const read = (await request(url,cookie)).data
        assert.equal(read.requests,undefined)
        assert(!JSON.stringify(read).includes(apply.phone))
      }
      const match = {status:'matching',revision:0,applicantId:other.id}
      assert.equal((await request(url+'/status',other.cookie,match,'PUT')).status,403)
      assert.equal((await request(url+'/status',owner.cookie,{...match,applicantId:admin.id},'PUT')).status,400)
      const competing = await Promise.all([1,2].map(()=>request(url+'/status',owner.cookie,match,'PUT')))
      assert.deepEqual(competing.map(x=>x.status).sort(),[200,409])
      assert.equal((await request(url+'/apply',admin.cookie,apply)).status,409)
      assert.equal((await request(url,other.cookie)).data.chosen,true)
      assert.equal((await request(url+'/status',owner.cookie,{status:'adopted',revision:1},'PUT')).status,200)
      assert.equal((await request('/h5/catalog/'+adoption.data.id)).data.listing.adoptionStatus,'adopted')
      const eligible = async () => (await additionalRecommendationPosts(undefined,true)).map(i=>i.post.id)
      assert(!(await eligible()).includes(adoption.data.id))
      assert.equal((await request(url+'/status',owner.cookie,{status:'open',revision:2},'PUT')).status,200)
      assert((await eligible()).includes(adoption.data.id))
      await db.execute('UPDATE h5_catalog_items SET stock=1 WHERE id=?',[itemId])
      assert(!(await eligible()).includes(itemId))
      assert.equal((await request(detail)).status,200)
      await db.execute('UPDATE h5_catalog_items SET stock=4 WHERE id=?',[itemId])
      assert((await eligible()).includes(itemId))
      const merchant = await request(root + '/applications', owner.cookie, { ...form, type: 'petStore' })
      const serviceApplication = await request(root + '/applications', owner.cookie, { ...form, type: 'serviceAgency' })
      assert.equal(merchant.status, 201)
      assert.equal(serviceApplication.status, 201)
      const serviceId = serviceApplication.data.id
      const applications = (await request(root + '/workspace', owner.cookie)).data.items
      assert.deepEqual((await request(root + '/mine', owner.cookie)).data.items, applications)
      for (const type of ['merchant', 'hospital', 'school'])
        assert.equal((await request(root + '/applications', owner.cookie, { ...form, type })).status, 400)
      const servicePayload = {
        storeId: site,
        category: 'grooming',
        title: '洗护' + prefix,
        description: '到店洗护',
        images: [],
      }
      const cats = (await request('/h5/catalog/service-categories')).data.items
      servicePayload.category = cats[0].id
      assert.equal((await request('/h5/catalog/service-posts', owner.cookie, servicePayload)).status, 403)
      assert.equal(
        (await request(review + '/' + serviceId, admin.cookie, { status: 'approved' }, 'PATCH')).status,
        200
      )
      const outing = await request(root+'/applications/'+serviceId+'/publications',owner.cookie,
        {...draft,type:'outing',title:'周末带宠出游',requestKey:randomUUID()})
      assert.equal(outing.status,201)
      await approveListing(outing.data)
      const feedPath = '/h5/posts/recommendations?scope=all'
      const newFeed = await request(feedPath+'&catalog=1&interest=course')
      assert.equal(newFeed.status,200,JSON.stringify(newFeed.data))
      for (const kind of ['adoption','course','outing']) {
        assert(newFeed.data.items.some((r:any)=>r.kind===kind),kind)
        assert(newFeed.data.labels[kind].backgroundColor)
      }
      assert(!(await request(feedPath)).data.items.some((r:any)=>['adoption','course','outing'].includes(r.kind)))
      await db.execute('UPDATE h5_catalog_items SET starts_at=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE id=?',[outing.data.id])
      assert(!(await eligible()).includes(outing.data.id))
      const service = await request('/h5/catalog/service-posts', owner.cookie, servicePayload)
      assert.equal(service.status, 201, JSON.stringify(service.data))
      await approveListing(service.data)
      const serviceRoute = root + '/applications/' + serviceId + '/publications'
      assert.equal((await request(serviceRoute, owner.cookie, draft)).data.id, itemId)
      assert.equal((await request(serviceRoute, owner.cookie, {...draft, storeId:foreign})).status, 403)
      const profilePath = root + '/subjects/store/' + site
      assert.equal(
        (
          await request(
            profilePath,
            owner.cookie,
            { bio: '欢迎携宠', sections: [{ id: serviceId, text: '洗护与上门预约' }] },
            'PUT'
          )
        ).status,
        200
      )
      assert.equal(
        (await request(profilePath, other.cookie, { bio: '改变', sections: [] }, 'PUT')).status,
        403
      )
      assert.equal(
        (await request(profilePath)).data.qualifications.find((q: any) => q.id === serviceId).publicDetails,
        '洗护与上门预约'
      )
      assert.equal((await request(orgPage)).data.institution.homeStoreId, site)
      await assert.rejects(makeStore(owner.id), {code:'ER_DUP_ENTRY'})
      const another = await request(root + '/applications', owner.cookie, {...form,storeId:foreign,type:'petStore'})
      assert.equal(another.status,403)
      const foreignApplication = await request(root + '/applications', other.cookie, {...form,storeId:foreign,type:'petStore'})
      assert.equal(foreignApplication.status,201)
      // Even a replay must verify the legacy qualification belongs to the signed-in store.
      const foreignId = foreignApplication.data.id
      const foreignLink = root + '/applications/' + foreignId + '/publications'
      assert.equal((await request(foreignLink, owner.cookie, {...draft,storeId:site})).status,403)
      assert.equal((await request('/h5/jobs/employers/' + foreignId, owner.cookie)).status,404)
      assert.equal((await request('/h5/education/tasks', owner.cookie, {
        storeId:site, qualificationId:foreignId, track:'owner', stage:'novice', title:'新手课程',
        badgeName:'新手入门', steps:[{title:'第一步'},{title:'第二步'}],
      })).status,403)
      assert.equal((await request('/h5/activities', owner.cookie, {
        storeId:site, qualificationId:foreignId, title:'同城交流', description:'同城宠友一起交流训练方法',
        startsAt:draft.startsAt, endsAt:new Date(Date.now()+90000000).toISOString(), venue:'测试活动场地',
        capacity:10, images:[photo], requestKey:randomUUID(),
      })).status,403)
      const anotherOrg = (await request(root + '/workspace', other.cookie)).data.items.find(
        (a: any) => a.id === foreignApplication.data.id
      ).institutionId
      assert.notEqual(anotherOrg, org)
      assert.equal(
        (
          await request(
            profilePath,
            owner.cookie,
            { bio: '跨主体', sections: [{ id: foreignApplication.data.id, text: '不能修改' }] },
            'PUT'
          )
        ).status,
        409
      )
      assert.equal((await request(profilePath)).data.bio, '欢迎携宠')
      const badOld = await request(root + '/applications', owner.cookie, { ...form, type: 'petStore' })
      assert.equal(badOld.status, 409)
      assert.equal(merchant.status, 201)
      assert.equal(
        (await request(review + '/' + merchant.data.id, admin.cookie, { status: 'approved' }, 'PATCH'))
          .status,
        200
      )
      const shopForm = {
        type: 'goods',
        productCategory: 'food',
        title: '门店商品' + prefix,
        description: '商品说明',
        priceCents: 2690,
        stock: 6,
        images: [photo, photo],
        requestKey: randomUUID(),
      }
      const goods = await request(
        root + '/applications/' + merchant.data.id + '/publications',
        owner.cookie,
        shopForm
      )
      assert.equal(goods.status, 201, JSON.stringify(goods.data))
      await approveListing(goods.data)
      assert.ok(
        (await request('/h5/catalog?kind=product&q=' + prefix)).data.listings.some(
          (i: any) => i.id === goods.data.id
        )
      )
      assert.ok((await request(orgListings)).data.listings.some((i: any) => i.id === goods.data.id))
      assert.equal((await request('/h5/catalog/' + goods.data.id + '/cover')).status, 200)
      const hospital = await request(root + '/applications', owner.cookie, { ...form, type: 'petHospital' })
      assert.equal(hospital.status, 201)
      assert.equal(
        (await request(review + '/' + hospital.data.id, admin.cookie, { status: 'approved' }, 'PATCH'))
          .status,
        200
      )
      const clinical = {
        type: 'hospice',
        title: '关怀服务' + prefix,
        description: '临终关怀',
        requestKey: randomUUID(),
      }
      const clinicPublish = root + '/applications/' + hospital.data.id + '/publications'
      for (const type of ['clinic','hospice']) {
        const override = await request(clinicPublish, owner.cookie, {...clinical,type,venue:'另一个地址',requestKey:randomUUID()})
        assert.equal(override.status, 400)
      }
      const care = await request(clinicPublish, owner.cookie, clinical)
      assert.equal(care.status, 201)
      await approveListing(care.data)
      assert.ok(
        (await request('/h5/catalog?module=immortality&q=' + prefix)).data.listings.some(
          (i: any) => i.id === care.data.id
        )
      )
      await db.execute('UPDATE h5_stores SET address=? WHERE id=?', ['新地点', site])
      assert.equal((await request('/h5/catalog/' + care.data.id)).status, 404)
      assert.equal(
        (await request(clinicPublish, owner.cookie, { ...clinical, requestKey: randomUUID() })).status,
        403
      )
      for (const t of ['petClinic', 'charity']) {
        const branch = await request(root + '/applications', owner.cookie, { ...form, type: t })
        assert.equal(branch.status, 201)
        assert.equal(
          (await request(review + '/' + branch.data.id, admin.cookie, { status: 'approved' }, 'PATCH'))
            .status,
          200
        )
        const routed = await request(
          root + '/applications/' + branch.data.id + '/publications',
          owner.cookie,
          { ...clinical, requestKey:randomUUID(), type: t === 'petClinic' ? 'specialty' : 'adoption' }
        )
        if (t === 'petClinic') assert.equal(routed.status, 403)
        else {
          assert.equal(routed.status, 201)
          await approveListing(routed.data)
          assert.equal((await request('/h5/catalog/' + routed.data.id)).data.listing.qualificationId, again.data.id)
        }
      }
      const product = randomUUID()
      listings.push(product)
      await db.execute(
        "INSERT INTO h5_catalog_items (id,store_id,module,kind,category,title,description,price_cents,stock,published) VALUES (?,?,'shop','product','food','测试商品','商品',2500,5,TRUE)",
        [product, site]
      )
      assert.ok((await request(orgListings)).data.listings.some((i: any) => i.id === product))
      const businessListings = async (application: string) =>
        (await request('/h5/catalog?qualificationId=' + application + '&page=1')).data.listings.map(
          (i: any) => i.id
        )
      assert.ok((await businessListings(merchant.data.id)).includes(product))
      assert.ok((await businessListings(merchant.data.id)).includes(goods.data.id))
      assert.ok(!(await businessListings(merchant.data.id)).includes(service.data.id))
      assert.ok((await businessListings(serviceId)).includes(service.data.id))
      assert.ok(!(await businessListings(serviceId)).includes(product))
      assert.equal(
        (await request(review + '/' + id, admin.cookie, { status: 'revoked', reason: '认证到期' }, 'PATCH'))
          .status,
        200
      )
      assert.equal((await request(publish, owner.cookie, draft)).data.id, itemId)
      assert.equal((await request(publish, owner.cookie, { ...draft, requestKey:randomUUID() })).status, 403)
      assert.equal((await request(detail)).status, 404)
      assert.deepEqual(await businessListings(id), [])
      assert(!(await eligible()).includes(itemId))
      assert.equal((await request(image)).status, 404)
      assert.ok(!(await request(orgListings)).data.listings.some((i: any) => i.id === itemId))
      assert.ok(!(await request(directory)).data.listings.some((i: any) => i.id === itemId))
      assert.ok((await request(orgListings)).data.listings.some((i: any) => i.id === social.data.id))
      assert.equal(
        (await request(root + '/applications/' + merchant.data.id + '/withdraw', owner.cookie, {})).status,
        200
      )
      assert.ok(!(await request(orgListings)).data.listings.some((i: any) => i.id === product))
      assert.equal((await request('/h5/catalog/' + product)).status, 200)
    } finally {
      server.close()
      server.closeAllConnections()
      await clearReviewFixtures(users)
      for (const id of listings) {
        await db.execute('DELETE FROM h5_engagements WHERE item_id=?', [id])
        await db.execute('DELETE FROM h5_catalog_items WHERE id=?', [id])
      }
      for (const user of users) await db.execute('DELETE FROM h5_institutions WHERE owner_user_id=?', [user])
      for (const id of stores) {
        await db.execute('DELETE FROM h5_store_permission_history WHERE store_id=?', [id])
        await db.execute('DELETE FROM h5_stores WHERE id=?', [id])
      }
      for (const id of users) await db.execute('DELETE FROM users WHERE id=?', [id])
      await db.end()
    }
  }
)
