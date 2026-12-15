import { adoptionStatuses, institutionContent } from '../../../shared/institutions.mjs'
import type { Listing } from '../../../src/h5/business'

export type CharityTab = 'adoption' | 'volunteer' | 'stories'

const categoryLabels: Record<string, string> = {
  activity: '公益项目', donation: '物资捐赠', petition: '公益请愿', ambassadors: '公益达人',
  bundles: '公益套餐', disclosure: '透明公示', rescue: '救助进展',
}

// Projects and volunteer activities share the "activity" catalog category.
// Only an actual enrollment should be advertised as accepting volunteers.
export function charityTabFor(item: Listing): CharityTab {
  const type = item.institutionContent
  if (type === 'adoption' || (!type && item.category === 'adoption')) return 'adoption'
  const takesVolunteers = type
    ? type === 'volunteer' || type === 'recruitment'
    : item.category === 'activity' || item.category === 'volunteers'
  return item.kind === 'enrollment' && takesVolunteers ? 'volunteer' : 'stories'
}

export function charityBadge(item: Listing) {
  const tab = charityTabFor(item)
  if (tab === 'adoption') return item.adoptionStatus ? adoptionStatuses[item.adoptionStatus] : '待领养'
  if (tab === 'volunteer') {
    return item.institutionContent === 'recruitment' || item.category === 'volunteers' ? '志愿者招募' : '线下公益活动'
  }
  if (item.institutionContent === 'projectNews') return '透明公示'
  if (item.institutionContent) return institutionContent[item.institutionContent]?.label || '公益动态'
  return categoryLabels[item.category] || '公益动态'
}
