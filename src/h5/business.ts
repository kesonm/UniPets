import { h5Areas } from '../../shared/h5-areas.mjs'
import type { ServiceCoordinates } from '../../shared/h5-discovery.mjs'
import type { District } from '../../shared/h5-districts.mjs'
import { serviceCategories } from '../../shared/h5-discovery.mjs'

export const businessModules = {
  immortality: {title:'宠物数字永生', categories:[
    {id:'care',label:'临终关怀'}, {id:'farewell',label:'告别仪式'}, {id:'ashes-storage',label:'骨灰存放'}, {id:'temple-blessing',label:'寺庙祈福'},
  ]},
  services: {title:'宠物养护服务', categories:[...serviceCategories, {id:'self-service',label:'自助洗护烘干'}]},
  charity: {title:'宠物公益慈善', categories:[
    {id:'rescue',label:'救助'}, {id:'adoption',label:'领养'}, {id:'donation',label:'捐赠'}, {id:'petition',label:'请愿'},
    {id:'disclosure',label:'公示'}, {id:'activity',label:'线下活动'}, {id:'volunteers',label:'志愿者招募'},
    {id:'ambassadors',label:'公益达人'}, {id:'bundles',label:'公益套餐'},
  ]},
  medical: {title:'宠物医疗医药', categories:[
    {id:'hospital',label:'附近医院'}, {id:'consultation',label:'问诊与转诊'}, {id:'medicine',label:'医药与护理'}, {id:'senior',label:'老年照护'},
  ]},
  travel: {title:'宠物旅游出行', categories:[
    {id:'places',label:'宠物专线'}, {id:'hotels',label:'酒店入住'}, {id:'packages',label:'出行套餐'}, {id:'guides',label:'带宠攻略'}, {id:'ecology',label:'户外纪念'},
  ]},
  education: {title:'宠物升学教育', categories:[
    {id:'online',label:'线上课程'}, {id:'training',label:'线下训练'}, {id:'creators',label:'达人教学'}, {id:'vocational',label:'职业培训'},
  ]},
} as const

export type BusinessModule = keyof typeof businessModules
export type ListingModule = BusinessModule|'friends'|'shop'
export type ListingKind = 'article'|'appointment'|'enrollment'|'product'|'group'|'link'
export function isBusinessModule(value: string): value is BusinessModule {
  return Object.prototype.hasOwnProperty.call(businessModules,value)
}

export const listingKindNames: Record<ListingKind,string> = {
  article:'详情',appointment:'预约',enrollment:'报名',product:'选购',group:'社群',link:'官方入口',
}

export interface ProductSku {
  id: string
  name: string
  priceCents: number
  originalPriceCents?: number | null
  stock: number
  position: number
  hasImage?: boolean | number
}

export type ProductReviewRating = 'good' | 'bad'
export type ProductReviewScores = Record<'quality'|'accuracy'|'packaging'|'fulfillment'|'value',number>

export interface ProductReview {
  scores?:ProductReviewScores|null
  id: string
  itemId: string
  userId: string
  author: string
  rating: ProductReviewRating
  content: string
  skuName: string | null
  createdAt: string
}

export interface ProductReviewSummary {
  scoredCount?:number
  averages?:ProductReviewScores|null
  total: number
  good: number
  bad: number
  goodRate: number | null
}

export interface Listing {
  adoptionStatus?: import('../../shared/institutions.mjs').AdoptionStatus|null
  qualificationId?: string|null
  institutionId?: string|null
  institutionContent?: import('../../shared/institutions.mjs').ContentType|null
  institutionPhone?: string|null
  institutionImageCount?: number
  hasServiceCover?: boolean|number
  id: string
  storeId?: string|null
  module: ListingModule
  category: string
  kind: ListingKind
  title: string
  provider: string
  description: string
  area: string|null
  district?: District|null
  cityCode?: string|null
  coordinates?: ServiceCoordinates|null
  venue: string|null
  startsAt: string|null
  closesAt: string|null
  priceCents: number|null
  originalPriceCents?: number|null
  promotionPlacement?: 'deal'|'hot'|null
  stock: number|null
  hasCover?: boolean|number
  mainImageCount?: number
  detailImageCount?: number
  skus?: ProductSku[]
  reviewSummary?: ProductReviewSummary
  salesCount?: number
  externalUrl: string|null
}

export interface Engagement {
  id: string
  itemId: string
  petId: string|null
  petName: string|null
  module: ListingModule
  category: string
  kind: ListingKind
  title: string
  provider: string
  venue: string|null
  startsAt: string|null
  status: 'requested'|'joined'|'confirmed'|'completed'|'cancelled'
  note: string
  checkedInAt: string|null
  createdAt: string
}

export interface H5Order {
  wechatPaid?: boolean
  refundReview?: 'pending' | 'approved' | 'rejected' | null
  refundReason?: string | null
  refundState?: 'requested' | 'processing' | 'refunded' | 'exception' | null
  pointsSpent?: number
  discountPercent?: number
  id: string
  status: 'submitted'|'confirmed'|'completed'|'cancelled'
  totalCents: number
  createdAt: string
  supportMessage: string|null
  supportResolved: boolean|null
  items: {itemId:string; skuId?:string|null; skuName?:string|null; title:string; provider:string; unitCents:number; quantity:number}[]
}

export const supportOptions = [
  { id: 'refund', label: '申请退款' },
  { id: 'service', label: '其他售后' },
] as const
export type OrderSupportType = (typeof supportOptions)[number]['id']

