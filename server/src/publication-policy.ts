import {
  activityPublisherTypes,
  institutionContent,
  institutionPermissions,
  qualificationIds,
  type ContentType,
  type QualificationType,
} from '../../shared/institutions.mjs'
import { storeActionSection, storeSections, storeSectionsOrder } from '../../shared/storefront.mjs'

export const basicActions = ['post', 'story', 'video']
const labels: Record<string, string> = {
  nearby: '门店服务',
  job: '招聘岗位',
  offlineActivity: '同城线下活动',
  petTask: '宠物学习任务',
  ownerTask: '主人学习任务',
  ...Object.fromEntries(Object.entries(institutionContent).map(([id, c]) => [id, c.label])),
}
export const businessActions = storeSectionsOrder.flatMap((section) =>
  Object.keys(labels)
    .filter((id) => storeActionSection(id) === section)
    .map((id) => ({ id, label: labels[id], section: storeSections[section].label })),
)
function initiallyAllowed(type: QualificationType, action: string) {
  if (action === 'job') return true
  if (action === 'offlineActivity') return activityPublisherTypes.has(type)
  if (action === 'nearby') return type === 'serviceAgency'
  if (action === 'petTask') return type === 'petSchool'
  if (action === 'ownerTask') return type === 'training'
  return institutionPermissions[type].includes(action as ContentType)
}
// Clinical grants have a site-specific check and cannot be replaced by a non-clinical grant.
export const initialPermissions = businessActions.flatMap(({ id: action }) =>
  qualificationIds.flatMap((type, i) => {
    const enabled = initiallyAllowed(type, action)
    if (['clinic', 'senior', 'specialty', 'sessions', 'hospice'].includes(action) && !enabled) return []
    const preferred = ['volunteer', 'donation', 'ambassador'].includes(action)
      ? 'charity'
      : action === 'recruitment'
        ? 'rescue'
        : action === 'ownerTask'
          ? 'training'
          : action === 'petTask'
            ? 'petSchool'
            : action === 'place'
              ? 'petLogistics'
              : ''
    return [{ action, type, enabled, priority: preferred === type ? 1 : i + 2 }]
  }),
)
