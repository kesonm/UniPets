import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import { SupportConversation, type SupportMessage } from '../../src/lib/support-conversation.ts'

test('private support conversations reach the admin inbox and deliver replies once', async () => {
  const app = createApp().listen(0, '127.0.0.1')
  await once(app, 'listening')
  const addr = app.address()
  assert.ok(addr && typeof addr === 'object')
  const base = 'http://127.0.0.1:' + addr.port + '/api'
  const accounts: string[] = []
  const inbox = '/admin/support/conversations'
  const mine = '/h5/support/messages'
  async function call(path: string, cookie?: string, body?: object) {
    const r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { Origin: config.origins[0], 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] }
  }
  async function account() {
    const credentials = { username: 'support_' + randomUUID().slice(0, 8), password: 'support-local-fixture' }
    const r = await call('/auth/register', undefined, credentials)
    assert.equal(r.status, 201)
    accounts.push(r.data.user.id)
    return { id: r.data.user.id as string, publicId: r.data.user.publicId, cookie: r.cookie!, credentials }
  }
  try {
    const a = await account(), b = await account(), admin = await account()
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?', [admin.id])
    const manager = (await call('/admin/login', undefined, admin.credentials)).cookie!
    const thread = inbox + '/' + a.id + '/messages'
    const first = { body: '  请问怎样查询订单？  ', requestKey: randomUUID() }
    assert.equal((await call(mine)).status, 401)
    assert.equal((await call(inbox, b.cookie)).status, 403)
    assert.equal((await call(thread, b.cookie, first)).status, 403)
    assert.equal((await call(thread, manager, first)).status, 404)
    assert.equal((await call(mine, a.cookie, { ...first, body: ' ' })).status, 400)
    assert.equal((await call(mine, a.cookie, { ...first, body: 'x'.repeat(1001) })).status, 400)
    assert.equal((await call(mine, a.cookie, { ...first, userId: b.id })).status, 400)
    const copies = await Promise.all([call(mine, a.cookie, first), call(mine, a.cookie, first)])
    assert.deepEqual(copies.map(copy => copy.status).sort(), [200,201])
    const initial = copies[0].data.message
    assert.deepEqual(initial, copies[1].data.message)
    assert.equal(initial.body, first.body.trim())
    assert.equal((await call(mine, a.cookie, { ...first, body: '不同内容' })).status, 409)
    let row = (await call(inbox, manager)).data.conversations.find((item: any) => item.userId === a.id)
    assert.equal(row.publicId, a.publicId)
    assert.equal(row.lastSender, 'user')
    assert.equal((await call(thread, manager)).data.messages[0].id, initial.id)
    const answer = { body: '可以在「我的订单」查询。', requestKey: randomUUID() }
    const response = await call(thread, manager, answer)
    assert.equal(response.status, 201)
    assert.equal((await call(thread, manager, answer)).status, 200)
    const received = await call(mine + '?after=' + initial.id, a.cookie)
    assert.deepEqual(received.data.messages, [response.data.message])
    assert.equal(received.data.messages[0].sender, 'admin')
    assert.deepEqual((await call(mine, b.cookie)).data.messages, [])
    row = (await call(inbox, manager)).data.conversations.find((item: any) => item.userId === a.id)
    assert.equal(row.lastSender, 'admin')
    for (let n = 0; n < 41; n++) {
      assert.equal((await call(mine, a.cookie, { requestKey: randomUUID(), body: '会话分页 ' + n })).status, 201)
    }
    const recent = (await call(mine, a.cookie)).data
    assert.equal(recent.messages.length, 40)
    assert.equal(recent.hasMore, true)
    const older = (await call(mine + '?before=' + recent.messages[0].id, a.cookie)).data
    assert.equal(older.hasMore, false)
    assert.deepEqual(older.messages.slice(0,2), [initial,response.data.message])
    const ids = [...older.messages,...recent.messages].map(msg => msg.id)
    assert.equal(new Set(ids).size, 43)
    assert.deepEqual(ids, [...ids].sort((a,b) => a-b))
  } finally {
    for (const id of accounts) await db.execute('DELETE FROM users WHERE id=?', [id])
    await new Promise<void>((resolve, reject) => app.close(e => e ? reject(e) : resolve()))
    await db.end()
  }
})

test('a lost send acknowledgement retains the draft and concurrent replies survive refresh', async () => {
  const msg = (id: number, sender: 'user'|'admin'): SupportMessage => ({id, sender, body: '消息', createdAt: new Date().toISOString()})
  const first = msg(1,'user'), reply = msg(2,'admin'), sent = msg(3,'user')
  const keys: string[] = []
  const chat = new SupportConversation(async query => ({ messages: query === '?after=1' ? [reply,sent] : [first], hasMore: false }), async input => {
    keys.push(input.requestKey)
    if (keys.length === 1) throw new Error('连接中断')
    return { message: sent }
  })
  await chat.refresh()
  chat.draft = '消息'
  assert.equal(await chat.send(), false)
  assert.equal(chat.draft, '消息')
  assert.equal(await chat.send(), true)
  assert.equal(keys[0], keys[1])
  await chat.refresh()
  assert.deepEqual(chat.messages.map(m => m.id), [1,2,3])
})
