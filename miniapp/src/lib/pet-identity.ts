import type { Pet } from '../../../src/lib/types'

export type ScanSpecies = 'dog' | 'cat'
export type IdentityModels = {
  species: ScanSpecies[]
  scanVersion: 2
  legacyPetIds: string[]
}
export type ScanMode = 'enroll' | 'upgrade' | 'verify' | 'identify'
export const scanLabels = {
  enroll: '扫描登记',
  upgrade: '补录特征',
  verify: '核验身份',
  identify: '识别我的宠物',
}

export function petScanMode(pet: Pet | undefined, models?: IdentityModels) {
  if (!pet || pet.species === 'other' || models?.scanVersion !== 2 || !models.species.includes(pet.species)) return
  if (!pet.identityNumber) return 'enroll'
  return models.legacyPetIds.includes(pet.id) ? 'upgrade' : 'verify'
}

export function identifiableSpecies(pets: Pet[], models?: IdentityModels) {
  return models?.species.filter(species =>
    pets.some(pet => pet.species === species && petScanMode(pet, models) === 'verify'),
  ) || []
}
