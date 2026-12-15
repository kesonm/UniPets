import assert from 'node:assert/strict'
import test from 'node:test'
import { changedRules, enabledLabels, permissionRows, validPriority } from '../store-permissions.ts'
import { qualificationIds, institutionTypes } from '../../../shared/institutions.mjs'

const config = {
  version: 'original',
  types: qualificationIds.map(id => ({ id, label: institutionTypes[id] })),
  actions: [
    { id: 'nearby', label: '门店服务', section: '门店服务' },
    { id: 'clinic', label: '诊疗服务', section: '医疗照护' },
  ],
  rules: [
    { type: 'petClinic', action: 'clinic', enabled: true, priority: 2 },
    { type: 'serviceAgency', action: 'nearby', enabled: true, priority: 1 },
    { type: 'petStore', action: 'nearby', enabled: false, priority: 1 },
  ],
}

test('builds one column per qualification and leaves restricted combinations unavailable', () => {
  const rows = permissionRows(config)
  assert.deepEqual(rows.map(row => row.id), ['nearby', 'clinic'])
  for (const row of rows) assert.deepEqual(row.cells.map(cell => cell.type), qualificationIds)
  assert.equal(rows[0].cells.find(cell => cell.type === 'petStore').draft.enabled, false)
  assert.equal(rows[1].cells.find(cell => cell.type === 'petStore').draft, undefined)
  assert.equal(rows[1].cells.find(cell => cell.type === 'petClinic').draft.enabled, true)
})

test('submits only changed combinations and keeps the loaded version and rules intact', () => {
  const initial = structuredClone(config)
  const rows = permissionRows(config)
  const service = rows[0].cells.find(cell => cell.type === 'petStore').draft
  const clinic = rows[1].cells.find(cell => cell.type === 'petClinic').draft
  assert.deepEqual(changedRules(rows), [])
  service.enabled = true
  clinic.priority = 1
  assert.deepEqual(changedRules(rows), [
    { type: 'petStore', action: 'nearby', enabled: true, priority: 1 },
    { type: 'petClinic', action: 'clinic', enabled: true, priority: 1 },
  ])
  service.enabled = false
  assert.deepEqual(changedRules(rows), [clinic])
  clinic.priority = 2
  assert.deepEqual(changedRules(rows), [])
  assert.deepEqual(config, initial)
})

test('accepts only integer priorities from 1 to 99', () => {
  for (const priority of [1, 2, 99]) assert.equal(validPriority(priority), true)
  for (const priority of [0, -1, 1.2, 100, NaN, '', null]) assert.equal(validPriority(priority), false)
})

test('review details show only actions currently enabled for the requested type', () => {
  assert.deepEqual(enabledLabels(config, 'petStore'), [])
  assert.deepEqual(enabledLabels(config, 'petClinic'), ['诊疗服务'])
  assert.deepEqual(enabledLabels(config, 'serviceAgency'), ['门店服务'])
})
