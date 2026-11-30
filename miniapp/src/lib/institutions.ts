import { publicImage } from './client'
import type { BoundStore } from '../../../src/h5/types'
import type { InstitutionType } from '../../../shared/institutions.mjs'

export const institutionsPath = '/h5/catalog/institutions'
export function institutionImage(id: string, position: number) {
  return publicImage(institutionsPath + '/items/' + encodeURIComponent(id) + '/images/' + position)
}
export interface PublisherSubject {
  id: string
  kind: 'store' | 'org'
  name: string
  phone?: string
  store?: BoundStore
}
export interface PublisherProfile {
  name: string
  bio: string | null
  phone: string
  address?: string | null
  avatarVersion: string | null
  qualifications: { id: string; type: InstitutionType; publicDetails: string; phone: string }[]
}
export function profilePath(kind: PublisherSubject['kind'], id: string) {
  return institutionsPath + '/subjects/' + kind + '/' + encodeURIComponent(id)
}
export function profileAvatar(kind: PublisherSubject['kind'], id: string, version: string) {
  return publicImage(profilePath(kind, id) + '/avatar?v=' + encodeURIComponent(version))
}
