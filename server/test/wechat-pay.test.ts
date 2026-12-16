import assert from 'node:assert/strict'
import { createCipheriv, generateKeyPairSync, randomBytes, randomUUID, sign, verify } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'
import { recoverPayments } from '../src/payments.js'
import { approveStoreFixture, clearStoreFixtureQualifications } from './store-qualification.js'

test('WeChat signed checkout, payer matching, exactly-once commits, refunds and offline recovery', async () => {
  const keys = mkdtempSync(join(tmpdir(), 'unipets-merchant-'))
  const platform = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const merchant = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const privateFile = join(keys, 'merchant.pem'),
    publicFile = join(keys, 'public.pem')
  writeFileSync(privateFile, merchant.privateKey.export({ format: 'pem', type: 'pkcs8' }))
  writeFileSync(publicFile, platform.publicKey.export({ format: 'pem', type: 'spki' }))
  const secret = randomBytes(16).toString('hex')
  const appid = 'wxTestOnly',
    mchid = '1230000109',
    serial = 'PUB_KEY_ID_TEST',
    openid = randomUUID()
  const prior = { ...process.env },
    oldApp = config.wechatAppId,
    oldOperators = config.h5OperatorIds
  delete process.env.WECHAT_PAY_CERT_PATH
  delete process.env.WECHAT_PAY_API_V3_KEY_PATH
  config.wechatAppId = appid
  Object.assign(process.env, {
    WECHAT_PAY_MCH_ID: mchid,
    WECHAT_PAY_SERIAL_NO: 'ABC123',
    WECHAT_PAY_PUBLIC_KEY_ID: serial,
    WECHAT_PAY_PRIVATE_KEY_PATH: privateFile,
    WECHAT_PAY_PUBLIC_KEY_PATH: publicFile,
    WECHAT_PAY_API_V3_KEY: secret,
    WECHAT_PAY_NOTIFY_URL: 'https://example.invalid/api/wechat-pay/notify',
  })
  const original = globalThis.fetch
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port + '/api'
  const orders = new Map<string, any>()
  const refunded = new Set<string>()
  const refundRequests: string[] = []
  let deferredRefund = ''
  let refundReply: 'wrong-id' | 'wrong-total' | 'success' = 'wrong-id'
  const users: string[] = []
  const store = randomUUID(),
    otherStore = randomUUID(),
    otherProduct = randomUUID(),
    course = randomUUID(),
    activity = randomUUID(),
    product = randomUUID()
  function headers(body: string) {
    const ts = String(Math.floor(Date.now() / 1000)),
      nonce = randomUUID()
    return {
      'Content-Type': 'application/json',
      'Wechatpay-Nonce': nonce,
      'Wechatpay-Timestamp': ts,
      'Wechatpay-Serial': serial,
      'Wechatpay-Signature': sign(
        'RSA-SHA256',
        Buffer.from([ts, nonce, body, ''].join('\n')),
        platform.privateKey,
      ).toString('base64'),
    }
  }
  function signed(data?: object) {
    const body = data ? JSON.stringify(data) : ''
    return new Response(body || null, { status: body ? 200 : 204, headers: headers(body) })
  }
  globalThis.fetch = async (url, options) => {
    const target = new URL(String(url))
    assert.equal(target.origin, 'https://api.mch.weixin.qq.com')
    const auth = new Headers(options?.headers).get('authorization') || ''
    const parts = Object.fromEntries([...auth.matchAll(/(\w+)="([^"]+)"/g)].map((m) => [m[1], m[2]]))
    const raw = String(options?.body || '')
    const message = [options?.method, target.pathname + target.search, parts.timestamp, parts.nonce_str, raw, ''].join(
      '\n',
    )
    assert.ok(verify('RSA-SHA256', Buffer.from(message), merchant.publicKey, Buffer.from(parts.signature, 'base64')))
    const body = JSON.parse(raw || '{}')
    if (target.pathname === '/v3/pay/transactions/jsapi') {
      assert.equal(body.payer.openid, openid)
      assert.equal(body.notify_url, process.env.WECHAT_PAY_NOTIFY_URL)
      assert.equal(body.appid, appid)
      assert.equal(body.mchid, mchid)
      assert.equal(new Headers(options?.headers).get('Wechatpay-Serial'), serial)
      if (!orders.has(body.out_trade_no))
        orders.set(body.out_trade_no, {
          ...body,
          trade_state: 'NOTPAY',
          trade_type: 'JSAPI',
          transaction_id: randomUUID(),
        })
      return signed({ prepay_id: 'wx_' + body.out_trade_no })
    }
    if (target.pathname === '/v3/refund/domestic/refunds') {
      const order = orders.get(body.out_trade_no)
      assert.equal(body.amount.total, order.amount.total)
      assert.equal(body.out_refund_no, body.out_trade_no)
      refundRequests.push(body.out_trade_no)
      refunded.add(body.out_trade_no)
      return signed({ ...body, transaction_id: order.transaction_id, status: body.out_trade_no === deferredRefund ? 'PROCESSING' : 'SUCCESS' })
    }
    if (target.pathname === '/v3/refund/domestic/refunds/' + deferredRefund) {
      assert.equal(options?.method, 'GET')
      const order = orders.get(deferredRefund)
      return signed({
        out_trade_no: deferredRefund, out_refund_no: deferredRefund, status: 'SUCCESS',
        transaction_id: refundReply === 'wrong-id' ? randomUUID() : order.transaction_id,
        amount: { refund: order.amount.total, total: refundReply === 'wrong-total' ? 1 : order.amount.total },
      })
    }
    const match = target.pathname.match(/^\/v3\/pay\/transactions\/out-trade-no\/(\w+)(\/close)?$/)
    assert.ok(match)
    const order = orders.get(match[1])
    if (match[2]) {
      assert.equal(order.trade_state, 'NOTPAY')
      order.trade_state = 'CLOSED'
      return signed()
    }
    return signed(order)
  }
  async function request(path: string, cookie: string, body: object, status = 200, method = 'POST') {
    const response = await original(origin + path, {
      method,
      headers: { Cookie: cookie, Origin: config.origins[0], 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body),
    })
    const data = await response.json()
    assert.equal(response.status, status, path + ' ' + JSON.stringify(data))
    return { ...data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  async function notify(trade: string, valid = true) {
    const nonce = randomBytes(6).toString('hex')
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(secret), nonce)
    cipher.setAAD(Buffer.from('transaction'))
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(orders.get(trade))),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64')
    const body = JSON.stringify({
      event_type: 'TRANSACTION.SUCCESS',
      resource: { algorithm: 'AEAD_AES_256_GCM', nonce, associated_data: 'transaction', ciphertext },
    })
    const response = await original(origin + '/wechat-pay/notify', {
      method: 'POST',
      body,
      headers: headers(valid ? body : body + ' '),
    })
    return response.status
  }
  async function account() {
    const result = await request(
      '/auth/register',
      '',
      { username: 'pay_' + randomUUID().slice(0, 8), password: 'test-payment-account' },
      201,
    )
    users.push(result.user.id)
    return { id: result.user.id, cookie: result.cookie }
  }
  try {
    const member = await account(),
      host = await account(),
      admin = await account()
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?', [admin.id])
    config.h5OperatorIds = [host.id]
    const post = (path: string, body: object, status = 200) => request('/h5/' + path, member.cookie, body, status)
    const prepare = (body: object, status = 200) => post('payments/prepare', body, status)
    const confirm = (trade: string, cancel = false) => post('payments/confirm', { trade, cancel })
    const count = async (table: string) =>
      Number((await rows('SELECT COUNT(*) AS n FROM ' + table + ' WHERE user_id=?', [member.id]))[0].n)
    await db.execute('UPDATE users SET wechat_openid=?,wechat_appid=? WHERE id=?', [openid, appid, member.id])
    await db.execute("INSERT INTO h5_stores(id,name,owner_user_id,phone) VALUES(?,'测试学校',?,'0791-00000000')", [
      store,
      host.id,
    ])
    await approveStoreFixture(store, 'training')
    await db.execute("INSERT INTO h5_stores(id,name,owner_user_id,phone) VALUES(?,'其他门店',?,'0791-00000001')", [
      otherStore, member.id,
    ])
    const storeNumber = async (id: string) =>
      'MD' + String((await rows('SELECT public_number AS n FROM h5_stores WHERE id=?', [id]))[0].n).padStart(8, '0')
    const own = await storeNumber(store)
    const other = await storeNumber(otherStore)
    await db.execute(
      "INSERT INTO h5_education_tasks(id,qualification_id,user_id,track,stage,title,steps,price_cents) SELECT ?,id,?,'owner','novice','学习课程',JSON_ARRAY(JSON_OBJECT('title','练习')),3900 FROM h5_institution_applications WHERE store_id=?",
      [course, host.id, store],
    )
    await db.execute(
      "INSERT INTO h5_offline_activities(id,qualification_id,user_id,title,description,starts_at,ends_at,signup_deadline,venue,safety_tags,price_cents) SELECT ?,id,?,'活动','测试',UTC_TIMESTAMP()+INTERVAL 1 DAY,UTC_TIMESTAMP()+INTERVAL 2 DAY,UTC_TIMESTAMP()+INTERVAL 1 DAY,'场地',JSON_ARRAY(),3900 FROM h5_institution_applications WHERE store_id=?",
      [activity, host.id, store],
    )
    await db.execute(
      `INSERT INTO h5_catalog_items(id,module,kind,category,title,provider,description,published,stock,price_cents,store_id)
        VALUES (?,'shop','product','toy','玩具','门店','测试',1,5,1950,?),
               (?,'shop','product','toy','其他玩具','门店','测试',1,5,1950,?)`,
      [product, store, otherProduct, otherStore],
    )
    const basket = () => ({
      kind: 'cart',
      amount: 3900,
      input: { items: [{ itemId: product, quantity: 2, unitCents: 1950 }], requestKey: randomUUID() },
    })
    const enrollment = { kind: 'course', targetId: course, amount: 3900, input: { note: 'test' } }
    const signup = { kind: 'activity', targetId: activity, amount: 3900, input: { contactPhone: '12345678' } }
    const checkAvailability = async (enabled: boolean) => {
      const get = async (path: string) => (await original(origin + '/h5/' + path)).json()
      const { items } = await get('catalog/cart-stores?ids=' + [product, otherProduct].join(','))
      assert.equal(items.find((item: { itemId: string }) => item.itemId === product).canPayOnline, enabled)
      assert.equal(items.find((item: { itemId: string }) => item.itemId === otherProduct).canPayOnline, false)
      assert.equal((await get('activities/' + activity)).activity.canPayOnline, enabled)
      assert.equal((await get('education/tasks/' + course)).task.canPayOnline, enabled)
    }
    await post('orders', basket().input, 402)
    await post('education/tasks/' + course + '/enroll', {}, 402)
    await post('activities/' + activity + '/signup', signup.input, 402)
    delete process.env.WECHAT_PAY_STORE_ID
    await checkAvailability(false)
    await prepare(basket(), 503)
    process.env.WECHAT_PAY_STORE_ID = other
    for (const body of [enrollment, signup, basket()]) await prepare(body, 409)
    process.env.WECHAT_PAY_STORE_ID = own
    await checkAvailability(true)
    const mixed = basket()
    mixed.input.items.push({ itemId: otherProduct, quantity: 1, unitCents: 1950 })
    mixed.amount += 1950
    await prepare(mixed, 409)
    await db.execute('UPDATE h5_catalog_items SET store_id=NULL WHERE id=?', [otherProduct])
    await prepare(mixed, 409)
    assert.equal(orders.size, 0)
    assert.equal(await count('h5_checkout_cache'), 0)
    await prepare({ ...enrollment, amount: 100 }, 409)
    delete process.env.WECHAT_PAY_MCH_ID
    await prepare(enrollment, 503)
    process.env.WECHAT_PAY_MCH_ID = mchid
    const cancelled = await prepare(enrollment)
    assert.equal((await confirm(cancelled.trade, true)).state, 'closed')
    assert.equal(await count('h5_checkout_cache'), 0)
    assert.equal(await count('h5_education_enrollments'), 0)
    const cart = basket()
    const first = await prepare(cart)
    const { timeStamp, nonceStr, package: pkg, paySign } = first.payment
    assert.ok(
      verify(
        'RSA-SHA256',
        Buffer.from([appid, timeStamp, nonceStr, pkg, ''].join('\n')),
        merchant.publicKey,
        Buffer.from(paySign, 'base64'),
      ),
    )
    assert.equal((await prepare(cart)).trade, first.trade)
    assert.equal((await confirm(first.trade)).state, 'pending')
    assert.equal(await count('h5_orders'), 0)
    await request('/h5/payments/confirm', host.cookie, { trade: first.trade }, 404)
    const order = orders.get(first.trade)
    order.trade_state = 'SUCCESS'
    assert.equal(await notify(first.trade, false), 500)
    order.payer.openid = 'wrong'
    assert.equal(await notify(first.trade), 500)
    order.payer.openid = openid
    order.amount.total = 1
    assert.equal(await notify(first.trade), 500)
    assert.equal(await count('h5_orders'), 0)
    order.amount.total = 3900
    delete process.env.WECHAT_PAY_STORE_ID
    const [notice, done, replay] = await Promise.all([notify(first.trade), confirm(first.trade), notify(first.trade)])
    assert.deepEqual([notice, done.state, replay], [204, 'success', 204])
    process.env.WECHAT_PAY_STORE_ID = own
    assert.equal((await prepare(cart)).result.id, done.result.id)
    assert.equal(await count('h5_orders'), 1)
    const stock = async () => Number((await rows('SELECT stock FROM h5_catalog_items WHERE id=?', [product]))[0].stock)
    const orderId = done.result.id
    const support = '/h5/orders/' + orderId + '/support'
    const adminOrders = '/admin/commerce/orders'
    const decision = adminOrders + '/' + orderId + '/refund'
    const buyerOrder = async () => (await request('/h5/orders', member.cookie, {}, 200, 'GET')).orders[0]
    const pendingTicket = async () => {
      const page = await request(adminOrders + '?status=review&q=' + orderId, admin.cookie, {}, 200, 'GET')
      assert.equal(page.total, 1)
      const row = page.items[0]
      assert.equal(row.id, orderId)
      assert.equal(row.refundReview, 'pending')
      assert.equal(row.canReviewRefund, true)
      return { message: row.note, supportAt: row.supportAt }
    }
    const checkUnrefunded = async (review: string | null) => {
      const current = await buyerOrder()
      assert.equal(current.wechatPaid, true)
      assert.equal(current.status, 'submitted')
      assert.equal(current.refundReview, review)
      assert.equal(current.refundState, null)
      assert.equal(await stock(), 3)
      await recoverPayments(member.id)
      assert.deepEqual(refundRequests, [])
    }
    // Legacy clients cannot cancel a paid order. A service message is never a refund request.
    await post('orders/' + orderId + '/cancel', {}, 409)
    await request(support, member.cookie, { message: '咨询退货运费' }, 200, 'PUT')
    await checkUnrefunded(null)
    const application = { type: 'refund', message: '拍错规格，申请整单退款' }
    await request(support, host.cookie, application, 404, 'PUT')
    await request(support, member.cookie, application, 200, 'PUT')
    await request(support, member.cookie, application, 409, 'PUT')
    await request(support, member.cookie, { type: 'service', message: '覆盖退款' }, 409, 'PUT')
    await post('orders/' + orderId + '/cancel', {}, 409)
    for (const action of ['confirm', 'resolve-support']) {
      await request('/h5/operations/orders/' + orderId, host.cookie, { action }, 409, 'PATCH')
    }
    await request(adminOrders + '/' + orderId, admin.cookie, { action: 'confirm' }, 409, 'PATCH')
    await checkUnrefunded('pending')
    const pending = await pendingTicket()
    assert.equal(pending.message, application.message)
    const reject = { action: 'reject', ...pending, reason: '请补充退货说明' }
    await request(decision, member.cookie, reject, 403, 'PATCH')
    await request(decision, admin.cookie, { ...reject, reason: ' ' }, 400, 'PATCH')
    await request(decision, admin.cookie, reject, 200, 'PATCH')
    await checkUnrefunded('rejected')
    assert.equal((await buyerOrder()).refundReason, reject.reason)
    // Reusing the same message must not let a stale review affect the new application.
    await request(support, member.cookie, application, 200, 'PUT')
    await request(decision, admin.cookie, reject, 409, 'PATCH')
    await checkUnrefunded('pending')
    assert.equal((await buyerOrder()).refundReason, null)
    const resubmitted = await pendingTicket()
    assert.notEqual(resubmitted.supportAt, pending.supportAt)
    const approve = {
      action: 'approve', ...resubmitted, reason: '确认未发货', orderStatus: 'submitted', cents: 3900,
    }
    deferredRefund = first.trade
    await request(decision, admin.cookie, approve, 200, 'PATCH')
    await request(decision, admin.cookie, approve, 409, 'PATCH')
    await request(support, member.cookie, application, 409, 'PUT')
    const approved = await buyerOrder()
    assert.equal(approved.refundReview, 'approved')
    assert.equal(approved.refundState, 'requested')
    assert.equal(approved.status, 'cancelled')
    assert.equal(await stock(), 5)
    assert.deepEqual(refundRequests, [])
    assert.equal((await prepare(cart)).state, 'cancelled')
    assert.equal(await count('h5_checkout_cache'), 0)
    const e = await prepare(enrollment)
    orders.get(e.trade).trade_state = 'SUCCESS'
    await db.execute('UPDATE h5_checkout_cache SET check_after=UTC_TIMESTAMP() WHERE trade_no=?', [e.trade])
    await recoverPayments(member.id)
    assert.deepEqual(refundRequests, [first.trade])
    const refundState = async () =>
      (await rows('SELECT refund_state AS state FROM h5_wechat_receipts WHERE trade_no=?', [first.trade]))[0].state
    assert.equal(await refundState(), 'processing')
    for (const reply of ['wrong-id', 'wrong-total', 'success'] as const) {
      refundReply = reply
      await db.execute('UPDATE h5_wechat_receipts SET check_after=UTC_TIMESTAMP() WHERE trade_no=?', [first.trade])
      await recoverPayments(member.id)
      assert.equal(await refundState(), reply === 'success' ? 'refunded' : 'processing')
    }
    assert.deepEqual(refundRequests, [first.trade])
    assert.equal((await buyerOrder()).refundState, 'refunded')
    assert.equal(await count('h5_education_enrollments'), 1)
    assert.equal((await confirm(e.trade)).result.paymentStatus, 'paid')
    await request('/h5/education/tasks/' + course, host.cookie, {}, 409, 'DELETE')
    const expiring = await prepare(signup)
    await db.execute(
      'UPDATE h5_checkout_cache SET expires_at=UTC_TIMESTAMP(),check_after=UTC_TIMESTAMP() WHERE trade_no=?',
      [expiring.trade],
    )
    await recoverPayments(member.id)
    assert.equal(orders.get(expiring.trade).trade_state, 'CLOSED')
    const a = await prepare(signup)
    assert.notEqual(a.trade, expiring.trade)
    assert.equal(await count('h5_offline_activity_signups'), 0)
    orders.get(a.trade).trade_state = 'SUCCESS'
    assert.equal(await notify(a.trade), 204)
    assert.ok((await confirm(a.trade)).result.checkinCode)
    await request('/h5/activities/' + activity, host.cookie, {}, 409, 'DELETE')
    assert.equal(
      (await request('/h5/activities/' + activity + '/signup', member.cookie, {}, 200, 'DELETE')).refund,
      true,
    )
    const full = await prepare(signup)
    await db.execute('UPDATE h5_offline_activities SET capacity=1 WHERE id=?', [activity])
    await db.execute(
      "INSERT INTO h5_offline_activity_signups(id,activity_id,user_id,contact_phone,checkin_code) VALUES (?,?,?,'12345678','test')",
      [randomUUID(), activity, host.id],
    )
    orders.get(full.trade).trade_state = 'SUCCESS'
    assert.equal((await confirm(full.trade)).state, 'refund')
    await recoverPayments(member.id)
    assert.ok(refunded.has(full.trade))
    const transferred = await prepare(basket())
    await db.execute('UPDATE h5_catalog_items SET store_id=? WHERE id=?', [otherStore, product])
    orders.get(transferred.trade).trade_state = 'SUCCESS'
    assert.equal((await confirm(transferred.trade)).state, 'refund')
    delete process.env.WECHAT_PAY_STORE_ID
    await recoverPayments(member.id)
    assert.ok(refunded.has(transferred.trade))
    process.env.WECHAT_PAY_STORE_ID = own
    await db.execute('UPDATE h5_catalog_items SET store_id=? WHERE id=?', [store, product])
    const soldOut = await prepare(basket())
    await db.execute('UPDATE h5_catalog_items SET stock=0 WHERE id=?', [product])
    orders.get(soldOut.trade).trade_state = 'SUCCESS'
    assert.equal((await confirm(soldOut.trade)).state, 'refund')
    await recoverPayments(member.id)
    assert.ok(refunded.has(soldOut.trade) && refunded.has(a.trade))
    assert.equal((await confirm(soldOut.trade)).refund, 'refunded')
    assert.equal(await count('h5_orders'), 1)
    assert.equal(await count('h5_checkout_cache'), 0)
  } finally {
    globalThis.fetch = original
    config.wechatAppId = oldApp
    config.h5OperatorIds = oldOperators
    for (const key of Object.keys(process.env).filter((k) => k.startsWith('WECHAT_PAY_'))) delete process.env[key]
    Object.assign(process.env, prior)
    unlinkSync(privateFile)
    unlinkSync(publicFile)
    rmdirSync(keys)
    await new Promise<void>((resolve) => server.close(() => resolve()))
    try {
      for (const uid of users) {
        await db.execute('DELETE FROM h5_commerce_events WHERE operator_id=?', [uid])
        await db.execute('DELETE FROM admin_audit WHERE user_id=?', [uid])
        await db.execute('DELETE FROM h5_checkout_cache WHERE user_id=?', [uid])
        await db.execute('DELETE FROM h5_wechat_receipts WHERE user_id=?', [uid])
        await db.execute('DELETE FROM h5_orders WHERE user_id=?', [uid])
      }
      await db.execute('DELETE FROM h5_catalog_items WHERE id IN (?,?)', [product, otherProduct])
      await clearStoreFixtureQualifications([store])
      await db.execute('DELETE FROM h5_stores WHERE id IN (?,?)', [store, otherStore])
      for (const uid of users) await db.execute('DELETE FROM users WHERE id=?', [uid])
    } finally {
      await db.end()
    }
  }
})
