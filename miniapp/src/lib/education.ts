import { payOnce } from './payment'
import type { Listing } from '../../../src/h5/business'
import { api, publicImage } from './client'

export type EducationTrack = 'pet' | 'owner'
export type EducationStage = 'kindergarten' | 'primary' | 'advanced' | 'novice' | 'homecare' | 'career'

export interface EducationTaskStep {
  title: string
  tip: string
}

export interface EducationTask {
  id: string
  storeId?: string | null
  qualificationId?: string | null
  provider: string
  track: EducationTrack
  stage: EducationStage
  title: string
  summary: string
  badgeName: string
  priceCents: number
  durationLabel: string
  certificateTitle: string
  steps: EducationTaskStep[]
  stepCount: number
  hasCover: boolean
  learnerCount: number
  enrolled: boolean
  enrolledAt: string | null
  certificateNo: string | null
  completedSteps: number[]
  completedCount: number
  graduated: boolean
  updatedAt: string
}

export interface EducationTaskDetail extends EducationTask {
  canPayOnline?: boolean
  isOwner: boolean
  institutionPhone: string | null
  paidCents: number | null
  checkins: Record<number, { note: string; completedAt: string }>
}

export interface EarnedBadge {
  taskId: string
  track: EducationTrack
  stage: EducationStage
  badgeName: string
  provider: string
}

export interface EducationStageConfig {
  id: EducationStage
  stepNo: string
  label: string
  short: string
  track: EducationTrack
  tone: 'amber' | 'navy' | 'teal'
  audience: string
  summary: string
  tags: string[]
}

export const educationStages: EducationStageConfig[] = [
  {
    id: 'kindergarten',
    stepNo: '01',
    label: '启蒙幼教',
    short: '启蒙幼教',
    track: 'pet',
    tone: 'amber',
    audience: '2–6月龄幼宠 · 黄金社会化期',
    summary: '定点如厕、环境脱敏、亲人响片与基础习惯启蒙',
    tags: ['定点如厕', '社会化启蒙', '响片亲人', '幼宠早教'],
  },
  {
    id: 'primary',
    stepNo: '02',
    label: '行为小学',
    short: '行为小学',
    track: 'pet',
    tone: 'navy',
    audience: '日常行为规范 · 居家与外出礼仪',
    summary: '松绳随行、门铃安静、分离焦虑安抚与情绪稳定',
    tags: ['松绳随行', '居家礼仪', '分离焦虑', '情绪矫正'],
  },
  {
    id: 'advanced',
    stepNo: '03',
    label: '技能进阶',
    short: '技能进阶',
    track: 'pet',
    tone: 'teal',
    audience: '进阶才艺 · 伴侣犬测评与体能特训',
    summary: '户外强干扰召回、敏捷飞盘、CGC 公民犬考核与寄宿精修',
    tags: ['安全召回', '敏捷飞盘', '公民犬测评', '寄宿精修'],
  },
  {
    id: 'novice',
    stepNo: '01',
    label: '新手必修',
    short: '新手必修',
    track: 'owner',
    tone: 'amber',
    audience: '养宠入门 · 科学喂养与安全避坑',
    summary: '新宠接家、科学喂养排期、读懂肢体语言与居家应急急救',
    tags: ['科学喂养', '肢体语言', '行为心理', '居家急救'],
  },
  {
    id: 'homecare',
    stepNo: '02',
    label: '居家精修',
    short: '居家精修',
    track: 'owner',
    tone: 'navy',
    audience: '进阶宠主 · 洗护、营养与长寿陪伴',
    summary: '居家洗护吹毛、自制鲜食烘焙、老年慢病照护与萌宠摄影',
    tags: ['居家洗护', '营养鲜食', '老年照护', '萌宠摄影'],
  },
  {
    id: 'career',
    stepNo: '03',
    label: '职业考证',
    short: '职业考证',
    track: 'owner',
    tone: 'teal',
    audience: '宠物从业 · 技能认证与门店创业',
    summary: 'C/B级宠物美容师、正向训导师、猫科护理认证与主理人创业营',
    tags: ['美容师考证', '正向训导师', '临床护理', '门店创业'],
  },
]

