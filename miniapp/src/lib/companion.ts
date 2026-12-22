import { ref } from 'vue'
import {
  bubbleDuration,
  pickCompanionMessage,
  shanghaiHour,
  timeOfDay,
  type CompanionMessage,
} from '../../../shared/companion.mjs'
import { api, toast, user } from './client'
import { currentDeskPet, deskPetEnabled, deskPetId } from './desk-pet'
import { browseDistrict } from './location'

export type CompanionActionState = { key: string; nonce: number }

export const companionBubble = ref('')
export const companionAction = ref<CompanionActionState | null>(null)
export const checkedInToday = ref(false)

let checkinLoadedKey = ''
let checkinInflight: { key: string; promise: Promise<void> } | undefined

function shanghaiDay() {
  const d = new Date(Date.now() + 8 * 3600_000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function setCheckedInToday(done: boolean) {
  checkinInflight = undefined
  const key = user.value?.id ? `${user.value.id}:${shanghaiDay()}` : ''
  // A pre-sign-in status request can finish after the claim has committed.
  if (key && key === checkinLoadedKey && checkedInToday.value && !done) return
  checkedInToday.value = Boolean(key && done)
  checkinLoadedKey = key
}

export async function syncCheckinStatus() {
  const uid = user.value?.id
  if (!uid) {
    setCheckedInToday(false)
    return
  }
  const key = `${uid}:${shanghaiDay()}`
  if (checkinLoadedKey === key) return
  if (checkinInflight?.key === key) return checkinInflight.promise
  checkedInToday.value = false
  checkinLoadedKey = ''
  const promise = api<{ checkedIn: boolean }>('/h5/catalog/partners/rewards?statusOnly=1')
    .then(result => {
      if (checkinInflight?.promise === promise && key === `${user.value?.id}:${shanghaiDay()}`) {
        setCheckedInToday(result.checkedIn)
      }
    })
    .catch(() => {})
    .finally(() => {
      if (checkinInflight?.promise === promise) checkinInflight = undefined
    })
  checkinInflight = { key, promise }
  return promise
}

export async function claimDailyPoints(summary: { balance: number; checkedIn: boolean; day?: string; checkedDays?: string[] }) {
  const uid = user.value?.id
  if (!uid || summary.checkedIn) return
  const receipt = await api<{ day?: string; awardedPoints?: number; balance?: number }>('/h5/catalog/partners/checkin', 'POST')
  if (user.value?.id !== uid) return
  summary.day = receipt.day || shanghaiDay()
  summary.checkedIn = true
  summary.checkedDays = Array.from(new Set([...(summary.checkedDays || []), summary.day]))
  setCheckedInToday(true)
  if (typeof receipt.balance === 'number') {
    summary.balance = receipt.balance
  } else {
    // An older API only returns {ok:true}. Never invent an award when retrying.
    const wallet = await api<{ balance: number }>('/h5/catalog/partners/rewards').catch(() => null)
    if (user.value?.id !== uid) return
    if (!wallet) return toast('签到已确认，请重新打开查看余额')
    summary.balance = wallet.balance
  }
  if (receipt.awardedPoints === 0) toast('已签到，无需重复领取')
  else toast(receipt.awardedPoints ? `签到成功 +${receipt.awardedPoints} 积分` : '签到已确认')
}

const blockedRoutes = new Set([
  'pages/profile/index',
  'pages/pet-edit/index',
  'pages/stores/index',
  'pkg-channels/store-jobs/index',
  'pkg-identity/scan/index',
])

let bubbleTimer: ReturnType<typeof setTimeout> | undefined
let scheduleTimer: ReturnType<typeof setTimeout> | undefined
let started = false
let opening = false
let lastShownAt = 0
let nonce = 0

function currentRoute() {
  const pages = getCurrentPages()
  return pages[pages.length - 1]?.route || ''
}

function recentKey() {
  return 'petcloud.companion.recent.v1.' + (user.value?.id || 'guest')
}

function readRecent(): string[] {
  try {
    const raw = uni.getStorageSync(recentKey())
    if (Array.isArray(raw)) return raw.filter((id): id is string => typeof id === 'string').slice(0, 12)
  } catch {
    /* ignore storage errors */
  }
  return []
}

function remember(id: string) {
  try {
    const next = [id, ...readRecent().filter(item => item !== id)].slice(0, 12)
    uni.setStorageSync(recentKey(), next)
  } catch {
    /* ignore storage errors */
  }
}

function species() {
  return currentDeskPet.value.species === 'dog' ? 'dog' : 'cat'
}

function localMessage(scene: 'open' | 'interval' | 'tap') {
  return pickCompanionMessage({
    species: species(),
    scene,
    when: timeOfDay(shanghaiHour()),
    recentIds: readRecent(),
    weather: null,
    days: null,
    birthday: false,
  })
}

function showMessage(message: CompanionMessage) {
  companionBubble.value = message.text
  companionAction.value = { key: message.action, nonce: ++nonce }
  if (bubbleTimer) clearTimeout(bubbleTimer)
  bubbleTimer = setTimeout(() => {
    companionBubble.value = ''
    bubbleTimer = undefined
  }, bubbleDuration(message.text))
  lastShownAt = Date.now()
  remember(message.id)
}

function clearSchedule() {
  if (scheduleTimer) clearTimeout(scheduleTimer)
  scheduleTimer = undefined
}

function nextInterval() {
  return 180_000 + Math.floor(Math.random() * 120_000)
}

function schedule(delay: number) {
  clearSchedule()
  scheduleTimer = setTimeout(() => { void run() }, delay)
}

async function run() {
  if (!started) return
  if (!getCurrentPages().length) {
    schedule(500)
    return
  }
  if (!deskPetEnabled.value || blockedRoutes.has(currentRoute())) {
    schedule(30_000)
    return
  }
  const scene = opening ? 'open' : 'interval'
  opening = false
  const cityCode = browseDistrict.value?.serviceCityCode
  let response: { message: CompanionMessage; nextIntervalMs?: number } | undefined
  if (!user.value) {
    response = { message: localMessage(scene) }
  } else {
    try {
      response = await api<{ message: CompanionMessage; nextIntervalMs?: number }>('/companion/next', 'POST', {
        petId: deskPetId.value,
        scene,
        recent: readRecent(),
        ...(cityCode ? { cityCode } : {}),
      }, 12_000)
    } catch {
      response = { message: localMessage(scene) }
    }
  }
  if (!started) return
  if (!deskPetEnabled.value || blockedRoutes.has(currentRoute())) {
    schedule(30_000)
    return
  }
  showMessage(response.message)
  schedule(response.nextIntervalMs || nextInterval())
}

export function startCompanion() {
  if (started) return
  started = true
  opening = Date.now() - lastShownAt >= 60_000
  companionBubble.value = ''
  clearSchedule()
  schedule(opening ? 1_500 : nextInterval())
}

export function stopCompanion() {
  started = false
  opening = false
  clearSchedule()
  if (bubbleTimer) clearTimeout(bubbleTimer)
  bubbleTimer = undefined
  companionBubble.value = ''
  companionAction.value = null
}

export function tapCompanion() {
  if (!deskPetEnabled.value) return null
  const message = localMessage('tap')
  showMessage(message)
  if (started) schedule(nextInterval())
  return message
}
