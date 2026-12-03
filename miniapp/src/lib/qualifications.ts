import { computed, shallowRef } from 'vue'
import { isQualification, type InstitutionApplication, type QualificationType } from '../../../shared/institutions.mjs'
import { api, publicImage, user } from './client'
import { institutionsPath } from './institutions'
import { pageLoad } from './page'
import type { ServiceCoordinates } from '../../../shared/h5-discovery.mjs'

export interface QualificationPlace {
  address: string
  location: ServiceCoordinates | null
  cityCode: string
}
export interface QualificationProfile {
  id: string
  type: QualificationType
  name: string
  phone: string
  address: string | null
  location: ServiceCoordinates | null
  cityCode: string | null
  logoVersion: string | null
  publicDetails: string
  storeId: string | null
}
export function qualificationLogo(id: string, version?: string | null) {
  return version ? publicImage(institutionsPath + '/qualifications/' + encodeURIComponent(id) + '/logo?v=' + encodeURIComponent(version)) : ''
}

export const qualificationColors: Record<QualificationType, { tint: string; ink: string }> = {
  petStore: { tint: '#fff0d8', ink: '#845322' },
  serviceAgency: { tint: '#def1eb', ink: '#30645c' },
  petHospital: { tint: '#dcefe6', ink: '#35624a' },
  petClinic: { tint: '#e0eef7', ink: '#375c78' },
  rescue: { tint: '#fbe8df', ink: '#884d39' },
  charity: { tint: '#f6e2ec', ink: '#824a66' },
  petSchool: { tint: '#f9edcc', ink: '#795b27' },
  training: { tint: '#eae6f7', ink: '#66518a' },
}

// The API returns newest first. Prefer a current grant or submission over historical decisions.
export function currentQualification(items: InstitutionApplication[], type: QualificationType) {
  return items.find(a => a.type === type && (a.status === 'approved' || a.status === 'pending')) ?? items.find(a => a.type === type)
}

export function useApprovedPublishers(enabled = () => true) {
  const workspace = shallowRef<{ owner: string; items: InstitutionApplication[] }>()
  let revision = 0
  pageLoad(async () => {
    const current = ++revision
    const owner = user.value?.id
    workspace.value = undefined
    if (!owner || !enabled()) return
    const { items } = await api<{ items: InstitutionApplication[] }>(institutionsPath + '/workspace')
    if (current === revision && owner === user.value?.id) workspace.value = { owner, items }
  })
  return computed(() => {
    const mine = workspace.value
    if (!mine || mine.owner !== user.value?.id || !enabled()) return []
    return mine.items.filter(grant => grant.status === 'approved' && grant.available && isQualification(grant.type))
  })
}

export function useApprovedPublisher(matches: (grant: InstitutionApplication) => boolean, enabled?: () => boolean) {
  const publishers = useApprovedPublishers(enabled)
  return computed(() => publishers.value.find(matches))
}
