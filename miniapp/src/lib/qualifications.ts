import { institutionContent, institutionPermissions, type InstitutionApplication, type QualificationType } from '../../../shared/institutions.mjs'
import { businessModules } from '../../../src/h5/business'
import { go, publicImage } from './client'
import { institutionsPath } from './institutions'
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
export function qualificationBoards(type: QualificationType) {
  const modules = institutionPermissions[type].map(key => institutionContent[key].module)
  const boards = [...new Set([...(type === 'serviceAgency' ? ['services' as const] : []), ...modules])].map(id => ({
    id, label: id === 'shop' ? '宠物品牌超市' : businessModules[id].title,
  }))
  return type === 'petStore' ? [...boards,
    {id:'jobs' as const,label:'宠物人才就业'}, {id:'friends' as const,label:'交友'}, {id:'stories' as const,label:'宠物创作'},
  ] : boards
}
export function openQualificationBoard(id: ReturnType<typeof qualificationBoards>[number]['id']) {
  if (id === 'services' || id === 'immortality' || id === 'jobs' || id === 'friends' || id === 'stories') go(id)
  else go('directory', {module:id})
}
