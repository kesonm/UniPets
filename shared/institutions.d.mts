export type InstitutionType = 'merchant' | 'hospital' | 'rescue' | 'charity' | 'school'
export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'revoked' | 'withdrawn'
export type ContentType =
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
  available: boolean | number
}
