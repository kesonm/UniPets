import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import { qualificationIds } from '../../shared/institutions.mjs'
import { storeSectionsOrder } from '../../shared/storefront.mjs'
import { basicActions, businessActions, initialPermissions } from '../../server/src/publication-policy.ts'
import { canPublish, identityOptions, matchesSubtype, publicationRoute, storePublicationOptions } from '../src/lib/qualification-home.ts'
import { usePublicationKey } from '../src/lib/publication-key.ts'
import { publicationChannels } from '../src/lib/publication-channels.ts'
import { legacyPageUrl, pagePath } from '../src/lib/routes.ts'

const manifest = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'))
const paths = new Set([
  ...manifest.pages.map(page => '/' + page.path),
  ...manifest.subPackages.flatMap(pkg => pkg.pages.map(page => '/' + pkg.root + '/' + page.path)),
])
const store = { storeId: 'shop-1', storeName: '测试门店', enabled: true }
const actions = [...basicActions, ...businessActions.map(action => action.id)]

const combinationCount = 2 ** qualificationIds.length
test(`All ${combinationCount} qualification combinations produce one authorized editor per action`, () => {
  for (let mask = 0; mask < combinationCount; ++mask) {
    const types = qualificationIds.filter((_, i) => mask & (1 << i))
    const permissions = [...basicActions, ...initialPermissions.filter(cell => cell.enabled && types.includes(cell.type)).map(cell => cell.action)]
    const publisher = { ...store, permissions }
    const allowed = new Set(permissions)
    const options = storePublicationOptions(publisher)
    assert.equal(canPublish(publisher, 'place'), types.includes('petLogistics'), types.join())
    assert.equal(canPublish(publisher, 'nearby'), types.includes('serviceAgency'), types.join())
    assert.equal(options.length, allowed.size, types.join())
    assert.deepEqual(new Set(options.map(option => option.action)), allowed)
    assert.deepEqual(options, storePublicationOptions({ ...publisher, permissions: [...permissions].reverse() }))
    for (const option of options) {
      assert.ok(option.label)
      assert.ok(basicActions.includes(option.action) ? option.section === 'content' : storeSectionsOrder.includes(option.section))
    }
    for (const action of actions) {
      const route = publicationRoute(publisher, action)
      if (!allowed.has(action)) {
        assert.equal(route, undefined)
        continue
      }
      assert.ok(paths.has(pagePath(route.page)), route.page)
      assert.equal(route.params.storeId, store.storeId)
      assert.ok(!('qualificationId' in route.params || 'id' in route.params))
      if (route.page === 'institution-publish') assert.equal(route.params.type, action)
    }
    for (const channel of Object.values(publicationChannels)) {
      const ids = channel.types.map(t => t.id).filter(id => canPublish(publisher, id))
      assert.equal(ids.length, new Set(ids).size)
      assert.deepEqual(ids, channel.types.map(t => t.id).filter(id => allowed.has(id)))
    }
  }
})

test('A changed combination of permissions immediately changes all matching routes', () => {
  const publisher = { ...store, permissions: ['nearby', 'ownerTask', 'ownerTask', 'newUnknownAction'] }
  assert.deepEqual(storePublicationOptions(publisher).map(item => item.action), ['nearby', 'ownerTask'])
  assert.equal(publicationRoute(publisher, 'newUnknownAction'), undefined)
  assert.equal(publicationRoute(publisher, 'petTask'), undefined)
  assert.deepEqual(publicationRoute(publisher, 'ownerTask', 'novice').params, { storeId: store.storeId, track: 'owner', stage: 'novice' })
  assert.equal(publicationRoute(publisher, 'nearby', undefined, 'grooming').params.category, 'grooming')
  publisher.permissions = ['petTask', 'goods', 'offlineActivity', 'job']
  assert.equal(publicationRoute(publisher, 'petTask').params.track, 'pet')
  assert.equal(publicationRoute(publisher, 'ownerTask'), undefined)
  assert.equal(publicationRoute(publisher, 'goods').page, 'store-product')
  assert.equal(publicationRoute(publisher, 'job').page, 'store-jobs')
  assert.equal(publicationRoute(publisher, 'offlineActivity').page, 'activity-edit')
  assert.equal(storePublicationOptions(publisher).find(o => o.action === 'petTask').section, 'education')
})

test('An absent or disabled store cannot publish and personal identity remains available', () => {
  const publisher = { ...store, permissions: actions }
  for (const missing of [undefined, { ...publisher, enabled: false }, { ...publisher, storeId: null }]) {
    assert.deepEqual(storePublicationOptions(missing), [])
    for (const action of actions) assert.equal(publicationRoute(missing, action), undefined)
    for (const action of basicActions) assert.deepEqual(identityOptions(missing, action), [{ id: '', label: '个人发布' }])
  }
  for (const action of basicActions) {
    assert.deepEqual(identityOptions(publisher, action, store.storeId).map(option => option.id), ['', store.storeId])
    assert.throws(() => identityOptions(publisher, action, 'different-store'))
    assert.throws(() => identityOptions({ ...store, permissions: [] }, action, store.storeId))
  }
})

test('Storefront filters never send visitors to an unrelated editor', () => {
  const options = storePublicationOptions({ ...store, permissions: actions })
  const results = (section, subtype) => options.filter(o => o.section === section && matchesSubtype(o, subtype)).map(o => o.action)
  assert.deepEqual(results('content', 'social'), ['post'])
  assert.deepEqual(results('content', 'article'), ['story'])
  assert.deepEqual(results('content', 'video'), ['video'])
  assert.deepEqual(results('medical', 'clinic'), ['clinic'])
  assert.deepEqual(results('education', 'ownerTask'), ['ownerTask'])
  assert.deepEqual(results('jobs', 'part-time'), ['job'])
  assert.deepEqual(results('goods', 'toys'), ['goods'])
  assert.deepEqual(results('services', 'grooming'), ['nearby'])
  assert.deepEqual(results('logistics', 'place'), ['place'])
  assert.deepEqual(results('travel', 'place'), [])
  assert.deepEqual(results('charity', 'not-a-template'), [])
})

test('A retry reuses its request key and a form change generates a new one', () => {
  const form = reactive({ storeId: store.storeId, steps: [{ title: '初级' }] })
  const key = usePublicationKey(() => form)
  const first = key()
  assert.match(first, /^[a-zA-Z0-9-]{16,64}$/)
  assert.equal(key(), first)
  form.steps[0].title = '进阶'
  const next = key()
  assert.notEqual(next, first)
  assert.equal(next, key())
  form.storeId = 'shop-2'
  assert.notEqual(key(), next)
})

test('Old channel shares and job drafts still land in their moved pages', () => {
  for (const page of ['activity-detail', 'education-task', 'jobs', 'store-jobs']) {
    const url = legacyPageUrl('/pages/' + page + '/index', { storeId: 's-1', id: 'a&b', draftId: 'd-1' })
    assert.equal(url, pagePath(page) + '?storeId=s-1&id=a%26b&draftId=d-1')
    assert.ok(paths.has(pagePath(page)))
  }
})
