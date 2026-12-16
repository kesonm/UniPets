import { hostPlans, type HostTier } from '../../../shared/partners.mjs'
import { api } from './client'

interface Gift {
  tier: HostTier
  contents: string
  priceCents?: number
  percent?: number
}

export const defaultOffers = hostPlans.map((p) => ({ ...p, contents: '' }))

export async function getHostOffers() {
  const { items } = await api<{ items: Gift[] }>('/h5/catalog/partners/gifts')
  return defaultOffers.map((p) => {
    const offer = items.find((o) => o.tier === p.id)
    return {
      ...p,
      contents: offer?.contents ?? '',
      priceCents: offer?.priceCents ?? p.priceCents,
      percent: offer?.percent ?? p.percent,
    }
  })
}
