import type { Listing } from './business'
import { serviceRegions } from '../../shared/h5-service-regions.mjs'

type RouteListing = Pick<Listing, 'module' | 'category' | 'venue' | 'title'>

function cityKey(value: string) {
  return value.trim().replace(/\s+/g, '').replace(/(.)市$/, '$1').toLowerCase()
}

const cityNames = new Set(serviceRegions.flatMap(region =>
  (region.cities.length ? region.cities : [region]).map(city => cityKey(city.label))))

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
  if ((!arrow || !freight) && !cities.every(city => cityNames.has(cityKey(city)))) return null
  return { from: cities[0], to: cities[1], mode: mode || '宠物托运专线' }
}

export function matchingTransportRoutes<T extends RouteListing>(items: T[], origin = '', destination = '') {
  const from = cityKey(origin)
  const to = cityKey(destination)
  return items.flatMap(item => {
    const route = transportRouteFor(item)
    return route && cityKey(route.from).includes(from) && cityKey(route.to).includes(to)
      ? [{ item, route }]
      : []
  })
}
