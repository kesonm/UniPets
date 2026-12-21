import { activityPublisherTypes, institutionContent, institutionPermissions } from './institutions.mjs'

export const storeSections = {
  services: { label: '门店服务', icon: 'entry-services' },
  goods: { label: '宠物商品', icon: 'entry-shop' },
  medical: { label: '医疗照护', icon: 'entry-medical' },
  education: { label: '课程学习', icon: 'entry-education' },
  travel: { label: '带宠出行', icon: 'entry-travel' },
  logistics: { label: '宠物物流', icon: 'channel-logistics' },
  charity: { label: '公益领养', icon: 'entry-charity' },
  immortality: { label: '告别纪念', icon: 'entry-immortality' },
  activity: { label: '同城活动', icon: 'account-appointments' },
  jobs: { label: '门店招聘', icon: 'entry-jobs' },
}
export const storeSectionGroups = [
  { label: '日常照护', sections: ['services', 'goods', 'medical'] },
  { label: '学习与出行', sections: ['education', 'travel', 'logistics'] },
  { label: '公益与纪念', sections: ['charity', 'immortality'] },
  { label: '活动与招聘', sections: ['activity', 'jobs'] },
]
export const storeSectionsOrder = Object.keys(storeSections)
export const storeSubtypeLabels = {
  ...Object.fromEntries(Object.entries(institutionContent).map(([key, value]) => [key, value.label])),
  social: '社交动态',
  article: '图文创作',
  video: '视频创作',
  petTask: '宠物学习任务',
  ownerTask: '主人学习任务',
  offlineActivity: '同城线下活动',
  'full-time': '全职',
  'part-time': '兼职',
}
export function storeActionSection(action) {
  if (action === 'nearby') return 'services'
  if (action === 'goods') return 'goods'
  if (action === 'place') return 'logistics'
  if (action === 'job') return 'jobs'
  if (action === 'offlineActivity') return 'activity'
  if (['petTask','ownerTask','eduTask'].includes(action)) return 'education'
  return institutionContent[action]?.module || 'content'
}
export function qualifiedStoreSections(types) {
  const sections = new Set()
  for (const type of types) {
    if (!Object.prototype.hasOwnProperty.call(institutionPermissions, type)) continue
    for (const action of institutionPermissions[type]) sections.add(storeActionSection(action))
    if (type === 'serviceAgency') sections.add('services')
    if (activityPublisherTypes.has(type)) sections.add('activity')
    sections.add('jobs')
  }
  return storeSectionsOrder.filter((key) => sections.has(key))
}
