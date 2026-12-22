import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as vue from 'vue'
import * as catalog from '../../shared/desk-pets.mjs'

const source = readFileSync(new URL('../src/lib/desk-pet.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
})
const petId = '00000000-0000-4000-8000-000000000001'
const customId = catalog.customDeskPetId(petId)
const ragdoll = 'system-ragdoll-cat'
const serverTime = Date.parse('2026-01-01T00:00:00.000Z')
const settingsPath = '/desktop/miniapp'
const flush = () => new Promise(resolve => setImmediate(resolve))

function membership(status, lifetime = 60_000, elapsed = 0) {
  return {
    status,
    active: status !== 'expired',
    expiresAt: new Date(serverTime + lifetime).toISOString(),
    trialEndsAt: new Date(serverTime + (status === 'paid' ? -1000 : lifetime)).toISOString(),
    paidUntil: status === 'paid' ? new Date(serverTime + lifetime).toISOString() : null,
    serverTime: new Date(serverTime + elapsed).toISOString(),
  }
}

function setup(t, initialMembership) {
  // The device clock is years behind the server. Only elapsed time is meaningful.
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const storage = new Map([['petcloud.wx.deskpet.state.v1.a', { petId: customId, enabled: false }]])
  const calls = []
  const user = vue.ref({ id: 'a' })
  const model = {
    settings: { petId: customId, enabled: true },
    capabilities: { generate: true, generationLimit: 3, generated: 1, dailyLimit: 2, membership: initialMembership },
    used: 0,
    requests: [],
    downloads: [],
  }
  const client = {
    user,
    async api(path, method = 'GET', data) {
      calls.push({ path, method, data })
      if (model.requests.length) return model.requests.shift()()
      if (path === settingsPath) {
        if (method === 'PUT') Object.assign(model.settings, data)
        return { deskPet: { ...model.settings }, capabilities: { ...model.capabilities } }
      }
      if (path === settingsPath + '/pets') {
        return { pets: [], capabilities: { ...model.capabilities, used: model.used } }
      }
      if (path === settingsPath + '/pet/' + petId) {
        return { deskPet: { petId, generationId: 'job', name: '球球', species: 'dog', actions: [{ key: 'breathe', assetId: 'sprite' }] } }
      }
      if (method === 'POST' && path === settingsPath + '/generations') return { generation: { status: 'queued' } }
      if (method === 'DELETE' && path === settingsPath + '/generations/job') return { ok: true }
      assert.fail('unexpected request ' + path)
    },
    async downloadAsset(assetId) {
      model.downloads.push(assetId)
      return model.download ? model.download() : 'wxfile://' + assetId
    },
  }
  const exports = {}
  runInNewContext(outputText, {
    exports, Date, setTimeout, clearTimeout,
    uni: { getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value) },
    require: name => ({ vue, './client': client, '../../../shared/desk-pets.mjs': catalog })[name],
  })
  return { desk: exports, model, user, calls }
}

function assertDefault(desk) {
  assert.equal(desk.deskPetId.value, catalog.defaultDeskPetId)
  assert.equal(desk.currentDeskPet.value, catalog.getSystemDeskPet(catalog.defaultDeskPetId))
  assert.deepEqual(desk.currentDeskPet.value.actions.map(a => a.key), ['breathe', 'lick_paw'])
  assert.equal(desk.deskPetCatalog.value.length, 1)
  assert.equal(desk.canUseCustomDeskPet.value, false)
  assert.equal(desk.canGenerateDeskPet.value, false)
}

test('缓存只能恢复悬浮开关，离线、旧接口及失效授权都不读取自定义动作', async t => {
  const { desk, model, calls } = setup(t)
  assertDefault(desk)
  assert.equal(desk.deskPetEnabled.value, false)
  model.requests.push(() => { throw new Error('offline') })
  await desk.syncDeskPet()
  assertDefault(desk)
  for (const info of [
    undefined,
    membership('expired'),
    membership('trial', 0),
    { ...membership('paid'), expiresAt: null },
    { ...membership('trial'), serverTime: 'invalid' },
    { ...membership('paid'), active: false },
  ]) {
    model.capabilities.membership = info
    await desk.syncDeskPet()
    assertDefault(desk)
    await assert.rejects(desk.startDeskPetGeneration(petId), /会员/)
    for (const petId of [customId, ragdoll]) await assert.rejects(desk.saveDeskPet({ petId }), /会员/)
  }
  assert.ok(calls.every(call => call.path === settingsPath && call.method === 'GET'))
  assert.equal(model.downloads.length, 0)
})

