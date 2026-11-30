export const recommendationSeed = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)

export function homeImage(file: string) {
  return '/static/' + (file === 'pet-hero.png' ? 'pet-hero.jpg' : file.replace(/\.webp$/, '.jpg'))
}

type Interest = 'course' | 'outing' | 'adoption'
type Visit = { id: string; kind: Interest; at: number }
const categories: Partial<Record<import('../../../shared/institutions.mjs').ContentType, Interest>> = {
  petClass:'course', ownerClass:'course', careerClass:'course', outing:'outing', adoption:'adoption',
}
const interestKey = (owner?: string) => 'petcloud.home.interests.' + (owner || 'visitor')
function visits(owner?: string): Visit[] {
  const stored = uni.getStorageSync(interestKey(owner))
  const past = Date.now() - 14 * 86400000
  return Array.isArray(stored) ? stored.filter(v => v && ['course','outing','adoption'].includes(v.kind) && v.at > past) : []
}
export function recordInstitutionVisit(owner: string | undefined, id: string, type?: keyof typeof categories | null) {
  const kind = type && categories[type]
  if (!kind) return
  const recent = visits(owner).filter(v => v.id !== id)
  uni.setStorageSync(interestKey(owner), [{id,kind,at:Date.now()}, ...recent].slice(0,12))
}
export function recentInterest(owner?: string): Interest | undefined {
  const counts = { course:0, outing:0, adoption:0 }
  const recent = visits(owner)
  for (const visit of recent) counts[visit.kind]++
  const best = Math.max(...Object.values(counts))
  if (best >= 2) return recent.find(v => counts[v.kind] === best)?.kind
}
