import assert from 'node:assert/strict'
import test from 'node:test'
import {
  findTransportCity, matchingTransportRoutes, searchTransportCities, transportCityGroups, transportRouteFor, transportVenue,
} from '../../src/h5/transport-routes.ts'

const base = { module: 'travel' as const, category: 'places', title: '宠物托运', venue: '南昌 → 上海 · 空调专车直达' }

test('matches origin and destination independently, even when the title mentions both cities', () => {
  const items = [
    { ...base, id: 1, title: '上海站公告：南昌出发的班次' },
    { ...base, id: 2, venue: '上海 → 北京 · 宠物托运专线' },
    { ...base, id: 3, venue: '南昌市至北京市 · 航空专线' },
  ]
  const ids = (from: string, to: string) => matchingTransportRoutes(items, from, to).map(entry => entry.item.id)
  assert.deepEqual(ids(' 南昌市 ', '上海市'), [1])
  assert.deepEqual(ids('上海', '南昌'), [])
  assert.deepEqual(ids('南昌', ''), [1, 3])
  assert.deepEqual(ids('', '北京'), [2, 3])
  assert.deepEqual(ids('', ''), [1, 2, 3])
})

test('uses the published itinerary and excludes landmarks and outing posts', () => {
  assert.equal(transportRouteFor({ ...base, title: '南昌 → 上海', venue: '宠物友好公园' }), null)
  assert.equal(transportRouteFor({ ...base, title: '周末散步', venue: '公园 → 咖啡馆' }), null)
  assert.equal(transportRouteFor({ ...base, category: 'packages' }), null)
  assert.equal(transportRouteFor({ ...base, venue: '南昌 → 上海 → 北京' }), null)
  assert.deepEqual(transportRouteFor(base), { from: '南昌', to: '上海', mode: '空调专车直达' })
})

test('new freight posts round-trip through the catalog and require two distinct endpoints', () => {
  const venue = transportVenue(' 广州 ', '成都')
  assert.deepEqual(transportRouteFor({ ...base, title: '周五班次', venue }),
    { from: '广州', to: '成都', mode: '宠物托运专线' })
  assert.equal(transportVenue('', '成都'), null)
  assert.equal(transportVenue('成都', '成都市'), null)
  assert.equal(transportVenue('广州 → 深圳', '成都'), null)
})

test('the city picker searches across provinces and returns city-level choices only', () => {
  assert.deepEqual(searchTransportCities(' 南昌 ').map(city => [city.label, city.province]), [['南昌市', '江西省']])
  const coastal = searchTransportCities('海').map(city => city.label)
  assert.ok(coastal.includes('上海市') && coastal.includes('海口市'))
  assert.equal(searchTransportCities('吉林')[0].label, '吉林市')
  assert.deepEqual(searchTransportCities('红谷滩区'), [])
  assert.equal(findTransportCity('江西省'), undefined)
  assert.equal(findTransportCity('台湾省'), undefined)
  assert.equal(findTransportCity('臺北')?.provinceId, '710000')
  assert.equal(findTransportCity('香港')?.id, '810000')
  assert.ok(transportCityGroups.every(group => group.cities.length > 0))
})

test('selecting a city matches stored city names without confusing a province with that city', () => {
  const items = [
    { ...base, id: 'changchun', venue: '吉林省长春市 → 北京市 · 城际专车' },
    { ...base, id: 'jilin', venue: '吉林 → 北京 · 城际专车' },
  ]
  assert.deepEqual(matchingTransportRoutes(items, '吉林市', '北京市').map(entry => entry.item.id), ['jilin'])
  assert.deepEqual(matchingTransportRoutes(items, '长春市').map(entry => entry.item.id), ['changchun'])
})