for (const status of ['trial', 'paid']) {
  test(status + ' 可生成和切换，到期即时回退，续费后恢复且不重复生成', async t => {
    const { desk, model, calls } = setup(t, membership(status, 1000))
    await desk.syncDeskPet()
    await flush()
    assert.equal(desk.currentDeskPet.value.id, customId)
    assert.equal(desk.deskPetCatalog.value.length, 2)
    assert.equal((await desk.startDeskPetGeneration(petId)).status, 'queued')
    await desk.saveDeskPet({ petId: ragdoll })
    assert.equal(desk.currentDeskPet.value.id, ragdoll)
    await desk.saveDeskPet({ petId: customId })
    await flush()
    assert.equal(model.downloads.length, 1)
    t.mock.timers.tick(999)
    assert.equal(desk.currentDeskPet.value.id, customId)
    t.mock.timers.tick(1)
    assertDefault(desk)
    assert.equal(desk.deskPetMembership.value.status, 'expired')
    await assert.rejects(desk.startDeskPetGeneration(petId), /会员/)
    model.capabilities.membership = membership('expired', 1000, 1000)
    await desk.saveDeskPet({ enabled: false })
    assert.deepEqual(calls.at(-1).data, { enabled: false })
    assert.equal(model.settings.petId, customId)
    assertDefault(desk)
    model.capabilities.membership = membership('paid', 86_400_000, 1001)
    await desk.syncDeskPet()
    await flush()
    assert.equal(desk.deskPetEnabled.value, false)
    assert.equal(desk.currentDeskPet.value.id, customId)
    assert.equal(model.downloads.length, 2)
    assert.equal(calls.filter(call => call.method === 'POST').length, 1)
  })
}

test('生图停服、24 小时次数用尽只限制新生成，已有桌宠仍可使用', async t => {
  const { desk, model, calls } = setup(t, membership('paid'))
  model.capabilities.generate = false
  await desk.syncDeskPet()
  await flush()
  assert.equal(desk.currentDeskPet.value.id, customId)
  await assert.rejects(desk.startDeskPetGeneration(petId), /暂不可用/)
  model.capabilities.generate = true
  model.used = 2
  await desk.listDeskPetProfiles()
  await desk.saveDeskPet({ petId: ragdoll })
  assert.equal(desk.deskPetDailyRemaining.value, 0)
  await assert.rejects(desk.startDeskPetGeneration(petId), /次数/)
  await desk.saveDeskPet({ petId: customId })
  await flush()
  assert.equal(desk.currentDeskPet.value.id, customId)
  assert.equal(calls.some(call => call.method === 'POST'), false)
})

test('切到后台或断网立即清空，重新进入时须等待服务端确认', async t => {
  const { desk, model } = setup(t, membership('paid'))
  await desk.syncDeskPet()
  await flush()
  assert.equal(desk.currentDeskPet.value.id, customId)
  desk.suspendDeskPet()
  assertDefault(desk)
  const waiting = Promise.withResolvers()
  model.requests.push(() => waiting.promise)
  const pending = desk.syncDeskPet()
  assertDefault(desk)
  waiting.resolve({ deskPet: model.settings, capabilities: { ...model.capabilities, membership: membership('expired') } })
  await pending
  assertDefault(desk)
  assert.equal(model.downloads.length, 1)
})