export const educationStageMeta: Record<EducationStage, EducationStageConfig> = Object.fromEntries(
  educationStages.map(item => [item.id, item]),
) as Record<EducationStage, EducationStageConfig>

export function stagesForTrack(track: EducationTrack) {
  return educationStages.filter(item => item.track === track)
}

export function classifyCatalogStage(item: Listing): EducationStage {
  const text = `${item.title} ${item.description}`
  const isOwner =
    item.institutionContent === 'ownerClass' ||
    item.institutionContent === 'careerClass' ||
    item.institutionContent === 'classNotice' ||
    item.category === 'online' ||
    item.category === 'vocational'

  if (isOwner) {
    if (
      item.institutionContent === 'careerClass' ||
      item.institutionContent === 'classNotice' ||
      item.category === 'vocational'
    ) {
      return 'career'
    }
    if (/洗护|吹毛|营养|鲜食|烘焙|老年|慢病|体检|摄影|大片/.test(text)) {
      return 'homecare'
    }
    return 'novice'
  }

  if (/幼犬|幼宠|社会化|早教|响片|启蒙|如厕|多宠|亲子|开放日|入学须知/.test(text)) {
    return 'kindergarten'
  }
  if (/飞盘|敏捷|召回|公民犬|CGC|寄宿|暑期|寒假|体能/.test(text)) {
    return 'advanced'
  }
  return 'primary'
}

export function educationTaskCover(id: string) {
  return publicImage('/h5/education/tasks/' + encodeURIComponent(id) + '/cover')
}

export function formatTuition(priceCents: number) {
  if (!priceCents || priceCents <= 0) return '免费公开课'
  const yuan = priceCents / 100
  return '¥' + (Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2))
}

export function listEducationTasks(params: {
  page?: number
  track?: EducationTrack
  stage?: EducationStage
  storeId?: string
  petId?: string
  q?: string
} = {}) {
  const qs = Object.entries(params)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
    .join('&')
  return api<{ tasks: EducationTask[]; earnedBadges: EarnedBadge[]; hasMore: boolean }>('/h5/education/tasks' + (qs ? '?' + qs : ''))
}

export function getEducationTask(id: string, petId?: string) {
  const qs = petId ? '?petId=' + encodeURIComponent(petId) : ''
  return api<{ task: EducationTaskDetail }>('/h5/education/tasks/' + encodeURIComponent(id) + qs)
}

export function enrollEducationTask(taskId: string, amount: number, body: { petId?: string | null; note?: string }) {
  type Enrollment = {
    enrolled: boolean
    paidCents: number
    paymentStatus: 'paid' | 'free'
    certificateNo: string
    enrolledAt: string
  }
  if (amount > 0) return payOnce<Enrollment>('course', amount, body, taskId)
  return api<Enrollment>('/h5/education/tasks/' + encodeURIComponent(taskId) + '/enroll', 'POST', body)
}

export function toggleEducationCheckin(
  taskId: string,
  stepIndex: number,
  body: { completed: boolean; petId?: string | null; note?: string },
) {
  return api<{
    completedSteps: number[]
    completedCount: number
    stepCount: number
    graduated: boolean
    badgeName: string
  }>('/h5/education/tasks/' + encodeURIComponent(taskId) + '/checkins/' + stepIndex, 'PUT', body)
}

export function createEducationTask(body: {
  storeId: string
  requestKey: string
  track: EducationTrack
  stage: EducationStage
  title: string
  summary: string
  badgeName: string
  priceCents: number
  durationLabel: string
  certificateTitle: string
  steps: EducationTaskStep[]
  coverImage?: string | null
}) {
  return api<{ id: string; reviewStatus?: string }>('/h5/education/tasks', 'POST', body, 45000)
}

export function deleteEducationTask(id: string) {
  return api<{ ok: boolean }>('/h5/education/tasks/' + encodeURIComponent(id), 'DELETE')
}
