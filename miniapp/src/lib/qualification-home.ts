import { institutionContent, type ContentType } from '../../../shared/institutions.mjs'
import { storeActionSection, type StoreChannel, type StorePublicationAction } from '../../../shared/storefront.mjs'
import type { EducationStage } from './education'

export interface StorePermissions {
  storeId: string | null
  storeName: string
  storeNumber: string
  address: string
  phone: string
  cityCode: string | null
  location?: { latitude: number; longitude: number } | null
  enabled: boolean
  permissions: string[]
}

export type StorePublisher = StorePermissions & { storeId: string }
export type PublicationAction = StorePublicationAction
export type ContentAction = 'post' | 'story' | 'video'

const actionLabels = {
  post: '社交动态', story: '图文创作', video: '视频创作',
  nearby: '养护服务', job: '招聘岗位', offlineActivity: '线下活动',
  petTask: '宠物学习任务', ownerTask: '主人学习任务',
} satisfies Record<Exclude<PublicationAction, ContentType>, string>
export function publicationLabel(action: PublicationAction) {
  if (action === 'goods') return '商品'
  return action in actionLabels ? actionLabels[action as keyof typeof actionLabels] : institutionContent[action as ContentType].label
}

// The client defines available editors and their order. Only the API grants access.
const actions: PublicationAction[] = [
  ...(Object.keys(actionLabels) as (keyof typeof actionLabels)[]),
  ...(Object.keys(institutionContent) as ContentType[]),
]
export function canPublish(store: StorePermissions | undefined, action: PublicationAction): store is StorePublisher {
  return !!store?.enabled && !!store.storeId && actions.includes(action) && store.permissions.includes(action)
}

export function checkPublishingIdentity(options: { id: string }[], storeId: string) {
  if (storeId && !options.some(option => option.id === storeId)) {
    throw new Error('当前门店无法发布此类内容，请检查门店权限')
  }
}
export function identityOptions(store: StorePermissions | undefined, action: ContentAction, selectedStoreId = '') {
  const options = [{ id: '', label: '个人发布' }]
  if (canPublish(store, action)) options.push({ id: store.storeId, label: store.storeName })
  checkPublishingIdentity(options, selectedStoreId)
  return options
}

export interface StorePublicationOption {
  action: PublicationAction
  label: string
  section: StoreChannel
}
export function storePublicationOptions(store?: StorePermissions): StorePublicationOption[] {
  return actions.filter(action => canPublish(store, action)).map(action => ({
    action, label: publicationLabel(action), section: storeActionSection(action),
  }))
}

export function matchesSubtype(option: StorePublicationOption, subtype: string) {
  if (!subtype || ['goods', 'services', 'jobs'].includes(option.section)) return true
  const type = subtype === 'social' ? 'post' : subtype === 'article' ? 'story' : subtype
  return option.action === type
}

export function publicationRoute(
  store: StorePermissions | undefined,
  action: PublicationAction,
  stage?: EducationStage,
  serviceCategory?: string,
): { page: string; params: Record<string, string> } | undefined {
  if (!canPublish(store, action)) return
  const { storeId } = store
  switch (action) {
    case 'nearby': return { page: 'stores', params: { storeId, ...(serviceCategory && { category: serviceCategory }) } }
    case 'goods': return { page: 'store-product', params: { storeId } }
    case 'job': return { page: 'store-jobs', params: { storeId, mode: 'write' } }
    case 'post': return { page: 'feed', params: { storeId, mode: 'write' } }
    case 'story': return { page: 'story-article', params: { storeId } }
    case 'video': return { page: 'story-video', params: { storeId } }
    case 'petTask':
    case 'ownerTask':
      return { page: 'education-task-edit', params: { storeId, track: action === 'petTask' ? 'pet' : 'owner', ...(stage && { stage }) } }
    case 'offlineActivity': return { page: 'activity-edit', params: { storeId } }
    default: return { page: 'institution-publish', params: { storeId, type: action } }
  }
}
