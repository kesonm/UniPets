import { computed, ref, watch } from 'vue'
import {
  customDeskPetId,
  defaultDeskPetId,
  getSystemDeskPet,
  isSystemDeskPetId,
  parseCustomDeskPetId,
  systemDeskPets,
  type DeskPetActionSpec,
  type SystemDeskPetSpec,
} from '../../../shared/desk-pets.mjs'
import { api, downloadAsset, user } from './client'

export type DeskPetState = { petId: string; enabled: boolean }
export type DeskPetPosition = { x: number; y: number }
export type DeskPetGenerationStatus = 'queued' | 'running' | 'completed' | 'failed'
export type DeskPetGenerationStage = 'queued' | 'anchor' | 'actions' | 'compose' | 'completed' | 'failed'

export type GeneratedDeskPetAction = {
  key: 'breathe' | 'lick_paw'
  label: string
  shortLabel: string
  assetId: string
  frames: number
  columns: number
  rows: number
  fps: number
  repeats: number
}

export type DeskPetGeneration = {
  id: string
  petId: string
  status: DeskPetGenerationStatus
  stage: DeskPetGenerationStage
  error: string | null
  createdAt: string
  completedAt: string | null
  actions?: GeneratedDeskPetAction[]
}

export type DeskPetProfile = {
  id: string
  name: string
  species: 'cat' | 'dog' | 'other'
  breed: string
  avatarAssetId: string | null
  deskPet: { id: string; status: DeskPetGenerationStatus; stage: DeskPetGenerationStage; error: string | null } | null
}

export type DeskPetMembership = {
  status: 'trial' | 'paid' | 'expired'
  active: boolean
  expiresAt: string | null
  trialEndsAt: string
  paidUntil: string | null
  serverTime: string
}

export type DeskPetCapabilities = {
  generate: boolean
  generationLimit: number
  generated: number
  dailyLimit: number
  used?: number
  membership?: DeskPetMembership
}

type DeskPetSettings = { deskPet: DeskPetState; capabilities?: DeskPetCapabilities }

const positionStorageKey = 'petcloud.wx.deskpet.pos.v1'
const stateStoragePrefix = 'petcloud.wx.deskpet.state.v1.'

function isValidDeskPetId(id: unknown): id is string {
  return isSystemDeskPetId(id) || Boolean(parseCustomDeskPetId(id))
}

function readStoredPosition(): DeskPetPosition | null {
  try {
    const raw = uni.getStorageSync(positionStorageKey) as Partial<DeskPetPosition> | ''
    if (raw && typeof raw.x === 'number' && typeof raw.y === 'number' && Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      return { x: raw.x, y: raw.y }
    }
  } catch {
    /* ignore storage errors */
  }
  return null
}

// Visibility is safe to restore offline. Only a fresh response can select a member's pet.
function readStoredEnabled(ownerId?: string | null) {
  if (!ownerId) return true
  try {
    const raw = uni.getStorageSync(stateStoragePrefix + ownerId) as Partial<DeskPetState> | ''
    if (raw && typeof raw.enabled === 'boolean') return raw.enabled
  } catch {
    /* ignore storage errors */
  }
  return true
}

function writeStoredEnabled(ownerId: string, enabled: boolean) {
  try {
    uni.setStorageSync(stateStoragePrefix + ownerId, { enabled })
  } catch {
    /* ignore storage errors */
  }
}

const noAccess: DeskPetCapabilities = { generate: false, generationLimit: 0, generated: 0, dailyLimit: 0 }
export const deskPetId = ref<string>(defaultDeskPetId)
export const deskPetEnabled = ref<boolean>(readStoredEnabled(user.value?.id))
export const deskPetPosition = ref<DeskPetPosition | null>(readStoredPosition())
export const deskPetCapabilities = ref<DeskPetCapabilities>(noAccess)
export const deskPetMembership = computed(() => deskPetCapabilities.value.membership)
export const canUseCustomDeskPet = computed(() => deskPetMembership.value?.active === true)
export const deskPetCatalog = computed(() => canUseCustomDeskPet.value ? systemDeskPets : [getSystemDeskPet(defaultDeskPetId)])
export const deskPetDailyRemaining = computed(() => {
  const { dailyLimit, used } = deskPetCapabilities.value
  return used == null ? undefined : Math.max(0, dailyLimit - used)
})
// Completions are counted per account, including deleted pets and earlier membership periods.
export const deskPetSlots = computed(() => {
  const { generationLimit, generated } = deskPetCapabilities.value
  if (!Number.isInteger(generationLimit) || generationLimit < 1 || !Number.isInteger(generated) || generated < 0) return
  return Math.max(0, generationLimit - generated)
})
export const generationBlockedReason = computed(() => {
  if (!canUseCustomDeskPet.value) return '请先开通桌宠会员'
  if (deskPetSlots.value == null) return '暂未获取生成名额，请刷新'
  if (deskPetSlots.value === 0) return '账号生成名额已用完，已有桌宠仍可切换。'
  if (deskPetDailyRemaining.value === 0) return '近 24 小时的提交次数已用完，请稍后再试。'
  if (!deskPetCapabilities.value.generate) return 'AI 生图服务暂不可用，已有桌宠仍可切换。'
  return ''
})
export const canGenerateDeskPet = computed(() => !generationBlockedReason.value)
const customDeskPetSpec = ref<SystemDeskPetSpec | null>(null)
const spritePathCache = new Map<string, string>()

