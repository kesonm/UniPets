import { api, go, productCover, servicePostImage } from './client'

export type Placement = 'deal'|'hot'
export type OfferKind = 'product'|'service'
export type Offer = {
  id: string; title: string; provider: string; kind: OfferKind
  priceCents: number|null; referenceCents: number|null; hasCover: number|boolean
}
export type LaneSummary = {
  count: number
  minPriceCents: number | null
  referenceCents: number | null
}
export type PromotionSummary = Record<Placement, LaneSummary>

export const placements = {deal: '今日特惠', hot: '今日爆款'}
export const promoPriceLabels: Record<Placement, string> = { deal: '特惠价', hot: '爆款价' }

export function loadOffers(placement: Placement, kind?: OfferKind, page = 1, limit = 20) {
  return api<{items: Offer[]; hasMore: boolean}>('/h5/catalog/home-promotions?placement='+placement+
    (kind ? '&kind='+kind : '')+'&page='+page+'&limit='+limit)
}
export function loadPromotionSummary() {
  return api<PromotionSummary>('/h5/catalog/home-promotions/summary')
}
export function compactYuan(cents: number) {
  const yuan = cents / 100
  if (Number.isInteger(yuan)) return String(yuan)
  return yuan.toFixed(2).replace(/0$/, '')
}
export function discountFoldText(priceCents: number | null, referenceCents: number | null) {
  if (priceCents == null || referenceCents == null || referenceCents <= priceCents) return ''
  const fold = (priceCents / referenceCents) * 10
  if (fold >= 9.95) return ''
  const rounded = Math.max(0.1, Math.round(fold * 10) / 10)
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}折`
}
export function saveAmountText(priceCents: number | null, referenceCents: number | null) {
  if (priceCents == null || referenceCents == null || referenceCents <= priceCents) return ''
  const diff = referenceCents - priceCents
  if (diff < 100) return `省¥${compactYuan(diff)}`
  return `直降¥${compactYuan(diff)}`
}
export function offerImage(item: Offer) {
  if (item.hasCover) return item.kind === 'product' ? productCover(item.id) : servicePostImage(item.id)
  return item.kind === 'product' ? '/static/h5-products.jpg' : '/static/services-hero.jpg'
}
export function openOffer(item: Offer) {
  if (item.kind === 'product') go('directory',{module:'shop',id:item.id})
  else go('services',{id:item.id})
}
