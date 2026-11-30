import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'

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
      const decisions = await Promise.all(
        [1, 2].map(() => request(review + '/' + id, admin.cookie, { status: 'approved' }, 'PATCH'))
      )
      assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409])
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
      listings.push(itemId)
      assert.equal((await request(publish, owner.cookie, draft)).data.id, itemId)
      const directory = '/h5/catalog?module=education&category=online&q=' + prefix,
        detail = '/h5/catalog/' + itemId
      const image = root + '/items/' + itemId + '/images/1'
      assert.equal((await request(orgListings)).data.listings[0].id, itemId)
      assert.equal((await request(directory)).data.listings[0].id, itemId)
      assert.equal((await request(detail)).data.listing.institutionId, org)
      assert.equal((await request(image)).status, 200)
      assert.equal((await request(detail + '/participation', other.cookie, {})).status, 200)
      assert.equal((await request(publish, owner.cookie, { ...draft, type: 'petClass' })).status, 403)
      const school = await request(root + '/applications', owner.cookie, { ...form, type: 'petSchool' })
      assert.equal(school.status, 201)
      assert.equal(
        (await request(review + '/' + school.data.id, admin.cookie, { status: 'approved' }, 'PATCH')).status,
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
      listings.push(petClass.data.id)
      assert.equal(
        (await request('/h5/catalog/' + petClass.data.id + '/participation', other.cookie, {})).status,
        400
      )
      const standalone = await request(root + '/applications', owner.cookie, {
        ...form,
        type: 'rescue',
        storeId: null,
      })
      assert.equal(standalone.status, 201)
      assert.equal(
        (
          await request(
            review + '/' + standalone.data.id,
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
        storeId: null,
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
      listings.push(social.data.id)
      assert.ok(
        (await request('/h5/catalog?module=charity&q=' + prefix)).data.listings.some(
          (i: any) => i.id === social.data.id
        )
      )
      const legacyId = randomUUID()
      await db.execute(
        `INSERT INTO h5_institution_applications
        (id,institution_id,type,store_id,phone,reference_no,notes)
        VALUES (?,?,'merchant',?,'0791-00000000','','')`,
        [legacyId, org, site]
      )
      await db.execute(
        'INSERT INTO h5_institution_proofs(application_id,position,image) SELECT ?,position,image FROM h5_institution_proofs WHERE application_id=?',
        [legacyId, id]
      )
      const splitPath = root + '/applications/' + legacyId + '/split'
      assert.equal((await request(splitPath, other.cookie, { types: ['petStore'] })).status, 404)
      assert.equal((await request(splitPath, owner.cookie, { types: ['petHospital'] })).status, 400)
      assert.equal(
        (await request(review + '/' + legacyId, admin.cookie, { status: 'approved' }, 'PATCH')).status,
        409
      )
      const split = await request(splitPath, owner.cookie, { types: ['petStore', 'serviceAgency'] })
      assert.equal(split.status, 200, JSON.stringify(split.data))
      assert.deepEqual(
        (await request(splitPath, owner.cookie, { types: ['petStore', 'serviceAgency'] })).data.ids,
        split.data.ids
      )
      const splitRows = (await request(root + '/workspace', owner.cookie)).data.items.filter(
        (a: any) => a.sourceId === legacyId
      )
      assert.equal(splitRows.length, 2)
      assert.ok(splitRows.every((a: any) => Number(a.proofCount) === 1 && a.status === 'pending'))
      const merchant = { status: 201, data: { id: split.data.ids[0] } }
      const serviceId = split.data.ids[1]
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
      const service = await request('/h5/catalog/service-posts', owner.cookie, servicePayload)
      assert.equal(service.status, 201, JSON.stringify(service.data))
      listings.push(service.data.id)
      assert.equal(
        (
          await request(root + '/applications/' + serviceId + '/publications', owner.cookie, {
            ...draft,
            type: 'ownerClass',
          })
        ).status,
        403
      )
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
      const otherSite = await makeStore(owner.id)
      await db.execute(
        'UPDATE h5_stores SET name=(SELECT t.name FROM (SELECT name FROM h5_stores WHERE id=?) t) WHERE id=?',
        [site, otherSite]
      )
      const another = await request(root + '/applications', owner.cookie, {
        ...form,
        storeId: otherSite,
        type: 'petStore',
      })
      assert.equal(another.status, 201)
      const anotherOrg = (await request(root + '/workspace', owner.cookie)).data.items.find(
        (a: any) => a.id === another.data.id
      ).institutionId
      assert.notEqual(anotherOrg, org)
      assert.equal(
        (
          await request(
            profilePath,
            owner.cookie,
            { bio: '跨主体', sections: [{ id: another.data.id, text: '不能修改' }] },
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
      listings.push(goods.data.id)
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
      const care = await request(clinicPublish, owner.cookie, clinical)
      assert.equal(care.status, 201)
      listings.push(care.data.id)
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
        const wrong = await request(
          root + '/applications/' + branch.data.id + '/publications',
          owner.cookie,
          { ...clinical, type: t === 'petClinic' ? 'specialty' : 'adoption' }
        )
        assert.equal(wrong.status, 403)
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
      assert.equal((await request(publish, owner.cookie, draft)).status, 403)
      assert.equal((await request(detail)).status, 404)
      assert.deepEqual(await businessListings(id), [])
      assert.equal((await request(image)).status, 404)
      assert.ok(!(await request(orgListings)).data.listings.some((i: any) => i.id === itemId))
      assert.ok(!(await request(directory)).data.listings.some((i: any) => i.id === itemId))
      assert.ok(!(await request(orgListings)).data.listings.some((i: any) => i.id === social.data.id))
      assert.equal(
        (await request(root + '/applications/' + merchant.data.id + '/withdraw', owner.cookie, {})).status,
        200
      )
      assert.ok(!(await request(orgListings)).data.listings.some((i: any) => i.id === product))
      assert.equal((await request('/h5/catalog/' + product)).status, 200)
    } finally {
      server.close()
      server.closeAllConnections()
      for (const id of listings) {
        await db.execute('DELETE FROM h5_engagements WHERE item_id=?', [id])
        await db.execute('DELETE FROM h5_catalog_items WHERE id=?', [id])
      }
      for (const user of users) await db.execute('DELETE FROM h5_institutions WHERE owner_user_id=?', [user])
      for (const id of stores) await db.execute('DELETE FROM h5_stores WHERE id=?', [id])
      for (const id of users) await db.execute('DELETE FROM users WHERE id=?', [id])
      await db.end()
    }
  }
)
