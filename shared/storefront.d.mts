import type { QualificationType, ContentType } from './institutions.mjs'

export type StoreSection =
  'services' | 'goods' | 'medical' | 'education' | 'travel' | 'logistics' | 'charity' | 'immortality' | 'activity' | 'jobs'
export type StoreChannel = StoreSection | 'content'
export const storeSections: Readonly<Record<StoreSection, { label: string; icon: string }>>
export const storeSectionGroups: readonly { label: string; sections: readonly StoreSection[] }[]
export const storeSectionsOrder: readonly StoreSection[]
export const storeSubtypeLabels: Readonly<Record<string, string>>
export function storeActionSection(action: string): StoreChannel
export function qualifiedStoreSections(types: readonly QualificationType[]): StoreSection[]

export type StorePublicationAction = ContentType | 'post' | 'story' | 'video' | 'petTask' | 'ownerTask' | 'job' | 'offlineActivity' | 'nearby'
