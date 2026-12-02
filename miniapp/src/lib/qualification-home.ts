import { institutionContent, type ContentType, type QualificationType } from '../../../shared/institutions.mjs'
import pages from '../pages.json'

export const hasStoreDrafts = pages.pages.some(page => page.path === 'pages/store-drafts/index')
export const hasStoreProductEditor = pages.pages.some(page => page.path === 'pages/store-product/index')

export type RetailFormat = 'product' | 'post' | 'job' | 'story'
export type PublicationAction = ContentType | 'nearby' | 'post' | 'job' | 'story' | 'eduTask' | 'offlineActivity'

export interface HomeSection {
  id: PublicationAction
  label: string
  icon: string
  actions: PublicationAction[]
  catalogFilter: string
  retail?: RetailFormat
}

// Use the same catalog fields for browsing as the server uses when publishing.
function catalog(label: string, icon: string, first: ContentType, ...rest: ContentType[]): HomeSection {
  const template = institutionContent[first]
  const others = rest.map(key => institutionContent[key])
  let filter = 'module=' + template.module
  if (others.every(item => item.category === template.category)) filter += '&category=' + template.category
  if (others.every(item => item.kind === template.kind)) filter += '&kind=' + template.kind
  return { id: first, label, icon, actions: [first, ...rest], catalogFilter: filter }
}

function retail(id: 'goods' | 'post' | 'job' | 'story', label: string, icon: string): HomeSection {
  return { id, label, icon, actions: [id], retail: id === 'goods' ? 'product' : id, catalogFilter: 'module=shop&kind=product' }
}

function offlineActivitySection(): HomeSection {
  return {
    id: 'offlineActivity',
    label: '线下活动',
    icon: 'account-appointments',
    actions: ['offlineActivity'],
    catalogFilter: '',
  }
}

export const qualificationSections: Record<QualificationType, HomeSection[]> = {
  petStore: [
    retail('goods', '商品', 'entry-shop'),
    retail('post', '动态', 'entry-friends'),
    retail('job', '招聘', 'entry-jobs'),
    retail('story', '创作', 'entry-stories'),
    offlineActivitySection(),
  ],
  serviceAgency: [
    { id: 'nearby', label: '周边服务', icon: 'entry-services', actions: ['nearby'], catalogFilter: 'module=services' },
    catalog('带宠出行', 'entry-travel', 'place', 'outing', 'guide'),
    catalog('告别纪念', 'entry-immortality', 'farewell', 'storage'),
    offlineActivitySection(),
  ],
  petHospital: [
    catalog('诊疗门诊', 'entry-medical', 'clinic', 'specialty'),
    catalog('老年照护', 'account-pets', 'senior'),
    catalog('临终关怀', 'entry-immortality', 'hospice'),
  ],
  petClinic: [
    catalog('诊疗服务', 'entry-medical', 'clinic'),
    catalog('接诊安排', 'account-appointments', 'sessions'),
    catalog('老年照护', 'account-pets', 'senior'),
  ],
  rescue: [
    catalog('领养', 'account-pets', 'adoption'),
    catalog('救助进展', 'account-published', 'rescueNews'),
    catalog('志愿活动', 'account-charity', 'volunteer'),
    offlineActivitySection(),
  ],
  charity: [
    catalog('公益项目', 'entry-charity', 'project'),
    catalog('公益活动', 'account-appointments', 'volunteer'),
    catalog('项目进展', 'account-published', 'projectNews'),
    offlineActivitySection(),
  ],
  petSchool: [
    { ...catalog('训练课程', 'entry-education', 'petClass'), actions: ['petClass', 'eduTask'] },
    catalog('招生信息', 'account-learning', 'admission'),
    offlineActivitySection(),
  ],
  training: [
    { ...catalog('宠主课堂', 'entry-education', 'ownerClass'), actions: ['ownerClass', 'eduTask'] },
    catalog('职业培训', 'entry-jobs', 'careerClass'),
    catalog('开班信息', 'account-appointments', 'classNotice'),
    offlineActivitySection(),
  ],
}
