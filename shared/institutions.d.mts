export type QualificationType =
  'petStore' | 'serviceAgency' | 'petLogistics' | 'petHospital' | 'petClinic' | 'rescue' | 'charity' | 'petSchool' | 'training'
export type InstitutionType = QualificationType
export const qualifications: Readonly<
  Record<
    QualificationType,
    { label: string; icon: string; section: string; reference: string; site: boolean }
  >
>
export const qualificationIds: readonly QualificationType[]
export const activityPublisherTypes: ReadonlySet<QualificationType>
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
  | 'place' | 'hotel' | 'donation' | 'petition' | 'recruitment' | 'ambassador' | 'charityBundle'
  | 'outing'
  | 'guide'
  | 'farewell'
  | 'storage'
  | 'blessing'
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
  expiresAt?: string | null
  proofCount: number
  subjectName: string
  logoVersion?: string | null
  publicDetails: string
  available: boolean | number
}

export type AdoptionStatus = 'open' | 'matching' | 'adopted'
export const adoptionStatuses: Readonly<Record<AdoptionStatus, string>>
export interface AdoptionInfo {
  petName: string
  petType: 'cat' | 'dog' | 'rabbit' | 'other' | null
  city: string
  requirements: string
}
export interface AdoptionRequest {
  userId: string
  name: string
  phone: string
  note: string
}
export interface AdoptionDetail extends AdoptionInfo {
  status: AdoptionStatus
  revision: number
  isOwner: boolean
  applied: boolean
  chosen: boolean
  selectedUserId?: string | null
  requests?: AdoptionRequest[]
  hasMore?: boolean
}
