import { api, go, productCover, servicePostImage } from './client'

export type Placement = 'deal'|'hot'
export type OfferKind = 'product'|'service'
export type Offer = {
  id: string; title: string; provider: string; kind: OfferKind
  priceCents: number|null; referenceCents: number|null; hasCover: number|boolean
}
export const placements = {deal: '今日特惠', hot: '今日爆品'}
export function loadOffers(placement: Placement, kind?: OfferKind, page = 1, limit = 20) {
  return api<{items: Offer[]; hasMore: boolean}>('/h5/catalog/home-promotions?placement='+placement+
    (kind ? '&kind='+kind : '')+'&page='+page+'&limit='+limit)
}
export function offerImage(item: Offer) {
  if (item.hasCover) return item.kind === 'product' ? productCover(item.id) : servicePostImage(item.id)
  return item.kind === 'product' ? '/static/h5-products.jpg' : '/static/services-hero.jpg'
}
export function openOffer(item: Offer) {
  if (item.kind === 'product') go('directory',{module:'shop',id:item.id})
  else go('services',{id:item.id})
}
