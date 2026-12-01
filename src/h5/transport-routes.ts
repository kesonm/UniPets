import type { Listing } from './business'
import { serviceRegions } from '../../shared/h5-service-regions.mjs'

type RouteListing = Pick<Listing, 'module' | 'category' | 'venue' | 'title'>

export interface RouteEndpoints {
  from: string
  to: string
}

function compactName(value: string) {
  return value.replace(/\s+/g, '').replace(/臺/g, '台').toLowerCase()
}

function cityKey(value: string) {
  return compactName(value).replace(/特别行政区$/, '').replace(/^(.+)市$/, '$1')
}

// The shared directory groups Taiwan at province level. City names: https://www.president.gov.tw/Page/106
const taiwanCities = ['台北市', '新北市', '桃园市', '台中市', '台南市', '高雄市', '基隆市', '新竹市', '嘉义市']
export const transportCityGroups = serviceRegions.map(region => {
  let cities = region.cities
  if (!cities.length) {
    cities = region.id === '710000'
      ? taiwanCities.map(label => ({ id: label, label }))
      : [region] // Municipalities, Hong Kong and Macao are directly selectable.
  }
  return {
    id: region.id, label: region.label,
    cities: cities.map(({ id, label }) => ({ id, label, provinceId: region.id, province: region.label })),
  }
})

const cities = transportCityGroups.flatMap(group => group.cities)
type TransportCity = (typeof cities)[number]
const cityByName = new Map<string, TransportCity>()
for (const city of cities) {
  cityByName.set(cityKey(city.label), city)
  cityByName.set(cityKey(city.province + city.label), city)
}

export function findTransportCity(name: string) {
  return cityByName.get(cityKey(name))
}

export function searchTransportCities(query: string) {
  const term = compactName(query)
  if (!term) return []
  const exact = findTransportCity(term)
  const matches = cities.filter(city => city !== exact && (city.province + city.label).includes(term))
  return exact ? [exact, ...matches] : matches
}

function validCity(value: string) {
  return !!value && value.length <= 32 && !/[·→<>\r\n]/.test(value)
}

function validPair(from: string, to: string) {
  return validCity(from) && validCity(to) && cityKey(from) !== cityKey(to)
}

// The catalog stores the itinerary in venue, e.g. 南昌 → 上海 · 空调专车直达.
export function transportVenue(origin: string, destination: string) {
  const from = origin.trim()
  const to = destination.trim()
  return validPair(from, to) ? `${from} → ${to} · 宠物托运专线` : null
}

export function transportRouteFor(item: RouteListing) {
  if (item.module !== 'travel' || item.category !== 'places' || !item.venue) return null
  const [itinerary, ...details] = item.venue.split('·')
  const mode = details.join('·').trim()
  const freight = /托运|专线|专车|航空|陆运|铁路|高铁|货运/.test(mode + ' ' + item.title)
  const arrow = /→|->/.test(itinerary)
  const cities = itinerary.split(arrow ? /→|->/ : /至|到/).map(city => city.trim())
  if (cities.length !== 2 || !validPair(cities[0], cities[1])) return null
  if ((!arrow || !freight) && !cities.every(city => findTransportCity(city))) return null
  return { from: cities[0], to: cities[1], mode: mode || '宠物托运专线' }
}

export function matchingTransportRoutes<T extends RouteListing>(items: T[], origin = '', destination = '') {
  function endpointMatches(query: string) {
    const selected = findTransportCity(query)
    const term = cityKey(query)
    return (endpoint: string) => selected
      ? findTransportCity(endpoint)?.id === selected.id
      : cityKey(endpoint).includes(term)
  }
  const from = endpointMatches(origin)
  const to = endpointMatches(destination)
  return items.flatMap(item => {
    const route = transportRouteFor(item)
    return route && from(route.from) && to(route.to)
      ? [{ item, route }]
      : []
  })
}