export const currentDeskPet = computed<SystemDeskPetSpec>(() => {
  if (!canUseCustomDeskPet.value) return getSystemDeskPet(defaultDeskPetId)
  if (customDeskPetSpec.value && customDeskPetSpec.value.id === deskPetId.value) {
    return customDeskPetSpec.value
  }
  return getSystemDeskPet(deskPetId.value)
})

let syncVersion = 0
let resolveVersion = 0
let profilesVersion = 0
let expiryTimer: ReturnType<typeof setTimeout> | undefined
let membershipDeadline = 0
let trialDeadline = 0

function useDefaultPet() {
  ++resolveVersion
  deskPetId.value = defaultDeskPetId
  customDeskPetSpec.value = null
  spritePathCache.clear()
}

export function suspendDeskPet() {
  ++syncVersion
  ++profilesVersion
  clearTimeout(expiryTimer)
  deskPetCapabilities.value = noAccess
  useDefaultPet()
}

function checkExpiry() {
  const membership = deskPetMembership.value
  if (!membership?.active) return
  clearTimeout(expiryTimer)
  const now = Date.now()
  const remaining = membershipDeadline - now
  if (remaining > 0) {
    let delay = remaining
    if (membership.status === 'trial' && membership.paidUntil && trialDeadline < membershipDeadline) {
      if (trialDeadline > now) delay = trialDeadline - now
      else deskPetCapabilities.value.membership = { ...membership, status: 'paid' }
    }
    // A three-month trial exceeds the maximum delay accepted by setTimeout.
    expiryTimer = setTimeout(checkExpiry, Math.min(delay, 86_400_000))
    return
  }
  deskPetCapabilities.value = {
    ...deskPetCapabilities.value,
    generate: false,
    membership: { ...membership, active: false, status: 'expired' },
  }
  useDefaultPet()
}

function applyCapabilities(next: DeskPetCapabilities | undefined, startedAt: number) {
  const membership = next?.membership
  const now = Date.parse(membership?.serverTime || '')
  // The settings and pet list requests can complete in either order.
  const current = deskPetMembership.value
  if (current && now < Date.parse(current.serverTime)) {
    // Only the profile list includes usage, even if the settings arrived first.
    if (next?.used != null) deskPetCapabilities.value.used = next.used
    return
  }
  clearTimeout(expiryTimer)
  if (!next || !membership || !Number.isFinite(now)) {
    deskPetCapabilities.value = noAccess
    useDefaultPet()
    return
  }
  const lifetime = Date.parse(membership.expiresAt || '') - now
  const active = membership.active === true && (membership.status === 'trial' || membership.status === 'paid') &&
    lifetime > 0
  membershipDeadline = startedAt + lifetime
  trialDeadline = startedAt + (Date.parse(membership.trialEndsAt) - now)
  deskPetCapabilities.value = {
    ...next,
    generate: active && next.generate === true,
    used: next.used ?? deskPetCapabilities.value.used,
    membership: active ? membership : { ...membership, active: false, status: 'expired' },
  }
  if (active) checkExpiry()
  else useDefaultPet()
}

