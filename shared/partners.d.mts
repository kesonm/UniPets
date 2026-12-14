export type HostTier = 'star' | 'platinum' | 'diamond'
export const hostPlans: ReadonlyArray<{id:HostTier; label:string; priceCents:number; percent:number}>
export const dailyPoints: number
