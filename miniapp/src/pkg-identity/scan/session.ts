import type { api } from '../../lib/client'
import type { ScanMode, ScanSpecies } from '../../lib/pet-identity'

type ScanInput =
  | { mode: 'identify'; species: ScanSpecies }
  | { mode: Exclude<ScanMode, 'identify'>; species: ScanSpecies; petId: string }
type Session = { scanId: string; requiredFrames: number; expiresAt: string }
type Frame = { accepted: number; requiredFrames: number; ready: boolean; feedback?: string }
export type Progress = {
  phase: 'aim' | 'checking' | 'finishing'
  accepted: number
  requiredFrames: number
  feedback?: string
}
const success = { enroll: 'enrolled', upgrade: 'upgraded', verify: 'verified', identify: 'identified' } as const
export type ScanResult = {
  status: (typeof success)[ScanMode] | 'no_match' | 'ambiguous' | 'duplicate' | 'recapture'
  message: string
  pet?: { id: string; name: string; identityNumber: string }
}
type Scanner = {
  request: typeof api
  capture: () => Promise<string>
  pause: (ms: number) => Promise<void>
  progress: (value: Progress) => void
  current: () => boolean
  sameOwner: () => boolean
}

const scans = '/pets/identity/scans'
const attemptLimit = 24

// A new photo is only taken after the previous frame has been judged.
export async function runScan(input: ScanInput, scanner: Scanner): Promise<ScanResult | undefined> {
  const { request, capture, pause, progress, current, sameOwner } = scanner
  const active = () => current() && sameOwner()
  if (!active()) return
  const { scanId, requiredFrames, expiresAt } = await request<Session>(scans, 'POST', input)
  const path = scans + '/' + encodeURIComponent(scanId)
  let finished = false
  let accepted = 0
  let feedback = ''
  try {
    for (let attempt = 0; attempt < attemptLimit; attempt++) {
      if (!active()) return
      progress({ phase: 'aim', accepted, requiredFrames, feedback })
      await pause(feedback || !attempt ? 1500 : 700)
      if (!active()) return
      if (Date.now() >= Date.parse(expiresAt)) throw new Error('扫描已超时，请重新开始')
      const nosePrintImage = await capture()
      if (!active()) return
      progress({ phase: 'checking', accepted, requiredFrames, feedback })
      const frame = await request<Frame>(path + '/frames', 'POST', { nosePrintImage }, 35000)
      if (!active()) return
      feedback = frame.feedback || (frame.accepted === accepted ? '请保持镜头稳定，让鼻尖清晰入镜' : '')
      accepted = frame.accepted
      if (!frame.ready) continue
      progress({ phase: 'finishing', accepted, requiredFrames })
      const result = await request<ScanResult>(path + '/finish', 'POST', {}, 35000)
      finished = true
      if (!active()) return
      if (result.status === success[input.mode]) {
        if (!result.pet?.identityNumber || (input.mode !== 'identify' && result.pet.id !== input.petId)) {
          throw new Error('无法确认宠物信息，请返回身份证页刷新')
        }
        return result
      }
      if (['no_match', 'ambiguous', 'duplicate', 'recapture'].includes(result.status)) {
        return { status: result.status, message: result.message }
      }
      throw new Error('扫描结果异常，请返回身份证页刷新')
    }
    throw new Error(feedback || '未采集到足够的清晰照片，请调整角度后重试')
  } finally {
    // A cancelled start may return a scan ID after the page was hidden.
    if (!finished && sameOwner()) void request(path, 'DELETE', {}).catch(() => {})
  }
}
