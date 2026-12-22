import { HttpError } from './errors.js'
import type { BiometricProvider, NoseSpecies } from './pet-identity.js'
import { IdentityScans } from './pet-identity-scans.js'

// Integration seam only. A device gateway must validate a signed device request
// and consume a short-lived, owner-approved business grant. No public device route.
export interface DeviceAuthorization<T> {
  authorizeOnce(request:T):Promise<{
    owner:string
    deviceId:string
    businessId:string
    species:NoseSpecies
    petId?:string
    expiresAt:number
  }|null>
}

export function createDeviceVerifier<T>(auth:DeviceAuthorization<T>,provider:BiometricProvider) {
  const scans=new IdentityScans(provider)
  return async (request:T,images:[string,string])=>{
    const grant=await auth.authorizeOnce(request)
    if (!grant?.owner || !grant.deviceId || !grant.businessId ||
        !Number.isFinite(grant.expiresAt) || grant.expiresAt<=Date.now()) {
      throw new HttpError(403,'设备未授权或授权已过期')
    }
    const {owner,species,petId,deviceId,businessId}=grant
    const {scanId}=await scans.start({owner,species,petId,mode:petId?'verify':'identify'})
    try {
      for (const image of images) {
        const result=await scans.frame(owner,scanId,image)
        if (result.feedback) return {status:'recapture' as const}
      }
      const result=await scans.finish(owner,scanId)
      if (grant.expiresAt<=Date.now()) throw new HttpError(403,'授权已过期')
      // The caller still checks that this business belongs to the authorized
      // account. Never send the account, name, number or template to hardware.
      if (result.status==='identified' || result.status==='verified') {
        return {status:result.status,petId:result.pet.id,deviceId,businessId}
      }
      return {status:result.status}
    } finally { scans.cancel(owner,scanId) }
  }
}
