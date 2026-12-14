import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'

test('city posts, follows, published attachments, store scores and limited meetup places', async () => {
  const app = createApp().listen(0, '127.0.0.1')
  await once(app, 'listening')
  const address = app.address()
  assert.ok(address && typeof address === 'object')
  const base = 'http://127.0.0.1:' + address.port + '/api'
  const store = randomUUID(),
    item = randomUUID(),
    accounts: string[] = []
  async function call(path: string, method = 'GET', cookie = '', body?: object, expected = 200) {
    const res = await fetch(base + path, {
      method,
      headers: { Cookie: cookie, Origin: config.origins[0], 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    })
    const result = await res.json()
    assert.equal(res.status, expected, method + ' ' + path + ' ' + JSON.stringify(result))
    return { result, cookie: res.headers.get('set-cookie')?.split(';')[0] || '' }
  }
  async function register() {
    const r = await call(
      '/auth/register',
      'POST',
      '',
      { username: 'layout_' + randomUUID().slice(0, 8), password: 'layout-test-password' },
      201,
    )
    accounts.push(r.result.user.id)
    return r.cookie
  }
  try {
    const host = await register(),
      visitor = await register(),
      guest = await register()
    await db.execute("INSERT INTO h5_stores (id,name,owner_user_id) VALUES (?,'测试店',?)", [store, accounts[0]])
    await db.execute(
      "INSERT INTO h5_catalog_items (id,module,category,kind,title,description,stock,price_cents,published,store_id) VALUES (?,'shop','supplies','product','测试商品','测试',3,200,1,?)",
      [item, store],
    )
    const post = (
      await call('/h5/posts', 'POST', host, { title: '新建区推荐', area: '1788795', itemId: item }, 201)
    ).result.post
    const path = '/h5/posts/' + post.id
    assert.equal((await call(path)).result.post.attachment.id, item)
    await call(path + '/follow', 'PUT', visitor, { active: true })
    assert.equal((await call(path, 'GET', visitor)).result.post.following, true)
    assert.ok(
      (await call('/h5/posts?sort=following', 'GET', visitor)).result.posts.some(
        (p: { id: string }) => p.id === post.id,
      ),
    )
    assert.ok(
      (await call('/h5/posts?sort=city&district=cn-360113')).result.posts.some(
        (p: { id: string }) => p.id === post.id,
      ),
    )
    assert.equal(
      (await call('/h5/posts?sort=city&district=1815402')).result.posts.some(
        (p: { id: string }) => p.id === post.id,
      ),
      false,
    )
    await db.execute('UPDATE h5_catalog_items SET published=0 WHERE id=?', [item])
    assert.equal((await call(path)).result.post.attachment, null)
    await call('/h5/posts', 'POST', host, { title: '下架校验', itemId: item }, 400)
    const reviews = '/h5/catalog/stores/' + store + '/reviews'
    const scores = { quality: 5, attitude: 5, hygiene: 4, value: 4, accuracy: 5 }
    await call(reviews + '/mine', 'PUT', host, scores, 403)
    await call(reviews + '/mine', 'PUT', visitor, scores)
    await call(reviews + '/mine', 'PUT', visitor, { ...scores, value: 3 })
    const summary = (await call(reviews)).result.summary
    assert.equal(Number(summary.total), 1)
    assert.equal(Number(summary.value), 3)
    const meetups = '/h5/activities/meetups'
    const meetupBody = {
      requestId: randomUUID(),
      title: '周末拼玩',
      venue: '公园南门',
      startsAt: new Date(Date.now() + 86400000).toISOString(),
      capacity: 2,
      coordinates: { latitude: 28.695736, longitude: 115.81027 },
    }
    const meetup = (await call(meetups, 'POST', host, meetupBody, 201)).result.id
    assert.equal((await call(meetups, 'POST', host, meetupBody)).result.id, meetup)
    const byCity = (await call(meetups + '?district=cn-360113&lng=115.810&lat=28.696')).result.items
    assert.ok(byCity.some((m: { id: string; meters: number }) => m.id === meetup && m.meters < 100))
    const join = meetups + '/' + meetup + '/attendance'
    await Promise.all([call(join, 'PUT', visitor, { active: true }), call(join, 'PUT', visitor, { active: true })])
    assert.ok(
      (await call(meetups + '?mine=1', 'GET', visitor)).result.items.some((i: { id: string }) => i.id === meetup),
    )
    assert.equal((await call(meetups + '?id=' + meetup, 'GET', host)).result.participants.length, 1)
    assert.equal((await call(meetups + '?id=' + meetup)).result.participants.length, 0)
    await call(join, 'PUT', guest, { active: true }, 409)
    await call(join, 'PUT', visitor, { active: false })
    await call(join, 'PUT', guest, { active: true })
    await call(meetups + '/' + meetup, 'DELETE', guest, undefined, 404)
    await call(meetups + '/' + meetup, 'DELETE', host)
    assert.equal((await call(meetups + '?id=' + meetup)).result.items.length, 0)
    await call('/h5/activities?district=1788795&originLat=28.696&originLng=115.81')
  } finally {
    await db.execute('DELETE FROM h5_catalog_items WHERE id=?', [item])
    await db.execute('DELETE FROM h5_stores WHERE id=?', [store])
    for (const id of accounts) await db.execute('DELETE FROM users WHERE id=?', [id])
    await new Promise<void>((resolve) => app.close(() => resolve()))
    await db.end()
  }
})