export function orderSupportInfo(order: H5Order) {
  const { refundReview, refundState, supportMessage, supportResolved } = order
  const canApply = order.status !== 'cancelled' && !refundState && refundReview !== 'pending' && refundReview !== 'approved'
  const canRefund = canApply && Boolean(order.wechatPaid) && !order.pointsSpent && order.totalCents > 0
  // Until the API identifies the payment method, never offer cancellation on a cash order.
  const canCancel = canApply && order.status === 'submitted' && !order.wechatPaid &&
    (order.wechatPaid != null || Boolean(order.pointsSpent))
  const waiting = refundReview === 'pending' || refundState === 'requested' || refundState === 'processing'
  let label = ''
  if (refundState === 'refunded') label = '微信已原路退款'
  else if (refundState === 'exception') label = '退款异常，请联系客服'
  else if (refundState || refundReview === 'approved') label = '微信原路退款处理中'
  else if (refundReview === 'pending') label = '退款待管理员审核'
  else if (refundReview === 'rejected') label = '退款申请已拒绝'
  else if (supportMessage) label = supportResolved ? '售后已处理' : '售后处理中'
  const action = refundReview === 'rejected' ? '重新申请售后' : supportMessage && !supportResolved ? '更新售后' : '申请售后'
  const initialType: OrderSupportType = canRefund && (!supportMessage || supportResolved) ? 'refund' : 'service'
  return { canApply, canRefund, canCancel, waiting, label, action, initialType }
}

export type HealthKind = 'case'|'diagnosis'|'exam'|'consultation'|'medicine'|'care'
export interface HealthRecord {
  id: string
  kind: HealthKind
  title: string
  hospital?: string|null
  doctor?: string|null
  diagnosis?: string|null
  treatment?: string|null
  happenedOn: string
  note: string
}
export interface PetTravelBooking {
  id: string
  itemId: string
  title: string
  provider?: string
  petId?: string
  petName: string
  petIdentityNumber?: string|null
  status: 'requested'|'accepted'|'started'|'completed'|'cancelled'
  category: 'places'|'hotels'
  travelDay: string
  checkoutDay: string|null
  phone?: string
  details?: string
  createdAt?: string
}

export interface Memorial {
  title: string
  remembrance: string
  coverAssetId: string|null
  updatedAt: string
}

export interface Tribute {
  id: string
  kind: 'message'|'candle'|'tribute'
  body: string
  createdAt: string
}

export interface PetRecords {
  health: HealthRecord[]
  engagements: Engagement[]
  travelBookings?: PetTravelBooking[]
  posts: {id:string; title:string; createdAt:string}[]
  stories: {id:string; title:string; publishedAt:string|null; updatedAt:string}[]
  memorial: Memorial|null
  tributes: Tribute[]
}

export type StoryCategory = 'daily' | 'storybook' | 'guide' | 'funny'
export type StoryMediaType = 'article' | 'video'
export const storyCategories: readonly { id: StoryCategory; label: string; shortLabel: string }[] = [
  { id: 'daily', label: '萌宠日常', shortLabel: '日常' },
  { id: 'storybook', label: '绘本故事', shortLabel: '绘本' },
  { id: 'guide', label: '养宠干货', shortLabel: '干货' },
  { id: 'funny', label: '搞笑剧场', shortLabel: '搞笑' },
]
export function storyCategoryLabel(id?: string | null) {
  return storyCategories.find(item => item.id === id)?.label ?? '萌宠日常'
}
export function formatVideoDuration(seconds?: number | null) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  if (!total) return ''
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export interface StoryComment {
  id: string
  userId: string
  author: string
  body: string
  createdAt: string
}

export interface StorySummary {
  storeId?: string|null
  storeName?: string|null
  storeLogoVersion?: string|null
  locationLabel?: string|null
  authorHasAvatar?: boolean|number
  id: string
  title: string
  category?: StoryCategory
  mediaType?: StoryMediaType
  hasVideo?: boolean|number
  videoDuration?: number|null
  petName: string
  author: string
  hasCover: boolean|number
  hidden?: boolean|number
  publishedAt: string|null
  sceneCount: number
  likes: number
  favorites?: number
  commentCount?: number
}

export interface StoryDetail extends StorySummary {
  scenes: string[]
  sceneImagePositions?: number[]
}
export interface PersonalStory extends StoryDetail { petId: string; coverAssetId: string|null; updatedAt: string }

export const currencyNames = {points:'数字永生积分',coins:'云上游戏币'} as const
export interface WalletSummary {
  balances: Record<keyof typeof currencyNames,number>
  entries: {id:string; currency:keyof typeof currencyNames; quantity:number; label:string; createdAt:string}[]
}

export const healthNames: Record<HealthKind,string> = {
  case:'病历',diagnosis:'诊断记录',exam:'体检',consultation:'问诊',medicine:'用药',care:'养护',
}
export const engagementNames: Record<Engagement['status'],string> = {requested:'待确认',joined:'已参加',confirmed:'已确认',completed:'已完成',cancelled:'已取消'}
export const orderNames: Record<H5Order['status'],string> = {submitted:'待确认',confirmed:'已确认',completed:'已完成',cancelled:'已取消'}
export type AccountPanel = 'published'|'favorites'|'orders'|'appointments'|'learning'|'charity'|'assets'|'ip'|'creator'|'help'|'settings'
export type RecordsPanel = Extract<AccountPanel,'orders'|'appointments'|'learning'|'charity'|'assets'|'ip'|'creator'>
export const areaLabel = (id: string|null, district?: District|null) => district
  ? [...new Set([district.city || district.province,district.name].filter(Boolean))].join(' · ')
  : h5Areas.find(area => area.id === id)?.label ?? ''
const dateTime = new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'})
export const localDateTime = (value: string) => dateTime.format(new Date(value))
