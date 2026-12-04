import { qualificationIds, activityPublisherTypes, institutionContent, institutionPermissions, type ContentType, type InstitutionApplication, type QualificationType } from '../../../shared/institutions.mjs'
import { go, user } from './client'
import type { EducationStage } from './education'
import pages from '../pages.json'
import { storeActionSection, type StoreChannel } from '../../../shared/storefront.mjs'

export const hasStoreDrafts = pages.pages.some(page => page.path === 'pages/store-drafts/index')
export const hasStoreProductEditor = pages.pages.some(page => page.path === 'pages/store-product/index')

export type RetailFormat = 'product' | 'post' | 'story'
const actionLabels = {
  nearby: '门店服务', post: '门店动态', job: '招聘岗位', story: '图文创作',
  video: '视频创作', eduTask: '学习任务', offlineActivity: '线下活动',
}
export type PublicationAction = ContentType | keyof typeof actionLabels
export function publicationLabel(action: PublicationAction) {
  if (action === 'goods') return '商品'
  return action in actionLabels ? actionLabels[action as keyof typeof actionLabels] : institutionContent[action as ContentType].label
}

export function canPublish(grant: InstitutionApplication, action: PublicationAction) {
  if (grant.status !== 'approved' || !grant.available) return false
  if (action === 'nearby') return grant.type === 'serviceAgency' && !!grant.storeId
  if (action === 'job') return true
  if (action === 'post' || action === 'story' || action === 'video') return grant.type === 'petStore' && !!grant.storeId
  if (action === 'eduTask') return grant.type === 'petSchool' || grant.type === 'training'
  if (action === 'offlineActivity') return activityPublisherTypes.has(grant.type)
  return institutionPermissions[grant.type].includes(action)
}

export function openPublicationForm(grant: InstitutionApplication, action: PublicationAction, stage?: EducationStage, serviceCategory?:string) {
  if (!user.value || !canPublish(grant, action)) return
  const { storeId, id } = grant
  if (storeId && action === 'nearby') go('stores', { storeId, ...(serviceCategory && {category:serviceCategory}) })
  else if (storeId && action === 'goods' && hasStoreProductEditor) go('store-product', { storeId })
  else if (action === 'job') go('store-jobs', { qualificationId: id, mode: 'write' })
  else if (storeId && action === 'post') go('feed', { storeId, mode: 'write' })
  else if (storeId && (action === 'story' || action === 'video')) go(action === 'video' ? 'story-video' : 'story-article', { storeId })
  else if (action === 'eduTask') go('education-task-edit', { id, track: grant.type === 'petSchool' ? 'pet' : 'owner', ...(stage && { stage }) })
  else if (action === 'offlineActivity') go('activity-edit', { id })
  else go('institution-publish', { id, type: action })
}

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

function retail(id: 'goods' | 'post' | 'story', label: string, icon: string): HomeSection {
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

const hiring: HomeSection = { id: 'job', label: '招聘', icon: 'entry-jobs', actions: ['job'], catalogFilter: '' }

export const qualificationSections: Record<QualificationType, HomeSection[]> = {
  petStore: [
    retail('goods', '商品', 'entry-shop'),
    retail('post', '动态', 'entry-friends'),
    hiring,
    { ...retail('story', '创作', 'entry-stories'), actions: ['story', 'video'] },
    offlineActivitySection(),
  ],
  serviceAgency: [
    { id: 'nearby', label: '门店服务', icon: 'entry-services', actions: ['nearby'], catalogFilter: 'module=services' },
    catalog('带宠出行', 'entry-travel', 'place', 'outing', 'guide'),
    catalog('告别纪念', 'entry-immortality', 'farewell', 'storage', 'blessing'),
    hiring,
    offlineActivitySection(),
  ],
  petHospital: [
    catalog('诊疗门诊', 'entry-medical', 'clinic', 'specialty'),
    catalog('老年照护', 'account-pets', 'senior'),
    catalog('临终关怀', 'entry-immortality', 'hospice'),
    hiring,
  ],
  petClinic: [
    catalog('诊疗服务', 'entry-medical', 'clinic'),
    catalog('接诊安排', 'account-appointments', 'sessions'),
    catalog('老年照护', 'account-pets', 'senior'),
    hiring,
  ],
  rescue: [
    catalog('领养', 'account-pets', 'adoption'),
    catalog('救助进展', 'account-published', 'rescueNews'),
    catalog('志愿活动', 'account-charity', 'volunteer'),
    hiring,
    offlineActivitySection(),
  ],
  charity: [
    catalog('公益项目', 'entry-charity', 'project'),
    catalog('公益活动', 'account-appointments', 'volunteer'),
    catalog('项目进展', 'account-published', 'projectNews'),
    hiring,
    offlineActivitySection(),
  ],
  petSchool: [
    { ...catalog('训练课程', 'entry-education', 'petClass'), actions: ['petClass', 'eduTask'] },
    catalog('招生信息', 'account-learning', 'admission'),
    hiring,
    offlineActivitySection(),
  ],
  training: [
    { ...catalog('宠主课堂', 'entry-education', 'ownerClass'), actions: ['ownerClass', 'eduTask'] },
    catalog('职业培训', 'entry-jobs', 'careerClass'),
    catalog('开班信息', 'account-appointments', 'classNotice'),
    hiring,
    offlineActivitySection(),
  ],
}

export interface StorePublicationOption {key:string;action:PublicationAction;grants:InstitutionApplication[];label:string;section:StoreChannel}
export function storePublicationOptions(records: InstitutionApplication[]) {
  const options = new Map<string,StorePublicationOption>()
  for (const type of qualificationIds) {
    const grant = records.find(g => g.type === type && g.status === 'approved' && g.available)
    if (!grant) continue
    for (const section of qualificationSections[type]) {
      for (const action of section.actions) {
        if (['post','story','video'].includes(action) || !canPublish(grant,action)) continue
        const key = action === 'eduTask' ? action + type : action
        const label = action === 'eduTask' ? (type==='petSchool' ? '宠物学习任务' : '主人学习任务') : publicationLabel(action)
        const existing = options.get(key)
        if (!existing) options.set(key,{key,action,grants:[grant],label,section:storeActionSection(action)})
        else if (!existing.grants.some(item=>item.id===grant.id)) existing.grants.push(grant)
      }
    }
  }
  return [...options.values()]
}