test('账号切换、退出后，旧列表、选择和动作下载不能恢复旧账号授权', async t => {
  const { desk, model, user } = setup(t, membership('trial'))
  const download = Promise.withResolvers()
  model.download = () => download.promise
  await desk.syncDeskPet()
  await flush()
  assert.equal(model.downloads.length, 1)
  const list = Promise.withResolvers()
  const save = Promise.withResolvers()
  model.requests.push(() => list.promise, () => save.promise)
  const pendingList = desk.listDeskPetProfiles()
  const pendingSave = desk.saveDeskPet({ petId: ragdoll })
  const previous = model.capabilities
  model.capabilities = { ...previous, membership: membership('expired') }
  user.value = { id: 'b' }
  assertDefault(desk)
  await flush()
  list.resolve({ pets: [], capabilities: previous })
  save.resolve({ deskPet: { petId: ragdoll, enabled: true }, capabilities: previous })
  download.resolve('wxfile://old')
  await assert.rejects(pendingList, /更新/)
  await assert.rejects(pendingSave, /更新/)
  await flush()
  assertDefault(desk)
  user.value = null
  assertDefault(desk)
})

test('新列表已告知到期，迟到的设置响应不能恢复旧授权', async t => {
  const { desk, model } = setup(t, membership('trial'))
  const delayed = Promise.withResolvers()
  model.requests.push(() => delayed.promise)
  const pending = desk.syncDeskPet()
  const older = model.capabilities
  model.capabilities = { ...older, membership: membership('expired', 100, 101) }
  await desk.listDeskPetProfiles()
  delayed.resolve({ deskPet: model.settings, capabilities: older })
  await pending
  assertDefault(desk)
  assert.equal(model.downloads.length, 0)
})

test('三个月试用分段计时，临近到期的慢响应不能延长权限', async t => {
  const period = 90 * 86_400_000
  const { desk, model } = setup(t, membership('trial', period))
  model.settings.petId = ragdoll
  await desk.syncDeskPet()
  for (let i = 0; i < 89; i++) t.mock.timers.tick(86_400_000)
  t.mock.timers.tick(86_400_000 - 1)
  assert.equal(desk.currentDeskPet.value.id, ragdoll)
  const delayed = Promise.withResolvers()
  model.requests.push(() => delayed.promise)
  const pending = desk.syncDeskPet()
  t.mock.timers.tick(1)
  assertDefault(desk)
  delayed.resolve({ deskPet: model.settings, capabilities: { ...model.capabilities, membership: membership('trial', period, period - 1) } })
  await pending
  assertDefault(desk)
})

test('试用期内提前续费，试用结束时连续切换为付费会员，仅在付费期结束时回退', async t => {
  const paidUntil = new Date(serverTime + 2000).toISOString()
  const { desk } = setup(t, { ...membership('trial', 1000), expiresAt: paidUntil, paidUntil })
  await desk.syncDeskPet()
  await flush()
  assert.equal(desk.deskPetMembership.value.status, 'trial')
  t.mock.timers.tick(1000)
  assert.equal(desk.deskPetMembership.value.status, 'paid')
  assert.equal(desk.currentDeskPet.value.id, customId)
  assert.equal(desk.canGenerateDeskPet.value, true)
  t.mock.timers.tick(1000)
  assertDefault(desk)
})

test('动作下载期间到期，旧下载不能继续显示或供续费后直接使用', async t => {
  const { desk, model } = setup(t, membership('paid', 1000))
  const download = Promise.withResolvers()
  model.download = () => download.promise
  await desk.syncDeskPet()
  await flush()
  assert.equal(model.downloads.length, 1)
  t.mock.timers.tick(1000)
  download.resolve('wxfile://expired')
  await flush()
  assertDefault(desk)
  model.download = null
  model.capabilities.membership = membership('paid', 60_000, 1001)
  await desk.syncDeskPet()
  await flush()
  assert.equal(desk.currentDeskPet.value.actions[0].sheet, 'wxfile://sprite')
  assert.equal(model.downloads.length, 2)
})

