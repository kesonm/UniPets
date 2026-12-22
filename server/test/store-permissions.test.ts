import { approveFixture, clearReviewFixtures } from './review-fixture.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { qualificationIds } from '../../shared/institutions.mjs'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'

type Rule = { type: string; action: string; enabled: boolean; priority: number }
type Event = { action: string; operator: string; reason: string; type: string; storeNumber: string }

// This test changes global rules. Run serially against an isolated, migrated test database.
test('store permissions, concurrent policy edits, automatic grant switching and audit history', async () => {
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port + '/api'
  const policy = '/admin/store-permissions'
  const history = '/admin/qualification-history'
  const mine = '/h5/stores/mine/permissions'
  const publish = '/h5/stores/mine/publications'
  const users: string[] = []
  let storeId: string | undefined

  async function request(path: string, cookie = '', method = 'GET', body?: unknown, expected: number | number[] = 200) {
    const response = await fetch(origin + path, {
      method, body: JSON.stringify(body),
      headers: { Origin: config.origins[0], 'Content-Type': 'application/json', Cookie: cookie },
    })
    const data = await response.json()
    assert.ok([expected].flat().includes(response.status), [method, path, response.status, data.error].join(' '))
    return { data, status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0] || '' }
  }
  async function register() {
    const username = 'rule_' + randomUUID().slice(0, 8)
    const { data, cookie } = await request('/auth/register', '', 'POST', { username, password: 'permission-fixture' }, 201)
    users.push(data.user.id)
    return { cookie, id: data.user.id, name: data.user.displayName || username }
  }

  try {
    const owner = await register(), admin = await register()
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?', [admin.id])
    const permissions = async () => (await request(mine, owner.cookie)).data
    const snapshot = async () => (await request(policy, admin.cookie)).data
    const save = async (version: string, rules: Rule[], status = 200) =>
      (await request(policy, admin.cookie, 'PUT', { version, rules }, status)).data

    await request(mine, '', 'GET', undefined, 401)
    for (const path of [policy, history]) {
      await request(path, '', 'GET', undefined, 401)
      await request(path, owner.cookie, 'GET', undefined, 403)
    }
    await request(policy, '', 'PUT', {}, 401)
    await request(policy, owner.cookie, 'PUT', {}, 403)
    const empty = await permissions()
    assert.equal(empty.storeId, null)
    assert.deepEqual(empty.permissions, [])

    const store = { name: '授权测试' + randomUUID().slice(0, 6), phone: '0791-23456789', cityCode: '360100',
      address: '红谷滩区测试路一号', location: { latitude: 28.68, longitude: 115.85 } }
    storeId = (await request('/h5/catalog/stores/mine', owner.cookie, 'POST', store, 201)).data.id
    const basic = await permissions()
    assert.equal(basic.storeId, storeId)
    assert.equal(basic.storeName, store.name)
    assert.match(basic.storeNumber, /^MD[0-9]{8,}$/)
    assert.deepEqual(new Set(basic.permissions), new Set(['post', 'story', 'video']))
    const photo = 'data:image/png;base64,' + (await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#ebc490' },
    }).png().toBuffer()).toString('base64')
    async function approve(type: string) {
      const form = { ...store, type, storeId, reference: '审核材料', proofs: [photo] }
      const { data } = await request('/h5/catalog/institutions/applications', owner.cookie, 'POST', form, 201)
      await request('/admin/stores/institutions/' + data.id, admin.cookie, 'PATCH', { status: 'approved' })
      return data.id as string
    }
    const hospital = await approve('petHospital'), clinic = await approve('petClinic')
    const initial = await snapshot()
    assert.match(initial.version, /^[a-f0-9]{64}$/)
    assert.deepEqual(initial.types.map((type: { id: string }) => type.id), qualificationIds)
    const routeGrants = initial.rules.filter((rule: Rule) => rule.action === 'place' && rule.enabled)
    assert.deepEqual(routeGrants.map((rule: Rule) => rule.type), ['petLogistics'])
    const action = 'ambassador'
    const original = initial.rules.filter((r: Rule) =>
      r.action === action && ['petHospital', 'petClinic'].includes(r.type)) as Rule[]
    assert.equal(original.length, 2)
    assert.ok(original.every(rule => !rule.enabled))
    const preferred = { type: 'petHospital', action, priority: 98, enabled: true }
    const backup = { type: 'petClinic', action, priority: 99, enabled: true }
    const draft = { storeId, type: action, requestKey: randomUUID(), title: '公益达人',
      description: '公益活动记录', venue: '社区活动广场', images: [photo] }
    assert.ok(!(await permissions()).permissions.includes(action))
    await request(publish, owner.cookie, 'POST', draft, 403)

    try {
      // An invalid second rule must roll back the first change and its audit event.
      await save(initial.version, [preferred, { ...backup, type: 'rescue', action: 'clinic' }], 400)
      await save(initial.version, [preferred, preferred], 400)
      await save(initial.version, [{ ...preferred, priority: 0 }], 400)
      assert.equal((await snapshot()).version, initial.version)
      const active = await save(initial.version, [backup, preferred])
      assert.notEqual(active.version, initial.version)
      const allowed = (await permissions()).permissions as string[]
      assert.equal(allowed.filter(key => key === action).length, 1)
      const itemId = (await request(publish, owner.cookie, 'POST', draft, 201)).data.id
      const detail = '/h5/catalog/' + itemId
      const image = origin + '/h5/catalog/institutions/items/' + itemId + '/images/1'
      const storefront = '/h5/catalog/storefront/' + storeId + '?section=charity'
      const visible = async () => (await request(storefront)).data.items.some((item: {id:string}) => item.id === itemId)
      await request(detail, '', 'GET', undefined, 404)
      assert.equal(await visible(), false)
      await approveFixture(origin, admin, 'catalog', itemId)
      assert.equal((await request(detail)).data.listing.qualificationId, hospital)
      assert.ok(await visible())

      const edit = { version: active.version, rules: [{ ...preferred, enabled: false }] }
      const writes = await Promise.all([1, 2].map(() => request(policy, admin.cookie, 'PUT', edit, [200, 409])))
      assert.deepEqual(writes.map(write => write.status).sort(), [200, 409])
      const switched = writes.find(write => write.status === 200)!.data
      await save(active.version, [preferred], 409)
      assert.equal((await snapshot()).version, switched.version)
      assert.ok((await permissions()).permissions.includes(action))
      assert.equal((await request(detail)).data.listing.qualificationId, clinic)
      const second = await request(publish, owner.cookie, 'POST', { ...draft, requestKey: randomUUID() }, 201)
      await approveFixture(origin, admin, 'catalog', second.data.id)
      assert.equal((await request('/h5/catalog/' + second.data.id)).data.listing.qualificationId, clinic)

      const blocked = await save(switched.version, [{ ...backup, enabled: false }])
      const disabled = (await permissions()).permissions as string[]
      assert.ok(!disabled.includes(action) && disabled.includes('clinic'))
      await request(publish, owner.cookie, 'POST', { ...draft, requestKey: randomUUID() }, 403)
      assert.equal((await request(publish, owner.cookie, 'POST', draft, 201)).data.id, itemId)
      await request(detail, '', 'GET', undefined, 404)
      assert.equal((await fetch(image, { method: 'HEAD' })).status, 404)
      assert.ok(!await visible())
      const [hidden] = await rows('SELECT published,original_qualification_id,institution_application_id FROM h5_catalog_items WHERE id=?', [itemId])
      assert.deepEqual([hidden.published, hidden.original_qualification_id, hidden.institution_application_id], [1, hospital, clinic])

      const recovered = await save(blocked.version, [preferred, backup])
      assert.equal(recovered.version, active.version)
      assert.ok((await permissions()).permissions.includes(action))
      assert.equal((await request(detail)).data.listing.qualificationId, hospital)
      assert.equal((await fetch(image, { method: 'HEAD' })).status, 200)
      assert.ok(await visible())
      const [rebound] = await rows('SELECT original_qualification_id,institution_application_id FROM h5_catalog_items WHERE id=?', [second.data.id])
      assert.deepEqual([rebound.original_qualification_id, rebound.institution_application_id], [clinic, hospital])

      const log = (await request(history + '?pageSize=100', admin.cookie)).data
      const changes = log.items.filter((event: Event) => event.action === '调整发布权限' && event.operator === admin.name)
      assert.equal(changes.length, 6)
      assert.ok(changes.some((event: Event) => event.type === '宠物医院' && event.reason.includes('关闭')))
      const updates = log.items.filter((event: Event) =>
        event.storeNumber === basic.storeNumber && event.action === '自动匹配资质')
      assert.equal(updates.length, 2)
      assert.ok(updates.every((event: Event) => event.operator === '系统'))
    } finally {
      const current = await snapshot()
      const restored = await save(current.version, original)
      assert.equal(restored.version, initial.version)
    }
  } finally {
    await clearReviewFixtures(users)
    server.close()
    server.closeAllConnections()
    if (storeId) {
      await db.execute('DELETE FROM h5_catalog_items WHERE store_id=?', [storeId])
      await db.execute('DELETE FROM h5_store_permission_history WHERE store_id=?', [storeId])
      await db.execute('DELETE FROM h5_store_subject_links WHERE site_key=?', [storeId])
      await db.execute('DELETE FROM h5_stores WHERE id=?', [storeId])
    }
    for (const id of users) {
      await db.execute('DELETE FROM h5_store_permission_history WHERE operator_id=?', [id])
      await db.execute('DELETE FROM users WHERE id=?', [id])
    }
    await db.end()
  }
})
