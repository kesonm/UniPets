import type { QualificationType } from '../../shared/institutions.mjs'
import type { StoreChannel, StoreSection } from '../../shared/storefront.mjs'
import type { Pet } from '../lib/types'
import type { BusinessModule, StorySummary } from './business'
import type { StoreJob } from '../../shared/h5-jobs.mjs'
import type { PostPetType, ServiceCoordinates } from '../../shared/h5-discovery.mjs'
import type { District } from '../../shared/h5-districts.mjs'
export type { District } from '../../shared/h5-districts.mjs'

export type H5Tab = 'home'|'friends'|'cart'|'identity'|'me'|'shop'|'cloud'|'events'|'training'|'stories'|BusinessModule
export type PetArchiveSection = 'health'|'digital'|'assets'|'content'|'growth'|'memorial'
export type CloudSection = 'detail'|'space'|'photos'|'motions'|'memories'|PetArchiveSection
export type DemoPet = Pick<Pet,'id'|'identityNumber'|'name'|'species'|'breed'|'birthday'|'gender'> & {hasCover:boolean|number;interactiveRoom?:boolean}
export type CloudPet = (DemoPet & {shared:true}) | (Pet & {shared:false;interactiveRoom?:boolean})
export type FeedOrder = 'recommended'|'latest'|'hot'|'near'
export type PostTopic = 'daily'|'travel'|'rescue'|'help'

export interface H5Post {
  following?: boolean
  attachment?: {id:string;title:string;kind:string;module:string}|null
  id: string
  storeId?: string|null
  storeName?: string|null
  title: string
  body: string
  petName: string
  species: Pet['species']
  petType?: PostPetType
  breed?: string
  author: string
  createdAt: string
  area: string|null
  district?: District|null
  likes: number
  hasImage: boolean|number
  hidden?: boolean|number
  topic?: PostTopic
  exampleImage?: string
}

export interface ServicePost {
  qualificationId?: string|null
  institutionId?: string|null
  id: string
  storeId?: string|null
  title: string
  description: string
  category: string
  categoryLabel?: string
  provider: string
  venue: string
  phone: string
  district: string | null
  priceCents: number | null
  originalPriceCents?: number | null
  promotionPlacement?: 'deal' | 'hot' | null
  imageCount?: number
  updatedAt: string
  likes: number
  commentCount: number
  liked: boolean | number
  distanceMeters?: number | null
}

export interface BoundStore {
  publicId?: string
  id: string
  name: string
  address: string
  phone: string
  enabled: boolean
  ready: boolean
  cityCode: string | null
  location: ServiceCoordinates | null
  logoVersion?: string | null
}

export type StoreContentKind = 'product'|'service'|'job'|'post'|'story'|'catalog'|'activity'|'education'
export type StoreDraftKind = 'product'|'service'|'job'|'post'|'story'
export type StoreDraftCounts = Record<StoreDraftKind | 'all', number>
export interface StoreDraftSummary {
  id: string
  storeId: string
  kind: StoreDraftKind
  title: string
  excerpt: string
  imageCount: number
  mainImageCount?: number
  detailImageCount?: number
  updatedAt: string
}
export interface StoreDraftDetail extends StoreDraftSummary {
  payload: Record<string, unknown>
}
export interface StoreContent {
  id: string
  kind: StoreContentKind
  title: string
  excerpt: string|null
  module: string|null
  category?: string|null
  storeCategory?: string|null
  employmentType?: 'full-time'|'part-time'|null
  hasCover: boolean|number
  priceCents: number|null
  activityAt: string
  section?: StoreChannel
  subtype?: string
  detailLabel?: string|null
  venue?: string|null
  startsAt?: string|null
  endsAt?: string|null
  activityStatus?: 'open'|'full'|'closed'|'ended'
  qualificationType?: QualificationType|null
}
export interface StoreFacet {section:StoreChannel;subtype:string;label:string|null;count:number}
export interface StoreOverview {
  store:PublicStore
  facets:StoreFacet[]
  quickSections:StoreSection[]
  configuredSections:StoreSection[]
  featured:StoreContent|null
  pinned:boolean
  recent:StoreContent|null
}
export interface StoreProductCategoryGroup {
  subcategories: string[]
  hasUncategorized: boolean
}
export interface PublicStore {
  districtName?: string
  publicId?: string
  qualifications?: QualificationType[]
  id: string
  name: string
  address: string
  phone: string
  cityCode: string|null
  logoVersion?: string|null
  location?: ServiceCoordinates|null
}
export interface CartProductStore {
  itemId: string
  storeId: string|null
  storeName: string|null
  hasCover: boolean|number
}

export interface MerchantStoreProfile {
  name: string
  address: string
  phone: string
  location: ServiceCoordinates
  cityCode?: string
  logoImage?: string
}

export type PersonalContentTab = 'published' | 'likes' | 'favorites' | 'receivedLikes'
export type PersonalContentCounts = Record<PersonalContentTab, number>
export interface PersonalContentItem {
  id: string
  title: string
  kind: 'post' | 'story' | 'service' | 'product' | 'catalog' | 'job' | 'task' | 'activity'
  module?: import('./business').ListingModule | null
  contentType?: import('../../shared/institutions.mjs').ContentType | null
  qualificationId?: string | null
  visible: boolean | number
  activityAt: string
  receivedLikes?: number
  hasImage?: boolean | number
  author?: string | null
  petName?: string | null
  storeId?: string | null
  storeName?: string | null
  likes?: number
  priceCents?: number | null
  createdAt?: string | null
}

export type Recommendation = { kind: 'post'; post: H5Post } | { kind: 'service'; post: ServicePost }
  | { kind: 'product'; post: {id:string; storeId?:string|null; title:string; provider:string; priceCents:number; stock?:number; hasCover?:boolean|number} }
  | { kind: 'job'; post: StoreJob } | { kind: 'story'; post: StorySummary }
  | { kind: 'adoption' | 'course' | 'outing'; post: {
    id:string; title:string; provider:string; storeId:string|null; institutionId:string; module:'charity'|'education'|'travel';
    priceCents:number|null; hasCover:boolean|number; city:string; startsAt:string|null
  } }

export interface H5Social {
  published: H5Post[]
  favorites: H5Post[]
  likedIds: string[]
  savedIds: string[]
}

export interface H5Comment { id:string; author:string; body:string; createdAt:string }
export interface H5Match {
  petId:string
  petName:string
  species:Pet['species']
  breed:string
  gender:Pet['gender']
  ageMonths:number|null
  area:string
  district?:District|null
  intent:'friends'|'dating'|'both'
  introduction:string
}
export interface H5FriendRequest {
  id:string
  status:'pending'|'accepted'|'declined'
  incoming:boolean|number
  sourceName:string
  targetName:string
}
export interface H5Creator { id:string; name:string; bio:string; featured:boolean|number; postCount:number }

export interface H5Event {
  id: string
  title: string
  organizer: string
  city: string
  venue: string
  area: string|null
  species: Pet['species']|null
  startsAt: string
  registrationOpensAt: string
  registrationClosesAt: string
  registrationStatus: 'upcoming'|'open'|'closed'
}

export interface H5EventRegistration {
  petId: string
  petName: string
  submittedAt: string
}

export interface H5TrainingCourse {
  id: string
  title: string
  learningFormat: string
  startsAt: string|null
  examAt: string|null
  examLocation: string
  eligibility: string
  credential: string
  issuer: string
}
