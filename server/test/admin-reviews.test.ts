import assert from 'node:assert/strict'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { institutionContent, qualificationIds } from '../../shared/institutions.mjs'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'
import type { ReviewRow } from '../src/review-core.js'
import { approveStoreFixture, clearStoreFixtureQualifications } from './store-qualification.js'

async function user(id: string, admin = false) {
  const token = randomBytes(32).toString('hex')
  await db.execute("INSERT INTO users(id,username,display_name,password_hash,is_admin) VALUES(?,?,?,'',?)", [
    id,
    id.slice(0, 16),
    '审核用户',
    admin,
  ])
  await db.execute('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,UTC_TIMESTAMP()+INTERVAL 1 HOUR)', [
    createHash('sha256').update(token).digest('hex'),
    id,
  ])
  return token
}

async function review(kind: string, id: string) {
  const [row] = await rows<ReviewRow>('SELECT * FROM publication_reviews WHERE kind=? AND source_id=?', [kind, id])
  assert.ok(row, '未生成审核记录 ' + kind + ' ' + id)
  return row
}

// Requires an isolated, migrated test database with the default review rules.
test(
  'publication review • roles, public visibility, decisions, appeals and legacy controls',
  { timeout: 60000 },
  async () => {
    const ownerId = randomUUID(),
      adminId = randomUUID(),
      otherId = randomUUID(),
      reviewerId = randomUUID(),
      storeId = randomUUID()
    const server = createApp().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert.ok(addr && typeof addr === 'object')
    const base = 'http://127.0.0.1:' + addr.port + '/api'
    async function call(
      token: string,
      path: string,
      method = 'GET',
      body?: unknown,
      expected: number | number[] = 200,
    ) {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          Origin: config.origins[0],
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
      const data = response.headers.get('content-type')?.includes('json')
        ? await response.json()
        : await response.arrayBuffer()
      assert.ok(
        [expected].flat().includes(response.status),
        [method, path, response.status, JSON.stringify(data).slice(0, 350)].join(' '),
      )
      return Array.isArray(expected) ? response.status : data
    }
    const view = (path: string, status = 200) => call('', path, 'GET', undefined, status)
    const submit = (token: string, path: string, body: unknown) => call(token, path, 'POST', body, 201)
    const queue = '/admin/reviews'
    config.h5OperatorIds.push(adminId)
    try {
      const owner = await user(ownerId),
        other = await user(otherId),
        admin = await user(adminId, true),
        reviewer = await user(reviewerId)
      await db.execute("INSERT INTO admin_access(user_id,role) VALUES(?,'reviewer')", [reviewerId])
      await db.execute(
        "INSERT INTO h5_stores (id,name,city_code,address,phone,owner_user_id) VALUES (?,?,'360100','测试门店地址','0791-00000000',?)",
        [storeId, '审核测试门店', ownerId],
      )
      await approveStoreFixture(storeId, 'petStore')
      for (const type of qualificationIds.filter((t) => t !== 'petStore')) {
        await db.execute(
          "INSERT INTO h5_institution_applications(id,institution_id,type,store_id,site_address,phone,reference_no,notes,status) SELECT ?,institution_id,?,store_id,'测试门店地址',phone,'test','','approved' FROM h5_institution_applications WHERE store_id=? AND type='petStore'",
          [randomUUID(), type, storeId],
        )
      }
      await view(queue, 401)
      await call(owner, queue, 'GET', undefined, 403)
      await call(reviewer, '/admin/users', 'GET', undefined, 403)
      await call(reviewer, '/admin/staff', 'GET', undefined, 403)
      await call(reviewer, '/admin/commerce/payments', 'GET', undefined, 403)
      await call(reviewer, queue + '/rules', 'GET', undefined, 403)
      assert.ok((await call(admin, queue + '/rules')).items.length > 10)
      assert.equal((await call(reviewer, '/admin/me')).role, 'reviewer')
      const photo =
        'data:image/png;base64,' +
        (
          await sharp({ create: { width: 16, height: 16, channels: 3, background: '#888888' } })
            .png()
            .toBuffer()
        ).toString('base64')
      const decision = (r: ReviewRow, state: string, reason = '', status: number | number[] = 200) =>
        call(reviewer, queue + '/' + r.id, 'POST', { revision: r.revision, state, reason }, status)
      const productPath = '/h5/catalog/store-products'
      const product = {
        storeId,
        title: '测试商品',
        description: '审核商品详情',
        priceCents: 999,
        stock: 5,
        mainImages: [photo],
        detailImages: [photo],
        requestKey: randomUUID(),
      }
      const created = await submit(owner, productPath, product)
      assert.equal(created.reviewStatus, 'pending')
      const id = created.id
      assert.equal((await submit(owner, productPath, product)).id, id)
      const record = () => review('catalog', id)
      const first = await record()
      const publicPath = '/h5/catalog/' + id
      const publicImage = publicPath + '/images/main/1'
      const adminPath = queue + '/' + first.id
      assert.equal(first.revision, 1)
      assert.equal(first.action, 'goods')
      await view(publicPath, 404)
      await view(publicImage, 404)
      const list = await call(reviewer, queue + '?channel=products&state=pending&q=' + id)
      assert.equal(list.totals.pending, 1)
      assert.equal(list.items[0].sourceId, id)
      const detail = await call(reviewer, adminPath)
      assert.match(detail.body, /审核商品详情/)
      assert.deepEqual(detail.images, ['main-1', 'detail-1'])
      assert.equal(detail.skus[0].stock, 5)
      assert.equal(detail.grant.status, 'approved')
      await call(other, adminPath + '/media/main-1', 'GET', undefined, 403)
      assert.ok((await call(reviewer, adminPath + '/media/main-1')).byteLength > 0)
      await call(owner, productPath + '/' + id + '/images/main/1', 'PUT', { image: photo }, 409)
      await call(owner, adminPath, 'POST', { state: 'approved', revision: 1 }, 403)
      await decision(first, 'rejected', '', 400)
      await decision(first, 'rejected', '请补充详情')
      await decision(first, 'approved', '', 409)
      assert.equal((await call(owner, '/h5/moderation')).items[0].reason, '请补充详情')
      const appeal = '/h5/moderation/' + first.id + '/resubmit'
      const note = { revision: 2, note: '申请复核' }
      await call(other, appeal, 'POST', note, 409)
      const corrected = { title: '已修改的商品标题', text: '补充商品详情和使用方法' }
      assert.ok((await call(owner, '/h5/moderation')).items[0].editableText)
      await call(owner, appeal, 'POST', { ...note, edit: { ...corrected, text: '' } }, 400)
      await call(owner, appeal, 'POST', { ...note, edit: corrected })
      assert.ok((await call(reviewer, adminPath)).body.includes(corrected.text))
      assert.equal((await call(owner, '/h5/moderation')).items[0].title, corrected.title)
      await call(owner, appeal, 'POST', note, 409)
      const pending = await record()
      assert.equal(pending.revision, 3)
      assert.equal(pending.state, 'pending')
      await db.execute('UPDATE h5_stores SET enabled=FALSE WHERE id=?', [storeId])
      await decision(pending, 'approved', '', 403)
      await db.execute('UPDATE h5_stores SET enabled=TRUE WHERE id=?', [storeId])
      await db.execute('UPDATE users SET disabled_at=UTC_TIMESTAMP(3) WHERE id=?', [ownerId])
      await decision(pending, 'approved', '', 409)
      await db.execute('UPDATE users SET disabled_at=NULL WHERE id=?', [ownerId])
      const decisions = await Promise.all([
        decision(pending, 'approved', '', [200, 409]),
        decision(pending, 'approved', '', [200, 409]),
      ])
      assert.deepEqual(decisions.sort(), [200, 409])
      assert.equal((await call(reviewer, adminPath)).history.length, 4)
      await view(publicPath)
      await view(publicImage)
      const report = { kind: 'catalog', sourceId: id, reason: '说明有误' }
      await submit(other, '/h5/moderation/report', report)
      await call(other, '/h5/moderation/report', 'POST', report, 409)
      const reportId = (await call(reviewer, queue + '/reports')).items.find(
        (item: { sourceId: string }) => item.sourceId === id,
      ).reportId
      await decision(await record(), 'blocked', '内容不符')
      await view(publicPath, 404)
      await view(publicImage, 404)
      await call(reviewer, queue + '/reports/' + reportId, 'POST', { result: '已下架' })
      await call(reviewer, queue + '/reports/' + reportId, 'POST', { result: '已下架' }, 409)
      await call(owner, productPath + '/' + id + '/publish', 'POST', {}, 409)
      await call(admin, '/h5/operations/catalog/' + id, 'PATCH', { published: true }, 404)
      await call(admin, '/admin/products/' + id, 'PATCH', { published: true }, 400)
      assert.equal((await record()).state, 'blocked')
      await call(admin, '/admin/products/' + id, 'PATCH', { published: true, reason: '申请复核' })
      assert.equal((await record()).state, 'pending')
      await view(publicPath, 404)
      assert.ok(
        (await call(reviewer, queue + '/history')).items.some(
          (e: { reason: string; state: string }) => e.state === 'pending' && e.reason === '申请复核',
        ),
      )

      // The mini program uploads product images after creating a private draft.
      const draft = await submit(owner, productPath, {
        ...product,
        pendingMedia: true,
        mainImages: undefined,
        detailImages: undefined,
        requestKey: randomUUID(),
      })
      const draftPath = productPath + '/' + draft.id
      await call(admin, '/admin/products/' + draft.id, 'PATCH', { published: true, reason: '尝试上架草稿' }, 409)
      await call(owner, draftPath + '/publish', 'POST', {}, 400)
      for (const slot of ['main', 'detail'])
        await call(owner, draftPath + '/images/' + slot + '/1', 'PUT', { image: photo })
      for (let n = 0; n < 2; n++) {
        const result = await call(owner, draftPath + '/publish', 'POST', {})
        assert.equal(result.published, false)
        assert.equal(result.reviewStatus, 'pending')
      }
      const draftReview = await review('catalog', draft.id)
      assert.equal(draftReview.revision, 1)
      await decision(draftReview, 'rejected', '请更换主图')
      await call(owner, draftPath + '/images/main/1', 'PUT', { image: photo })
      await call(owner, draftPath + '/publish', 'POST', {})
      await decision(draftReview, 'approved', '', 409)
      assert.equal((await review('catalog', draft.id)).revision, 3)

      const future = new Date(Date.now() + 7 * 86400000).toISOString()
      async function check(
        kind: string,
        action: string,
        sourceId: string,
        url?: string,
        image?: string,
        publicBefore = true,
      ) {
        const row = await review(kind, sourceId)
        assert.equal(row.action, action)
        assert.equal(row.state, 'pending', action)
        if (kind === 'catalog')
          assert.equal((await rows('SELECT published FROM h5_catalog_items WHERE id=?', [sourceId]))[0].published, 0)
        if (url && publicBefore) await view(url, 404)
        const item = await call(reviewer, queue + '/' + row.id)
        assert.ok(item.body, action)
        if (image) assert.ok(item.images.includes(image), action)
        await decision(row, 'approved')
        assert.equal((await review(kind, sourceId)).state, 'approved')
        if (url) await view(url)
      }

      const checkedModules = new Set<string>()
      for (const [type, template] of Object.entries(institutionContent)) {
        if (type === 'goods') continue
        const item = await submit(owner, '/h5/stores/mine/publications', {
          storeId,
          type,
          title: '测试' + type,
          description: '项目内容',
          requestKey: randomUUID(),
          images: [photo],
          ...(template.kind === 'enrollment' ? { startsAt: future, stock: 3 } : {}),
        })
        assert.equal(item.reviewStatus, 'pending', type)
        await check(
          'catalog',
          type,
          item.id,
          '/h5/catalog/' + item.id,
          'project-1',
          !checkedModules.has(template.module),
        )
        checkedModules.add(template.module)
      }
      const service = await submit(owner, '/h5/catalog/service-posts', {
        storeId,
        category: 'other',
        title: '服务测试',
        description: '详细介绍',
        images: [photo],
      })
      await check('catalog', 'nearby', service.id, '/h5/catalog/service-posts/' + service.id, 'service-1')
      const jobPayload = {
        title: '兼职',
        category: 'other',
        employmentType: 'part-time',
        salary: '面议',
        description: '详细介绍',
        images: [photo],
      }
      const job = await submit(owner, '/h5/jobs/mine/' + storeId, jobPayload)
      await check('job', 'job', job.id, '/h5/jobs/' + job.id, 'job-1')
      await call(owner, '/h5/jobs/mine/' + storeId + '/' + job.id + '/close', 'PUT', {})
      assert.equal((await review('job', job.id)).state, 'withdrawn')
      await call(admin, '/admin/stores/jobs/' + job.id, 'PATCH', { status: 'published' }, 409)
      const demo = await submit(owner, '/h5/jobs/mine/' + storeId, { ...jobPayload, internalDemo: true })
      await decision(await review('job', demo.id), 'approved', '', 409)
      await call(admin, '/admin/stores/jobs/' + demo.id, 'PATCH', { status: 'published' }, 409)
      await view('/h5/jobs/' + demo.id, 404)
      for (const performanceType of [undefined, 'contest', 'runway', 'show', 'exhibition']) {
        const event = await submit(owner, '/h5/activities', {
          storeId,
          title: '宠物活动',
          description: '至少十个字符的活动介绍及流程',
          startsAt: future,
          endsAt: new Date(Date.parse(future) + 7200000).toISOString(),
          venue: '活动地点',
          capacity: 5,
          images: [photo],
          performanceType,
        })
        await check(
          'activity',
          performanceType ?? 'offlineActivity',
          event.id,
          '/h5/activities/' + event.id,
          'activity-1',
        )
      }
      for (const track of ['owner', 'pet']) {
        const task = await submit(owner, '/h5/education/tasks', {
          storeId,
          track,
          stage: track === 'pet' ? 'primary' : 'novice',
          title: '测试课程',
          badgeName: '测试奖励',
          steps: [{ title: '步骤一' }, { title: '步骤二' }],
          coverImage: photo,
        })
        await check('task', track + 'Task', task.id, '/h5/education/tasks/' + task.id, 'cover')
      }
    } finally {
      server.close()
      config.h5OperatorIds.splice(config.h5OperatorIds.indexOf(adminId), 1)
      try {
        for (const table of ['publication_reports', 'publication_review_events']) {
          await db.execute(
            'DELETE p FROM ' + table + ' p JOIN publication_reviews r ON r.id=p.review_id WHERE r.user_id IN (?,?)',
            [ownerId, otherId],
          )
        }
        await db.execute('DELETE FROM publication_reviews WHERE user_id IN (?,?)', [ownerId, otherId])
        await db.execute('DELETE FROM admin_audit WHERE user_id IN (?,?)', [adminId, reviewerId])
        await db.execute('DELETE FROM h5_catalog_items WHERE store_id=?', [storeId])
        await clearStoreFixtureQualifications([storeId])
        await db.execute('DELETE FROM h5_stores WHERE id=?', [storeId])
        await db.execute('DELETE FROM users WHERE id IN (?,?,?,?)', [adminId, reviewerId, ownerId, otherId])
      } finally {
        await db.end()
      }
    }
  },
)
