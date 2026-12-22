import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { createApp } from '../src/app.js'
import { saveDeskSprite, saveImage } from '../src/assets.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'
import { getDeskPetMembership, requireDeskPetMembership } from '../src/desk-pet-membership.js'

const isolated = config.database.host === '127.0.0.1' && /^petcloud_test_/.test(config.database.database)
test('desk pet membership API, admin receipts and expiry', { skip: !isolated }, async t => {
  const storage = await mkdtemp(join(tmpdir(), 'desk-member-'))
  const original = { ...config }
  Object.assign(config, { storage, deskPetGeneration: true, imageKey: 'fixture', imageUrl: 'https://provider.invalid/edits' })
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + (server.address() as {port:number}).port + '/api'
  const users: string[] = []
  t.after(async () => {
    server.close()
    Object.assign(config, original)
    for (const id of users) {
      await db.execute('DELETE FROM admin_audit WHERE user_id=?', [id])
      await db.execute('DELETE FROM users WHERE id=?', [id])
    }
    await db.end()
    await rm(storage, { recursive: true, force: true })
  })
  async function request(token:string, url:string, body?:unknown, status=200, method=body === undefined ? 'GET' : 'POST') {
    const response = await fetch(base + url, {
      method, headers: { 'Content-Type':'application/json', 'X-PetCloud-Client':'desktop',
        ...(token ? {Authorization:'Bearer ' + token} : {}) }, body: JSON.stringify(body),
    })
    assert.equal(response.status, status, url + ' ' + (response.status === status ? '' : await response.text()))
    if (response.headers.get('content-type')?.startsWith('image/')) {
      assert.match(response.headers.get('cache-control') ?? '', /no-store/)
      return response.arrayBuffer()
    }
    return response.json()
  }
  async function account() {
    const { user, token } = await request('', '/auth/register', {username:'qa_' + randomUUID().slice(0,8), password:randomUUID()}, 201)
    users.push(user.id)
    return { id: user.id as string, token: token as string }
  }
  const owner = await account(), admin = await account(), staff = await account()
  await db.execute('UPDATE users SET is_admin=1 WHERE id=?', [admin.id])
  await db.execute("INSERT INTO admin_access(user_id,role) VALUES(?,'operations')", [staff.id])
  const settings = '/desktop/miniapp', detail = '/admin/members/users/' + owner.id
  const grants = detail + '/desk-pet/grants'
  const receipt = { months:1, paymentRef:randomUUID(), amountCents:990, confirmed:true }
  const read = () => request(owner.token, settings)
  const change = (data:unknown,status=200) => request(owner.token,settings,data,status,'PUT')
  const revoke = (id:string,status=200) => request(admin.token,grants+'/'+id+'/revoke',{ reason:'测试冲正' },status)

  await t.test('registration, end of February in Shanghai and no client controlled entitlement', async () => {
    await request('', settings, undefined, 401)
    const initial = await read()
    assert.equal(initial.capabilities.membership.status, 'trial')
    assert.equal(initial.capabilities.generate, true)
    assert.equal(initial.capabilities.membership.paidUntil, null)
    await change({ enabled:true, membership:{ active:true } },400)
    await db.execute("UPDATE users SET created_at='2023-11-29 17:03:02.123' WHERE id=?", [staff.id])
    const trial = await getDeskPetMembership(staff.id)
    assert.equal(trial.trialEndsAt, '2024-02-28T17:03:02.123Z')
    assert.equal(trial.active, false)
    await db.execute('INSERT INTO desk_pet_trial_starts(user_id,starts_at) VALUES(?,UTC_TIMESTAMP(3))', [staff.id])
    const rolloutTrial = await getDeskPetMembership(staff.id)
    assert.equal(rolloutTrial.status, 'trial')
    assert.ok(Date.parse(rolloutTrial.trialEndsAt)-Date.parse(rolloutTrial.serverTime) > 88*86400000)
    assert.equal((await getDeskPetMembership(staff.id)).trialEndsAt,rolloutTrial.trialEndsAt)
    await db.execute('UPDATE users SET disabled_at=UTC_TIMESTAMP(3) WHERE id=?', [admin.id])
    await assert.rejects(requireDeskPetMembership(admin.id), {status:403})
    await db.execute('UPDATE users SET disabled_at=NULL WHERE id=?', [admin.id])
  })

  await t.test('only administrators can record payment, replays do not extend and renewals stack', async () => {
    await request(owner.token,grants,receipt,403)
    await request(staff.token,grants,receipt,403)
    await request(admin.token,grants,{...receipt,confirmed:false},400)
    await request(admin.token,grants,{...receipt,amountCents:0},400)
    const results = await Promise.all([request(admin.token,grants,receipt),request(admin.token,grants,receipt)])
    assert.deepEqual(results.map(reply=>reply.duplicate).sort(), [false,true])
    const first = results[0].membership
    assert.equal(first.status,'trial')
    assert.ok(first.paidUntil>first.trialEndsAt)
    await request(admin.token,grants,{...receipt,months:12},409)
    await request(admin.token,grants.replace(owner.id,staff.id),receipt,409)
    const second = await request(admin.token,grants,{...receipt,months:12,paymentRef:randomUUID()})
    const { deskPetGrants: [year,month], canManageDeskPet } = await request(admin.token,detail)
    assert.ok(canManageDeskPet)
    assert.equal(month.startsAt,first.trialEndsAt)
    assert.equal(year.startsAt,first.paidUntil)
    assert.equal(year.expiresAt,second.membership.paidUntil)
    const limited = await request(staff.token,detail)
    assert.equal(limited.canManageDeskPet,false)
    assert.deepEqual(limited.deskPetGrants,[])
    await revoke(month.id,409)
    await request(staff.token,grants+'/'+year.id+'/revoke',{ reason:'无效请求' },403)
    assert.equal((await revoke(year.id)).membership.paidUntil,month.expiresAt)
    assert.equal((await revoke(month.id)).membership.paidUntil,null)
    await revoke(month.id,409)
    await request(admin.token,grants,receipt,409)
    assert.equal((await read()).capabilities.membership.status,'trial')
  })

  await t.test('expiry prevents selection, files, custom interaction and generation but retains the preference', async () => {
    const petId = (await request(owner.token,'/pets',{name:'测试猫',species:'cat'},201)).pet.id
    const bytes = await sharp({create:{width:96,height:64,channels:3,background:'#fff'}}).png().toBuffer()
    const input = {userId:owner.id,petId,bytes,name:'测试猫',width:96,height:64,columns:3,rows:2,frames:6,fps:4}
    const reference = await saveImage(input)
    const breath = await saveDeskSprite({...input,action:'desk_breathe'})
    const paw = await saveDeskSprite({...input,action:'desk_lick_paw'})
    const job = randomUUID()
    await db.execute(`INSERT INTO desk_pet_generations
      (id,user_id,pet_id,reference_asset_id,reference_version,status,stage,breathe_asset_id,lick_asset_id)
      VALUES(?,?,?,?,?,'completed','completed',?,?)`, [job,owner.id,petId,reference.id,reference.imageVersion,breath.id,paw.id])
    const custom = 'pet:'+petId, main = 'system-tabby-cat', file = '/assets/'+breath.id+'/file'
    assert.equal((await change({petId:custom})).deskPet.petId,custom)
    assert.equal((await request(owner.token,settings+'/pet/'+petId)).deskPet.actions.length,2)
    await request(owner.token,file)
    await request(admin.token,file,undefined,404)
    await request(owner.token,'/assets/'+reference.id,{},409,'DELETE')
    await request(owner.token,'/assets/'+paw.id,{},409,'DELETE')
    await db.execute('UPDATE users SET created_at=UTC_TIMESTAMP(3)-INTERVAL 1 YEAR WHERE id=?',[owner.id])
    const expired = await read()
    assert.deepEqual(expired.deskPet,{petId:main,enabled:true})
    assert.equal(expired.capabilities.generate,false)
    assert.equal(expired.capabilities.membership.status,'expired')
    await change({petId:custom},403)
    await change({petId:'system-ragdoll-cat'},403)
    assert.deepEqual((await change({enabled:false})).deskPet,{petId:main,enabled:false})
    await request(owner.token,file,undefined,403)
    await request(owner.token,settings+'/pet/'+petId,undefined,403)
    await request(owner.token,settings+'/generations/'+job,undefined,403)
    await request(owner.token,settings+'/generations',{petId,assetId:reference.id},403)
    await request(owner.token,'/companion/next',{scene:'open',petId:custom},403)
    await request(owner.token,'/companion/next',{scene:'open',petId:main})
    await request(owner.token,'/assets/'+reference.id+'/file')
    assert.deepEqual(await rows('SELECT generation_id FROM desk_pet_usage WHERE user_id=?',[owner.id]),[])
    const result = await request(admin.token,grants,{...receipt,paymentRef:randomUUID()})
    assert.equal(result.membership.status,'paid')
    assert.deepEqual((await read()).deskPet,{petId:custom,enabled:false})
    await request(owner.token,file)
    await db.execute('UPDATE desk_pet_grants SET starts_at=UTC_TIMESTAMP(3)-INTERVAL 1 MONTH,expires_at=UTC_TIMESTAMP(3) WHERE user_id=? AND revoked_at IS NULL',[owner.id])
    assert.equal((await read()).deskPet.petId,main)
    await request(owner.token,file,undefined,403)
    await request(owner.token,settings+'/generations/'+job,{},200,'DELETE')
    await request(owner.token,file,undefined,404)
  })
})
