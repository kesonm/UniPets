import type { Listing } from '../../../src/h5/business'
import { api } from './client'

export type TravelCategory = 'places' | 'packages' | 'guides' | 'hotels'

export type BookingStatus = 'requested' | 'accepted' | 'started' | 'completed' | 'cancelled'
export interface TravelReservation {
  id: string
  itemId: string
  title: string
  category: 'places' | 'hotels'
  available: 0 | 1
  petName: string
  status: BookingStatus
  travelDay: string
  checkoutDay: string | null
}

export function bookingLabel(status: BookingStatus, hotel: boolean) {
  return {
    requested: '待受理',
    accepted: '已受理',
    started: hotel ? '已入住' : '运输中',
    completed: hotel ? '已退房' : '已签收',
    cancelled: '已取消',
  }[status]
}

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