test('同时获取设置和用量，旧列表仅补充用量，不覆盖更新的会员状态', async t => {
  const { desk, model } = setup(t, membership('paid', 60_000, 1000))
  const delayed = Promise.withResolvers()
  model.requests.push(() => delayed.promise)
  const pending = desk.listDeskPetProfiles()
  await desk.syncDeskPet()
  delayed.resolve({ pets: [], capabilities: { ...model.capabilities, membership: membership('trial'), used: 2 } })
  await pending
  assert.equal(desk.deskPetMembership.value.status, 'paid')
  assert.equal(desk.deskPetDailyRemaining.value, 0)
  assert.equal(desk.canGenerateDeskPet.value, false)
})

test('过期或会员信息未知时，仍可主动清理已生成的桌宠', async t => {
  const { desk, model, calls } = setup(t, membership('expired'))
  for (const info of [membership('expired'), undefined]) {
    model.capabilities.membership = info
    await desk.listDeskPetProfiles()
    assertDefault(desk)
    await desk.deleteDeskPetGeneration('job')
    assert.equal(calls.at(-1).method, 'DELETE')
    assert.equal(calls.at(-1).path, settingsPath + '/generations/job')
  }
})

test('试用期已生成 3 个时优先提示总名额用完，删除、续费后仍可切换已保留的桌宠', async t => {
  const { desk, model, calls } = setup(t, membership('trial', 1000))
  model.capabilities.generated = 3
  model.capabilities.generate = false
  model.used = 2
  await desk.syncDeskPet()
  await desk.listDeskPetProfiles()
  await flush()
  assert.equal(desk.deskPetSlots.value, 0)
  assert.equal(desk.deskPetDailyRemaining.value, 0)
  assert.equal(desk.currentDeskPet.value.id, customId)
  assert.match(desk.generationBlockedReason.value, /名额已用完/)
  assert.doesNotMatch(desk.generationBlockedReason.value, /服务|次数/)
  await assert.rejects(desk.startDeskPetGeneration(petId), /名额已用完/)
  await desk.deleteDeskPetGeneration('job')
  await desk.listDeskPetProfiles()
  assert.equal(desk.deskPetSlots.value, 0)
  t.mock.timers.tick(1000)
  assertDefault(desk)
  model.capabilities.membership = membership('paid', 172_800_000, 86_400_000)
  model.used = 0
  await desk.listDeskPetProfiles()
  assert.equal(desk.deskPetDailyRemaining.value, 2)
  assert.equal(desk.deskPetSlots.value, 0)
  await assert.rejects(desk.startDeskPetGeneration(petId), /名额已用完/)
  await desk.saveDeskPet({ petId: customId })
  await flush()
  assert.equal(desk.currentDeskPet.value.id, customId)
  assert.equal(calls.some(call => call.method === 'POST'), false)
})

test('失败只占用滚动 24 小时次数，提交次数恢复后还可使用最后一个名额', async t => {
  const { desk, model } = setup(t, membership('paid'))
  model.capabilities.generated = 2
  model.used = 1
  await desk.listDeskPetProfiles()
  assert.equal(desk.deskPetSlots.value, 1)
  model.requests.push(() => ({ generation: { status: 'failed' } }))
  assert.equal((await desk.startDeskPetGeneration(petId)).status, 'failed')
  model.used = 2
  await desk.listDeskPetProfiles()
  assert.equal(desk.deskPetSlots.value, 1)
  await assert.rejects(desk.startDeskPetGeneration(petId), /24 小时/)
  model.used = 1
  await desk.listDeskPetProfiles()
  assert.equal(desk.generationBlockedReason.value, '')
  assert.equal((await desk.startDeskPetGeneration(petId)).status, 'queued')
  model.capabilities.generated = 3
  await desk.listDeskPetProfiles()
  assert.equal(desk.canGenerateDeskPet.value, false)
  assert.equal(desk.canUseCustomDeskPet.value, true)
})

test('服务端未返回有效名额时暂缓创建，已有桌宠仍可使用', async t => {
  const { desk, model } = setup(t, membership('trial'))
  delete model.capabilities.generated
  await desk.syncDeskPet()
  await flush()
  assert.equal(desk.deskPetSlots.value, undefined)
  await assert.rejects(desk.startDeskPetGeneration(petId), /刷新/)
  assert.equal(desk.currentDeskPet.value.id, customId)
})
