import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { saveImage } from '../src/assets.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'
import { grantDeskPetMembership } from '../src/desk-pet-membership.js'
import {
  createDeskPetGeneration, deleteDeskPetGeneration, deskPetCapabilities, getDeskPetGeneration,
  getPetDeskSpec, listDeskPetProfiles, processQueue,
} from '../src/desk-pet-generation.js'

// The worker drains the entire queue. Run against an idle, isolated test database only.
const isolated = config.database.host === '127.0.0.1' && /^petcloud_test_/.test(config.database.database)
test('desk pet queue, membership, daily and lifetime limits', { skip: !isolated, timeout: 30_000 }, async t => {
  const storage = await mkdtemp(path.join(tmpdir(), 'desk-pet-worker-test-'))
  const original = { ...config }
  const users: string[] = []
  t.after(async () => {
    Object.assign(config, original)
    for (const id of users) await db.execute('DELETE FROM users WHERE id=?', [id])
    await db.end()
    await rm(storage, { recursive: true, force: true })
  })
  assert.deepEqual(await rows("SELECT id FROM desk_pet_generations WHERE status IN ('queued','running')"), [])

  const script = path.join(storage, 'compose.py')
  await writeFile(script, `import shutil, sys
for name in ('breathe', 'lick-paw'):
    shutil.copy(sys.argv[sys.argv.index('--out')+1]+'/raw-'+name+'.png',
                sys.argv[sys.argv.index('--out')+1]+'/composed-'+name+'.png')
`)
  Object.assign(config, {
    storage, imageUrl: 'https://provider.invalid/edits', imageKey: 'fixture',
    deskPetGeneration: true, deskPetDailyLimit: 1, deskPetPython: 'python3', deskPetComposeScript: script,
  })
  const png = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#777' } }).png().toBuffer()
  let beforeResponse = async () => {}
  const provider = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://provider.invalid/edits')
    assert.equal(options.method, 'POST')
    await beforeResponse()
    return Response.json({ data: [{ b64_json: png.toString('base64') }] })
  })

  async function fixture(species: 'dog' | 'cat') {
    const userId = randomUUID(), petId = randomUUID()
    await db.execute(`INSERT INTO users (id, username, display_name, password_hash, created_at)
      VALUES (?,?,'测试','unused',UTC_TIMESTAMP(3))`, [userId, 'desk_' + userId.slice(0, 16)])
    users.push(userId)
    await db.execute("INSERT INTO pets (id,user_id,name,species,notes) VALUES (?,?,'测试',?,'')", [petId,userId,species])
    const ref = await saveImage({ userId, petId, name: '测试封面', bytes: png })
    await db.execute('UPDATE pets SET avatar_asset_id=? WHERE id=?', [ref.id, petId])
    return { userId, petId }
  }

  await t.test('concurrent trial submissions reserve one job and reuse a completed reference', async () => {
    const { userId, petId } = await fixture('dog')
    assert.equal((await deskPetCapabilities(userId)).membership.status, 'trial')
    assert.equal((await deskPetCapabilities(userId)).generate, true)
    let release!: () => void
    const blocked = new Promise<void>(resolve => { release = resolve })
    beforeResponse = () => blocked
    try {
      const attempts = await Promise.allSettled(Array.from({ length: 6 }, () => createDeskPetGeneration(userId, petId)))
      assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1)
      for (const result of attempts) if (result.status === 'rejected') assert.equal(result.reason.status, 409)
      assert.equal((await deskPetCapabilities(userId)).generated, 0)
    } finally {
      release()
      await processQueue()
    }
    assert.equal(provider.mock.callCount(), 3)
    const deskPet = await getPetDeskSpec(userId, petId)
    assert.deepEqual(deskPet.actions.map(action => action.shortLabel), ['呼吸', '抬爪'])
    const reused = await createDeskPetGeneration(userId, petId)
    assert.equal(reused.id, deskPet.generationId)
    assert.equal(provider.mock.callCount(), 3)
    assert.equal((await listDeskPetProfiles(userId)).capabilities.used, 1)
    assert.equal((await deskPetCapabilities(userId)).generated, 1)

    await db.execute('UPDATE users SET created_at=UTC_TIMESTAMP(3)-INTERVAL 2 YEAR WHERE id=?', [userId])
    assert.equal((await deskPetCapabilities(userId)).generate, false)
    await assert.rejects(createDeskPetGeneration(userId, petId), { status: 403 })
    await assert.rejects(getDeskPetGeneration(userId, reused.id), { status: 403 })
    await assert.rejects(getPetDeskSpec(userId, petId), { status: 403 })
    await deleteDeskPetGeneration(userId, reused.id)
    await grantDeskPetMembership(userId, userId, { confirmed: true, amountCents: 990, months: 1, paymentRef: randomUUID() })
    assert.equal((await deskPetCapabilities(userId)).membership.status, 'paid')
    await assert.rejects(createDeskPetGeneration(userId, petId), { status: 429 })
    assert.equal(provider.mock.callCount(), 3)
    await db.execute('UPDATE desk_pet_usage SET created_at=UTC_TIMESTAMP(3)-INTERVAL 25 HOUR WHERE user_id=?', [userId])
    assert.equal((await listDeskPetProfiles(userId)).capabilities.used, 0)
    const paid = await createDeskPetGeneration(userId, petId)
    await processQueue()
    assert.equal((await getDeskPetGeneration(userId, paid.id)).status, 'completed')
    assert.equal(provider.mock.callCount(), 6)
    await db.execute('DELETE FROM pets WHERE id=? AND user_id=?', [petId, userId])
    const { capabilities } = await listDeskPetProfiles(userId)
    assert.equal(capabilities.used, 1)
    assert.equal(capabilities.generated, 2)
  })

  await t.test('three successes across trial and renewals, with no extra slot for deletion or reset after 24 hours', async () => {
    config.deskPetDailyLimit = 2
    const { userId, petId } = await fixture('cat')
    const start = provider.mock.callCount()
    let failOnce = true
    beforeResponse = async () => {
      if (failOnce) {
        failOnce = false
        throw new Error('simulated provider failure')
      }
    }
    async function run(assetId?:string) {
      const job = await createDeskPetGeneration(userId, petId, assetId)
      await processQueue()
      return getDeskPetGeneration(userId, job.id)
    }
    const renew = () => grantDeskPetMembership(userId, userId, {
      confirmed: true, amountCents: 990, months: 1, paymentRef: randomUUID(),
    })
    const nextDay = () => db.execute(
      'UPDATE desk_pet_usage SET created_at=UTC_TIMESTAMP(3)-INTERVAL 25 HOUR WHERE user_id=?', [userId])

    assert.equal((await run()).status, 'failed')
    assert.equal((await deskPetCapabilities(userId)).generated, 0)
    const trial = await run()
    assert.equal(trial.status, 'completed')
    assert.equal((await listDeskPetProfiles(userId)).capabilities.used, 2)
    await deleteDeskPetGeneration(userId, trial.id)
    await assert.rejects(createDeskPetGeneration(userId, petId), { status: 429 })
    await nextDay()
    await db.execute('UPDATE users SET created_at=UTC_TIMESTAMP(3)-INTERVAL 2 YEAR WHERE id=?', [userId])
    await renew()
    assert.equal((await run()).status, 'completed')
    const otherCover = await saveImage({ userId, petId, name: '新封面', bytes: png })
    const third = await run(otherCover.id)
    assert.equal(third.status, 'completed')
    const { capabilities } = await listDeskPetProfiles(userId)
    assert.equal(capabilities.membership.status, 'paid')
    assert.equal(capabilities.generationLimit, 3)
    assert.equal(capabilities.generated, 3)
    assert.equal(capabilities.generate, false)
    assert.equal((await createDeskPetGeneration(userId, petId, otherCover.id)).id, third.id)

    await deleteDeskPetGeneration(userId, third.id)
    await nextDay()
    await renew()
    assert.equal((await deskPetCapabilities(userId)).generated, 3)
    await assert.rejects(createDeskPetGeneration(userId, petId), { status: 409, message: /名额已用完/ })
    assert.equal(provider.mock.callCount() - start, 10)
  })

  await t.test('expiry during the anchor request stops both action calls and an expired queued job', async () => {
    const first = await fixture('cat'), second = await fixture('cat')
    const start = provider.mock.callCount()
    let secondId = ''
    beforeResponse = async () => {
      if (secondId) return
      secondId = (await createDeskPetGeneration(second.userId, second.petId)).id
      await db.execute('UPDATE users SET created_at=UTC_TIMESTAMP(3)-INTERVAL 2 YEAR WHERE id IN (?,?)',
        [first.userId, second.userId])
    }
    const job = await createDeskPetGeneration(first.userId, first.petId)
    await processQueue()
    assert.equal(provider.mock.callCount() - start, 1)
    for (const [owner, id] of [[first.userId, job.id], [second.userId, secondId]]) {
      const failed = await getDeskPetGeneration(owner, id)
      assert.equal(failed.status, 'failed')
      assert.match(failed.error ?? '', /会员|试用/)
      assert.equal((await deskPetCapabilities(owner)).generated, 0)
      assert.deepEqual(await rows("SELECT id FROM assets WHERE user_id=? AND kind='sprite'", [owner]), [])
    }
  })
})
