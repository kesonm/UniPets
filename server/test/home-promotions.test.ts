import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'

type Recommendation = {
  id: string
  kind: 'product' | 'service'
  placement: 'deal' | 'hot' | null
  priceCents: number | null
  referenceCents: number | null
  visible?: number
}

test('administrators curate persistent product and service recommendations', async () => {
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const product = randomUUID(), service = randomUUID(), other = randomUUID(), store = randomUUID()
  const manager = 'promo_' + randomUUID().slice(0, 8)
  const admin = '/admin/home-promotions'
  const catalog = '/h5/catalog/home-promotions'
  let cookie = ''
  async function request(path: string, method = 'GET', body?: unknown) {
    return fetch('http://127.0.0.1:' + address.port + '/api' + path, {
      method, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Origin: config.origins[0], Cookie: cookie },
    })
  }
  async function items(path: string): Promise<Recommendation[]> {
    const response = await request(path)
    assert.equal(response.status, 200)
    return (await response.json()).items
  }
  const select = (itemId: string, placement: string, replaceId?: string) =>
    request(admin, 'POST', { placement, itemId, replaceId })
  const ids = (offers: Recommendation[]) => offers.map(offer => offer.id)
    .filter(id => [product, service, other].includes(id))

  try {
    const credentials = { username: manager, password: 'promotion-test-only' }
    assert.equal((await request(admin + '?placement=deal')).status, 401)
    assert.equal((await select(product, 'deal')).status, 401)
    const registered = await request('/auth/register', 'POST', credentials)
    assert.equal(registered.status, 201)
    cookie = registered.headers.get('set-cookie')!.split(';')[0]
    assert.equal((await select(product, 'deal')).status, 403)
    await db.execute('UPDATE users SET is_admin=TRUE WHERE username=?', [manager])
    const login = await request('/admin/login', 'POST', credentials)
    assert.equal(login.status, 200)
    cookie = login.headers.get('set-cookie')!.split(';')[0]

    await db.execute('INSERT INTO h5_stores (id,name) VALUES (?,?)', [store, manager])
    await db.execute(`INSERT INTO h5_catalog_items(id,module,category,kind,title,description,published,price_cents,stock,store_id)
      VALUES (?,'shop','food','product','Food','Food',TRUE,1500,1,?),
             (?,'services','grooming','article','Haircut','Haircut',TRUE,1200,NULL,?),
             (?,'shop','food','product','Treat','Treat',TRUE,600,5,?)`, [product,store,service,store,other,store])

    // An existing selection that expired under the former scheduling rules stays selected.
    await db.execute(`INSERT INTO h5_home_promotions(item_id,placement,starts_on,ends_on,reference_cents)
      VALUES (?,'deal','2020-01-01','2020-01-02',2500)`, [product])
    assert.deepEqual(ids(await items(catalog + '?placement=deal')), [product])
    assert.equal((await select(service, 'deal')).status, 201)
    assert.equal((await select(other, 'hot')).status, 201)
    assert.deepEqual(ids(await items(catalog + '?placement=deal')), [service, product])
    assert.deepEqual(ids(await items(catalog + '?placement=deal&kind=product')), [product])
    assert.deepEqual(ids(await items(catalog + '?placement=deal&kind=service')), [service])
    assert.deepEqual(ids(await items(catalog + '?placement=hot')), [other])
    const candidates = await items(admin + '/candidates?kind=service&q=' + manager)
    assert.deepEqual(ids(candidates), [service])
    assert.equal(candidates.find(row => row.id === service)?.placement, 'deal')

    // A price or stock change must not silently replace a curated item.
    await db.execute('UPDATE h5_catalog_items SET price_cents=2600, stock=0 WHERE id=?', [product])
    const soldOut = (await items(catalog + '?placement=deal')).find(row => row.id === product)
    assert.equal(soldOut?.priceCents, 2600)
    assert.equal(soldOut?.referenceCents, null)
    await db.execute('UPDATE h5_stores SET enabled=FALSE WHERE id=?', [store])
    assert.deepEqual(ids(await items(catalog + '?placement=deal')), [])
    assert.equal((await items(admin + '?placement=deal')).find(row => row.id === service)?.visible, 0)
    assert.deepEqual(ids(await items(admin + '/candidates?kind=service&q=' + manager)), [])
    await db.execute('UPDATE h5_stores SET enabled=TRUE WHERE id=?', [store])
    await db.execute('UPDATE h5_catalog_items SET published=FALSE WHERE id=?', [service])
    assert.deepEqual(ids(await items(catalog + '?placement=deal')), [product])
    await db.execute('UPDATE h5_catalog_items SET published=TRUE WHERE id=?', [service])

    const legacy = { placement: 'deal', startsOn: '2020-01-01', endsOn: '2020-01-02', referenceCents: null }
    assert.equal((await request(admin + '/' + service, 'PUT', legacy)).status, 200)
    assert.deepEqual(ids(await items(catalog + '?placement=deal')), [service, product])
    assert.equal((await select(other, 'deal', product)).status, 409)
    assert.equal((await select(randomUUID(), 'deal', product)).status, 404)
    assert.deepEqual(ids(await items(catalog + '?placement=deal')), [service, product])
    assert.equal((await request(admin + '/' + other + '?placement=hot', 'DELETE', {})).status, 200)
    await db.execute('UPDATE h5_catalog_items SET published=FALSE WHERE id=?', [other])
    assert.equal((await select(other, 'deal', product)).status, 404)
    await db.execute('UPDATE h5_catalog_items SET published=TRUE WHERE id=?', [other])
    const concurrent = await Promise.all([select(other, 'deal', product), select(other, 'deal', product)])
    assert.deepEqual(concurrent.map(r => r.status).sort(), [200,409])
    assert.deepEqual(ids(await items(catalog + '?placement=deal')), [service, other])
    assert.equal((await select(product, 'deal', randomUUID())).status, 409)
    assert.equal((await request(admin + '/' + other, 'PUT', { placement: 'hot', expectedPlacement: 'deal' })).status, 200)
    assert.equal((await request(admin + '/' + other + '?placement=deal', 'DELETE', {})).status, 409)
    assert.deepEqual(ids(await items(catalog + '?placement=hot')), [other])
    assert.equal((await request(admin + '/' + other + '?placement=hot', 'DELETE', {})).status, 200)
    assert.deepEqual(ids(await items(catalog + '?placement=hot')), [])
    assert.equal((await (await request(admin + '/' + other)).json()).promotion, null)
  } finally {
    await db.execute('DELETE FROM h5_catalog_items WHERE id IN (?,?,?)', [product, service, other])
    await db.execute('DELETE FROM h5_stores WHERE id=?', [store])
    await db.execute('DELETE FROM users WHERE username=?', [manager])
    server.close()
    await db.end()
  }
})