async function resolveCustomDeskPet(selectedId: string, ownerId?: string | null) {
  const version = ++resolveVersion
  const petUuid = parseCustomDeskPetId(selectedId)
  if (!petUuid || !ownerId || !canUseCustomDeskPet.value) {
    customDeskPetSpec.value = null
    return
  }
  try {
    const result = await api<{ deskPet: { petId: string; name: string; species: 'cat' | 'dog'; generationId: string; actions: GeneratedDeskPetAction[] } }>(
      '/desktop/miniapp/pet/' + encodeURIComponent(petUuid),
    )
    if (version !== resolveVersion || user.value?.id !== ownerId || deskPetId.value !== selectedId) return
    if (result.deskPet?.petId !== petUuid || !result.deskPet.actions?.length) {
      customDeskPetSpec.value = null
      return
    }
    const actions: DeskPetActionSpec[] = []
    for (const action of result.deskPet.actions) {
      const cacheKey = ownerId + ':' + result.deskPet.generationId + ':' + action.assetId
      let localPath = spritePathCache.get(cacheKey)
      if (!localPath) {
        localPath = await downloadAsset(action.assetId)
        if (version !== resolveVersion) return
        spritePathCache.set(cacheKey, localPath)
      }
      if (version !== resolveVersion || user.value?.id !== ownerId || deskPetId.value !== selectedId) return
      actions.push({
        key: action.key,
        label: action.label,
        shortLabel: action.shortLabel,
        sheet: localPath,
        frames: Math.max(1, action.frames || 1),
        columns: Math.max(1, action.columns || 1),
        rows: Math.max(1, action.rows || 1),
        fps: Math.max(1, Math.min(24, action.fps || 4)),
        repeats: Math.max(1, action.repeats || 1),
      })
    }
    customDeskPetSpec.value = {
      id: customDeskPetId(result.deskPet.petId),
      name: result.deskPet.name,
      species: result.deskPet.species,
      badge: '我的宠物',
      description: `已生成 ${actions.length} 套动作`,
      avatar: '',
      actions,
    }
  } catch {
    if (version === resolveVersion) customDeskPetSpec.value = null
  }
}

export async function listDeskPetProfiles() {
  const version = ++profilesVersion
  const startedAt = Date.now()
  const result = await api<{ pets: DeskPetProfile[]; capabilities: DeskPetCapabilities }>('/desktop/miniapp/pets')
  if (version !== profilesVersion) throw new Error('桌宠信息已更新，请重新查看')
  applyCapabilities(result.capabilities, startedAt)
  return result
}

export async function startDeskPetGeneration(petId: string) {
  checkExpiry()
  if (generationBlockedReason.value) throw new Error(generationBlockedReason.value)
  const result = await api<{ generation: DeskPetGeneration }>('/desktop/miniapp/generations', 'POST', { petId }, 30000)
  return result.generation
}

export async function getDeskPetGeneration(id: string) {
  const result = await api<{ generation: DeskPetGeneration }>('/desktop/miniapp/generations/' + encodeURIComponent(id))
  return result.generation
}

export async function deleteDeskPetGeneration(id: string) {
  await api<{ ok: boolean }>('/desktop/miniapp/generations/' + encodeURIComponent(id), 'DELETE', {}, 10000)
}

function applySettings(result: DeskPetSettings, ownerId: string, startedAt: number): DeskPetState {
  applyCapabilities(result.capabilities, startedAt)
  const selected = result.deskPet?.petId
  const petId = canUseCustomDeskPet.value && isValidDeskPetId(selected) ? selected : defaultDeskPetId
  const enabled = result.deskPet?.enabled !== false
  deskPetId.value = petId
  deskPetEnabled.value = enabled
  writeStoredEnabled(ownerId, enabled)
  void resolveCustomDeskPet(petId, ownerId)
  return { petId, enabled }
}

export async function syncDeskPet() {
  const ownerId = user.value?.id
  if (!ownerId) return
  const version = ++syncVersion
  const startedAt = Date.now()
  try {
    const result = await api<DeskPetSettings>('/desktop/miniapp')
    if (version === syncVersion) applySettings(result, ownerId, startedAt)
  } catch {
    if (version === syncVersion) applyCapabilities(undefined, startedAt)
  }
}

export async function saveDeskPet(patch: Partial<DeskPetState>) {
  checkExpiry()
  const ownerId = user.value?.id
  if (patch.petId && patch.petId !== defaultDeskPetId && !canUseCustomDeskPet.value) {
    throw new Error('请先开通桌宠会员')
  }
  if (!ownerId) return { petId: defaultDeskPetId, enabled: deskPetEnabled.value }
  const version = ++syncVersion
  const startedAt = Date.now()
  let result: DeskPetSettings
  try {
    // Sending only the changed fields preserves the saved pet when access has lapsed.
    result = await api<DeskPetSettings>('/desktop/miniapp', 'PUT', patch)
  } catch (cause) {
    if (version === syncVersion) void syncDeskPet()
    throw cause
  }
  if (version !== syncVersion) throw new Error('桌宠信息已更新，请重新查看')
  const saved = applySettings(result, ownerId, startedAt)
  if (patch.petId && patch.petId !== saved.petId) throw new Error('暂时无法切换，请刷新会员状态')
  return saved
}

export function saveDeskPetPosition(pos: DeskPetPosition) {
  const clean = { x: Math.round(pos.x), y: Math.round(pos.y) }
  deskPetPosition.value = clean
  try {
    uni.setStorageSync(positionStorageKey, clean)
  } catch {
    /* ignore storage errors */
  }
}

watch(
  () => user.value?.id,
  ownerId => {
    suspendDeskPet()
    deskPetEnabled.value = readStoredEnabled(ownerId)
    if (ownerId) void syncDeskPet()
  },
  { flush: 'sync' },
)
