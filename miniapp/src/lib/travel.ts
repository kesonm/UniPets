import type { Listing } from '../../../src/h5/business'
import { api } from './client'

export type TravelCategory = 'places' | 'packages' | 'guides' | 'hotels'

export async function travelListings(category: TravelCategory, query = '', district?: string) {
  const items = new Map<string, Listing>()
  const path = '/h5/catalog?module=travel&category=' + category +
    (query ? '&q=' + encodeURIComponent(query) : '') +
    (district ? '&district=' + encodeURIComponent(district) + '&local=1' : '')
  for (let page = 1; ; page++) {
    const { listings, hasMore } = await api<{ listings: Listing[]; hasMore?: boolean }>(path + '&page=' + page)
    const previousSize = items.size
    for (const item of listings) items.set(item.id, item)
    if (!hasMore || items.size === previousSize) break
  }
  return [...items.values()]
}
