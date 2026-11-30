export type QualificationType =
  'petStore' | 'serviceAgency' | 'petHospital' | 'petClinic' | 'rescue' | 'charity' | 'petSchool' | 'training'
export type LegacyType = 'merchant' | 'hospital' | 'school'
export type InstitutionType = QualificationType | LegacyType
export const qualifications: Readonly<
  Record<
    QualificationType,
    { label: string; icon: string; section: string; reference: string; site: boolean }
  >
>
export const qualificationIds: readonly QualificationType[]
export const legacySplits: Readonly<Record<LegacyType, readonly QualificationType[]>>
export function isQualification(type: string): type is QualificationType
export function isClinical(type: string): boolean
export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'revoked' | 'withdrawn'
export type ContentType =
  | 'specialty'
  | 'sessions'
  | 'project'
  | 'projectNews'
  | 'admission'
  | 'classNotice'
  | 'goods'
  | 'place'
  | 'outing'
  | 'guide'
  | 'farewell'
  | 'storage'
  | 'hospice'
  | 'clinic'
  | 'senior'
  | 'adoption'
  | 'volunteer'
  | 'rescueNews'
  | 'petClass'
  | 'ownerClass'
  | 'careerClass'
export const institutionTypes: Readonly<Record<InstitutionType, string>>
export const applicationStatuses: Readonly<Record<ApplicationStatus, string>>
export const institutionPermissions: Readonly<Record<InstitutionType, readonly ContentType[]>>
export const institutionContent: Readonly<
  Record<
    ContentType,
    {
      label: string
      module: 'travel' | 'immortality' | 'medical' | 'charity' | 'education' | 'shop'
      category: string
      kind: 'article' | 'enrollment' | 'product'
      pet?: boolean
    }
  >
>
export interface InstitutionApplication {
  id: string
  institutionId: string
  name: string
  type: InstitutionType
  status: ApplicationStatus
  storeId: string | null
  storeName: string | null
  siteAddress: string | null
  phone: string
  reference: string
  notes: string
  reason: string
  submittedAt: string
  proofCount: number
  subjectName: string
  publicDetails: string
  sourceId: string | null
  available: boolean | number
}
