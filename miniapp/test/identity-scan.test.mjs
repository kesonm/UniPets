import assert from 'node:assert/strict'
import { test } from 'node:test'
import { identifiableSpecies, petScanMode } from '../src/lib/pet-identity.ts'
import { runScan } from '../src/pkg-identity/scan/session.ts'

const scans = '/pets/identity/scans'
const session = scans + '/scan1'
const pet = { id: 'p1', name: '团子', identityNumber: '001', species: 'dog' }
const verify = { mode: 'verify', petId: pet.id, species: pet.species }

test('只允许已完成多张照片登记的同账号猫狗参与识别，旧证先补录', () => {
  const models = { species: ['dog', 'cat'], scanVersion: 2, legacyPetIds: ['old'] }
  const old = { ...pet, id: 'old', species: 'cat' }
  const fresh = { ...pet, id: 'new', species: 'cat', identityNumber: null }
  assert.equal(petScanMode(old, models), 'upgrade')
  assert.equal(petScanMode(fresh, models), 'enroll')
  assert.equal(petScanMode(pet, models), 'verify')
  assert.equal(petScanMode(pet, { species: ['dog'] }), undefined)
  assert.equal(petScanMode({ ...pet, species: 'other' }, models), undefined)
  assert.deepEqual(identifiableSpecies([old, fresh, pet], models), ['dog'])
  assert.deepEqual(identifiableSpecies([old, fresh, pet], { ...models, legacyPetIds: [] }), ['dog', 'cat'])
})

function scenario({ requiredFrames = 2, frame, finish, expiresAt } = {}) {
  const calls = []
  const updates = []
  let photos = 0
  let uploading = false
  const scanner = {
    current: () => true,
    sameOwner: () => true,
    pause: async () => {},
    progress: value => updates.push(value),
    capture: async () => {
      assert(!uploading, '不能在上一帧上传期间继续拍摄')
      return 'data:image/jpeg;base64,photo' + ++photos
    },
    request: async (path, method, data) => {
      calls.push([path, method, data])
      if (path === scans) return { scanId: 'scan1', requiredFrames, expiresAt: expiresAt ?? new Date(Date.now() + 300000).toISOString() }
      if (path === session && method === 'DELETE') return
      if (path === session + '/finish') return finish ? finish() : { status: 'verified', pet }
      assert.equal(path, session + '/frames')
      assert.equal(method, 'POST')
      assert.deepEqual(data, { nosePrintImage: 'data:image/jpeg;base64,photo' + photos })
      assert(!uploading)
      uploading = true
      await Promise.resolve()
      const result = frame ? frame(photos) : { accepted: photos, ready: photos === requiredFrames }
      uploading = false
      return { requiredFrames, ...result }
    },
  }
  return { scanner, calls, updates }
}

test('按服务端进度逐张采集，保留质量反馈，收齐后仅提交一次', async () => {
  const { calls, scanner, updates } = scenario({
    requiredFrames: 5,
    frame: n => n === 1 ? { accepted: 0, ready: false, feedback: '请靠近' } : { accepted: n - 1, ready: n === 6 },
    finish: () => ({ status: 'enrolled', pet }),
  })
  const input = { ...verify, mode: 'enroll' }
  assert.equal((await runScan(input, scanner)).status, 'enrolled')
  assert.deepEqual(calls[0], [scans, 'POST', input])
  assert.deepEqual(calls.at(-1), [session + '/finish', 'POST', {}])
  assert.equal(calls.length, 8)
  assert.deepEqual(updates.filter(u => u.phase === 'aim').map(u => u.accepted), [0, 0, 1, 2, 3, 4])
  assert.equal(updates[2].feedback, '请靠近')
})

test('查找身份时不传宠物编号，非成功结果不展示候选档案', async () => {
  for (const status of ['no_match', 'ambiguous', 'duplicate', 'recapture']) {
    const { scanner, calls } = scenario({ finish: () => ({ status, pet, message: '提示' }) })
    const result = await runScan({ mode: 'identify', species: 'cat' }, scanner)
    assert.deepEqual(calls[0], [scans, 'POST', { mode: 'identify', species: 'cat' }])
    assert.deepEqual(result, { status, message: '提示' })
  }
})

test('取消后即使创建或上传请求才返回，也只清理当前扫描', async () => {
  for (const step of ['start', 'frame']) {
    let current = true
    const { scanner, calls } = scenario({ frame: () => {
      current = false
      return { accepted: 2, ready: true }
    } })
    scanner.current = () => current
    const pending = runScan(verify, scanner)
    if (step === 'start') current = false
    assert.equal(await pending, undefined)
    assert.equal(calls.length, step === 'start' ? 2 : 3)
    assert.deepEqual(calls.at(-1), [session, 'DELETE', {}])
  }
})

test('拍照或最终比对期间切换账号，不向新账号上传、清理或显示旧结果', async () => {
  for (const step of ['photo', 'finish']) {
    let same = true
    const { scanner, calls } = scenario({ finish: () => {
      same = false
      return { status: 'verified', pet }
    } })
    scanner.sameOwner = () => same
    if (step === 'photo') scanner.capture = async () => { same = false; return 'old-photo' }
    assert.equal(await runScan(verify, scanner), undefined)
    assert.equal(calls.length, step === 'photo' ? 1 : 4)
  }
})

test('过期或连续 24 次照片不合格后释放会话，拒绝与所选宠物不符的核验结果', async () => {
  const expired = scenario({ expiresAt: new Date(0).toISOString() })
  await assert.rejects(runScan(verify, expired.scanner), /超时/)
  assert.equal(expired.calls.length, 2)
  const retry = scenario({ frame: () => ({ accepted: 0, ready: false, feedback: '光线过暗' }) })
  await assert.rejects(runScan(verify, retry.scanner), /光线过暗/)
  assert.equal(retry.calls.length, 26)
  assert.deepEqual(retry.calls.at(-1), [session, 'DELETE', {}])
  const wrong = scenario({ finish: () => ({ status: 'verified', pet: { ...pet, id: 'p2' } }) })
  await assert.rejects(runScan(verify, wrong.scanner), /无法确认/)
})
