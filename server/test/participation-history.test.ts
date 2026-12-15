import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import { approveStoreFixture, clearStoreFixtureQualifications } from './store-qualification.js'

test('personal history keeps the enrollee, hides other accounts and supports cancelling unavailable travel', async () => {
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const port = address.port
  const users: string[] = []
  const storeId = randomUUID(), taskId = randomUUID(), actId = randomUUID()
  const hotel = randomUUID(), route = randomUUID(), meetup = randomUUID(), catalogCourse = randomUUID()
  async function call(path: string, cookie = '', body?: object, status = 200) {
    const response = await fetch('http://127.0.0.1:' + port + '/api' + path, {
      headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: config.origins[0] },
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    })
    const data = await response.json()
    assert.equal(response.status, status, path + ' ' + JSON.stringify(data))
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] || '' }
  }
  async function account() {
    const result = await call('/auth/register', '', {
      username: 'history_' + randomUUID().slice(0, 8), password: 'test-history-fixture',
    }, 201)
    users.push(result.data.user.id)
    return { id: result.data.user.id, cookie: result.cookie }
  }
  const history = '/h5/participation-history?panel='
  const bookings = '/h5/catalog/travel-bookings/'
  try {
    const host = await account(), member = await account(), other = await account()
    const pet = (await call('/pets', member.cookie, { name: '小圆', species: 'cat', gender: 'female' }, 201)).data.pet
    await db.execute("INSERT INTO h5_stores(id,name,owner_user_id,phone) VALUES(?,'测试学校',?,'0791-00000000')", [storeId, host.id])
    await approveStoreFixture(storeId, 'petSchool')
    await db.execute(`INSERT INTO h5_education_tasks(id,qualification_id,user_id,track,stage,title,steps)
      SELECT ?,id,?,'pet','primary','学习课程',JSON_ARRAY(JSON_OBJECT('title','练习'))
      FROM h5_institution_applications WHERE store_id=?`, [taskId, host.id, storeId])
    await db.execute(`INSERT INTO h5_education_enrollments(id,task_id,user_id,subject_key,pet_id,payment_status)
      VALUES(?,?,?,?,?,'free')`, [randomUUID(), taskId, member.id, pet.id, pet.id])
    await db.execute(`INSERT INTO h5_education_task_checkins(id,task_id,user_id,subject_key,pet_id,step_index)
      VALUES(?,?,?,?,?,0)`, [randomUUID(), taskId, member.id, pet.id, pet.id])
    await db.execute(`INSERT INTO h5_offline_activities(id,qualification_id,user_id,title,description,starts_at,
      ends_at,signup_deadline,venue,safety_tags)
      SELECT ?,id,?,'活动','测试',NOW(),NOW()+INTERVAL 1 DAY,NOW(),'场地',JSON_ARRAY()
      FROM h5_institution_applications WHERE store_id=?`, [actId, host.id, storeId])
    await db.execute(`INSERT INTO h5_offline_activity_signups(id,activity_id,user_id,contact_phone,checkin_code)
      VALUES(?,?,?,'0791-00000000','TEST')`, [randomUUID(), actId, member.id])
    await db.execute(`INSERT INTO h5_pet_meetups(id,owner_id,title,venue,starts_at,capacity,district_id,city_code,latitude,longitude)
      VALUES(?,?,'拼玩','门口',UTC_TIMESTAMP(3)-INTERVAL 1 DAY,3,'cn-360113','360100',28.69,115.81)`, [meetup, host.id])
    await db.execute('INSERT INTO h5_pet_meetup_members(meetup_id,user_id) VALUES(?,?)', [meetup, member.id])
    await db.execute(`INSERT INTO h5_catalog_items(id,store_id,module,category,title,kind,description,published)
      VALUES(?,?,'education','training','普通训练班','enrollment','测试',1)`, [catalogCourse, storeId])
    await db.execute(`INSERT INTO h5_engagements(id,user_id,item_id,pet_id,subject_key,note,status)
      VALUES(?,?,?,?,?,'','joined')`, [randomUUID(), member.id, catalogCourse, pet.id, pet.id])
    for (const [id, category] of [[hotel, 'hotels'], [route, 'places']]) {
      await db.execute(`INSERT INTO h5_catalog_items(id,store_id,module,category,title,kind,description,published)
        VALUES(?,?,'travel',?,?,'article','住宿与出行',1)`, [id, storeId, category, category])
    }
    const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
    const input = { petId: pet.id, phone: '0791-00000000', details: '请联系我', travelDay: day(2) }
    const stay = (await call(bookings + hotel, member.cookie, { ...input, checkoutDay: day(3) }, 201)).data
    const trip = (await call(bookings + route, member.cookie, input, 201)).data
    await call(history + 'all', '', undefined, 401)
    await call(history + 'all&page=0', member.cookie, undefined, 400)
    const all = (await call(history + 'all', member.cookie)).data
    assert.equal(all.meetups[0].id, meetup)
    assert.equal(all.activities[0].checkinCode, 'TEST')
    assert.equal(all.bookings.length, 2)
    assert.ok(all.bookings.every((item: { available: number }) => item.available))
    const learning = (await call(history + 'learning', member.cookie)).data
    assert.equal(learning.bookings.length + learning.meetups.length + learning.activities.length, 0)
    assert.equal(learning.courses[0].petId, pet.id)
    assert.equal(learning.courses[0].taskId, taskId)
    assert.equal(learning.courses[0].completed, 1)
    assert.equal(learning.engagements[0].itemId, catalogCourse)
    assert.equal(learning.engagements[0].available, 1)
    for (let i = 0; i < 20; i++) {
      await db.execute(`INSERT INTO h5_pet_meetups(id,owner_id,title,venue,starts_at,capacity,district_id,city_code,latitude,longitude)
        VALUES(?,?,'我发起的拼玩','门口',UTC_TIMESTAMP(3)+INTERVAL 1 DAY,3,'cn-360113','360100',28.69,115.81)`, [randomUUID(), member.id])
    }
    const first = (await call(history + 'all&page=1', member.cookie)).data
    const second = (await call(history + 'all&page=2', member.cookie)).data
    assert.equal(first.hasMore, true)
    assert.equal(first.meetups.length, 20)
    assert.equal(second.hasMore, false)
    assert.equal(second.meetups.length, 1)
    assert.equal(second.meetups[0].id, meetup)
    assert.equal(second.bookings.length, 0)
    const unrelated = (await call(history + 'all', other.cookie)).data
    for (const key of ['bookings', 'courses', 'activities', 'meetups', 'engagements']) assert.deepEqual(unrelated[key], [])
    await db.execute('UPDATE h5_catalog_items SET published=0 WHERE id=?', [hotel])
    await db.execute("UPDATE h5_travel_bookings SET status='accepted' WHERE id=?", [stay.id])
    const appointments = (await call(history + 'appointments', member.cookie)).data
    assert.equal(appointments.courses.length, 0)
    assert.equal(appointments.engagements.length, 0)
    assert.equal(appointments.bookings.length, 2)
    assert.equal((await call(bookings + 'mine?category=hotels', member.cookie)).data.bookings[0].available, 0)
    await db.execute('UPDATE h5_stores SET enabled=0 WHERE id=?', [storeId])
    assert.equal((await call(bookings + 'mine?category=places', member.cookie)).data.bookings[0].available, 0)
    for (const [item, id] of [[hotel, stay.id], [route, trip.id]]) {
      const path = bookings + item + '/' + id + '/status'
      await call(path, other.cookie, { status: 'cancelled' }, 403)
      await call(path, member.cookie, { status: 'cancelled' })
    }
    const updated = (await call(history + 'appointments', member.cookie)).data
    assert.ok(updated.bookings.every((item: { status: string }) => item.status === 'cancelled'))
  } finally {
    try {
      await db.execute('DELETE FROM h5_engagements WHERE item_id=?', [catalogCourse])
      await db.execute('DELETE FROM h5_catalog_items WHERE id IN (?,?,?)', [hotel, route, catalogCourse])
      await clearStoreFixtureQualifications([storeId])
      await db.execute('DELETE FROM h5_stores WHERE id=?', [storeId])
      for (const id of users) await db.execute('DELETE FROM users WHERE id=?', [id])
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await db.end()
    }
  }
})
