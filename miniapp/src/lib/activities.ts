import { payOnce } from './payment'
import type { District } from '../../../shared/h5-districts.mjs'
import type { QualificationType } from '../../../shared/institutions.mjs'
import { api, publicImage } from './client'

export const performanceLabels = { runway: '宠物走秀', contest: '宠物赛事', show: '宠物表演', exhibition: '宠物展览' } as const
export type PerformanceType = keyof typeof performanceLabels
export type ParticipantRole = 'contestant' | 'spectator'
export type ActivityPetPolicy = 'required' | 'optional' | 'none'
export type ActivityAllowedSpecies = 'all' | 'dog' | 'cat'
export type ActivityStatus = 'open' | 'full' | 'closed' | 'ended'

export interface ActivitySignupSummary {
  participantRole?: ParticipantRole|null
  id: string
  petId: string | null
  petName: string
  petSpecies: string
  petBreed: string
  contactPhone: string
  attendeeCount: number
  note: string
  checkinCode: string
  paidCents: number
  createdAt: string
}

export interface ActivityRosterItem extends ActivitySignupSummary {
  userName: string
}

export interface OfflineActivity {
  canPayOnline?: boolean
  performanceType?: PerformanceType|null
  distanceMeters?: number|null
  id: string
  storeId?: string | null
  qualificationId?: string | null
  qualificationType?: QualificationType | null
  provider: string
  isPublisher: boolean
  title: string
  description: string
  startsAt: string
  endsAt: string
  signupDeadline: string
  district: District | null
  cityCode: string
  cityName: string
  venue: string
  coordinates: { latitude: number; longitude: number } | null
  capacity: number
  signupCount: number
  remainingSeats: number
  priceCents: number
  petPolicy: ActivityPetPolicy
  allowedSpecies: ActivityAllowedSpecies
  safetyTags: string[]
  contactPhone: string
  imageCount: number
  status: ActivityStatus
  mySignup: ActivitySignupSummary | null
  createdAt: string
  updatedAt: string
}


export const activitySafetyPresets = [
  '需完成基础疫苗',
  '犬只全程牵引',
  '猫咪需用航空箱',
  '自带拾便袋',
  '攻击性犬需戴嘴套',
  '谢绝发情期宠物',
] as const

export const petPolicyLabels: Record<ActivityPetPolicy, string> = {
  required: '需携宠参加',
  optional: '可带宠参加',
  none: '仅限主人参加',
}

export const allowedSpeciesLabels: Record<ActivityAllowedSpecies, string> = {
  all: '猫狗皆可',
  dog: '仅限犬类',
  cat: '仅限猫咪',
}

export const activityStatusLabels: Record<ActivityStatus, string> = {
  open: '报名中',
  full: '名额已满',
  closed: '已截止',
  ended: '已结束',
}

export function activityImage(id: string, position = 1) {
  return publicImage('/h5/activities/' + encodeURIComponent(id) + '/images/' + position)
}

export function formatActivityFee(priceCents: number) {
  if (!priceCents || priceCents <= 0) return '免费活动'
  const yuan = priceCents / 100
  return '¥' + (Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2))
}

export function formatActivityRange(startsAt: string, endsAt: string) {
  const s = new Date(Date.parse(startsAt) + 8 * 3600_000)
  const e = new Date(Date.parse(endsAt) + 8 * 3600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const sDay = `${s.getUTCMonth() + 1}月${s.getUTCDate()}日`
  const eDay = `${e.getUTCMonth() + 1}月${e.getUTCDate()}日`
  const sTime = `${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}`
  const eTime = `${pad(e.getUTCHours())}:${pad(e.getUTCMinutes())}`
  return sDay === eDay ? `${sDay} ${sTime}–${eTime}` : `${sDay} ${sTime} – ${eDay} ${eTime}`
}

export function formatActivityDeadline(iso: string) {
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

export function listActivities(params: {
  performance?: PerformanceType|'all'
  page?: number
  district?: string
  origin?: {latitude:number;longitude:number}
  cityCode?: string
  storeId?: string
  mine?: boolean
  q?: string
} = {}) {
  const entries: Array<[string, string]> = []
  if (params.origin) entries.push(['originLat',params.origin.latitude.toFixed(3)],['originLng',params.origin.longitude.toFixed(3)])
  if (params.performance) entries.push(['performance',params.performance])
  if (params.page) entries.push(['page', String(params.page)])
  if (params.district) entries.push(['district', params.district])
  if (params.cityCode) entries.push(['cityCode', params.cityCode])
  if (params.storeId) entries.push(['storeId', params.storeId])
  if (params.mine) entries.push(['mine', '1'])
  if (params.q) entries.push(['q', params.q])
  const qs = entries.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&')
  return api<{ activities: OfflineActivity[]; hasMore: boolean }>('/h5/activities' + (qs ? '?' + qs : ''))
}

export function getActivity(id: string) {
  return api<{ activity: OfflineActivity }>('/h5/activities/' + encodeURIComponent(id))
}

export function createActivity(body: {
  performanceType?: PerformanceType
  storeId: string
  requestKey: string
  title: string
  description: string
  startsAt: string
  endsAt: string
  signupDeadline?: string
  districtCode?: string
  venue: string
  location?: { latitude: number; longitude: number } | null
  capacity: number
  priceCents: number
  petPolicy: ActivityPetPolicy
  allowedSpecies: ActivityAllowedSpecies
  safetyTags: string[]
  contactPhone: string
  images: string[]
}) {
  return api<{ id: string; reviewStatus?: string }>('/h5/activities', 'POST', body, 45000)
}

export function deleteActivity(id: string) {
  return api<{ ok: boolean }>('/h5/activities/' + encodeURIComponent(id), 'DELETE')
}

export function signupActivity(
  id: string,
  amount: number,
  body: { participantRole?: ParticipantRole; petId?: string | null; contactPhone: string; attendeeCount: number; note?: string },
) {
  type Signup = { id: string; checkinCode: string; paidCents: number }
  if (amount > 0) return payOnce<Signup>('activity', amount, body, id)
  return api<Signup>(
    '/h5/activities/' + encodeURIComponent(id) + '/signup',
    'POST',
    body,
  )
}

export function cancelActivitySignup(id: string) {
  return api<{ ok: boolean; refund: boolean }>('/h5/activities/' + encodeURIComponent(id) + '/signup', 'DELETE')
}

export function listActivitySignups(id: string) {
  return api<{ signups: ActivityRosterItem[] }>('/h5/activities/' + encodeURIComponent(id) + '/signups')
}
