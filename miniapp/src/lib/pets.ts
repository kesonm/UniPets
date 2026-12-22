import type { Pet } from '../../../src/lib/types'
import { api, toast, user } from './client'
import type { IdentityModels, ScanMode } from './pet-identity'
export async function listPets() {
  return (await api<{ pets: Pet[] }>('/pets')).pets
}
export async function getPet(id: string) {
  const pet = (await listPets()).find((p) => p.id === id)
  if (!pet) throw new Error('宠物档案不存在或已删除')
  return pet
}
export function petFields(pet: Pet) {
  const { name, species, gender, breed, birthday, notes, avatarAssetId } = pet
  return { name, species, gender, breed, birthday, notes, avatarAssetId }
}
export function identityModels() {
  return api<IdentityModels>('/pets/identity')
}
export function openIdentityScan(mode: ScanMode, petId?: string, select?: (id: string) => void) {
  const owner = user.value?.id
  if (!owner) return
  uni.navigateTo({
    url: '/pkg-identity/scan/index?mode=' + mode + (petId ? '&petId=' + encodeURIComponent(petId) : ''),
    events: {
      petIdentified(id: string) {
        if (user.value?.id === owner) select?.(id)
      },
    },
    fail: () => toast('暂时无法打开扫描页，请重试'),
  })
}
