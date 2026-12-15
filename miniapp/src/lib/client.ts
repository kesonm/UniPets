import { ref } from 'vue'
import type { User } from '../../../src/lib/types'
import { readPhoto } from './photo'
import { pagePath } from './routes'

const sessionKey = 'petcloud.wx.session.v1'
type Session = { token: string; user: User }
const stored: Session | undefined = uni.getStorageSync(sessionKey) || undefined
let token = stored?.token || ''
export const user = ref<User | null>(stored?.user || null)
export const loggingIn = ref(false)
type LoginResult = 'signedIn' | 'needsRegistration'
type RegistrationProfile = { displayName?: string; avatarPath?: string }
let pending: Promise<LoginResult> | undefined

function apiOrigin() {
  const origin = (import.meta.env.VITE_PETCLOUD_API_ORIGIN || '').trim().replace(/\/+$/, '')
  const development = uni.getAccountInfoSync().miniProgram.envVersion === 'develop'
  if (/^https:\/\/[a-z\d.-]+(?::\d+)?$/i.test(origin)) return origin
  if (development && !origin) return 'http://127.0.0.1:3008'
  if (development && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)) return origin
  throw new Error('请配置小程序的 HTTPS 服务域名')
}
export function apiUrl(path: string) {
  const prefix = (import.meta.env.VITE_PETCLOUD_API_PREFIX || '').trim().replace(/\/+$/, '')
  if (!/^(?:\/[a-z\d_-]+)*$/i.test(prefix)) throw new Error('小程序 API 路径配置无效')
  return apiOrigin() + prefix + '/api' + path
}
export function publicImage(path: string) {
  try {
    return apiUrl(path)
  } catch {
    return ''
  }
}
export function servicePostImage(id: string, position = 1) {
  return publicImage(`/h5/catalog/service-posts/${id}/images/${position}`)
}
export function productCover(id: string) {
  return publicImage('/h5/catalog/'+id+'/cover')
}
export function productImage(id: string, slot: 'main' | 'detail', position: number) {
  return publicImage(`/h5/catalog/${id}/images/${slot}/${position}`)
}
export function productSkuImage(id: string, skuId: string) {
  return publicImage(`/h5/catalog/${id}/skus/${skuId}/image`)
}
export function storySceneImage(id: string, position: number) {
  return publicImage(`/h5/stories/${id}/scenes/${position}/image`)
}
export function storyVideoUrl(id: string) {
  return publicImage(`/h5/stories/${id}/video`)
}
export function storyAuthorAvatar(id: string) {
  return publicImage(`/h5/stories/${id}/author-avatar`)
}
export function uploadStoryVideo(
  storyId: string,
  filePath: string,
  duration?: number | null,
  onProgress?: (percent: number) => void,
): Promise<{ ok: boolean; size: number; duration: number | null }> {
  const usedToken = token
  return new Promise((resolve, reject) => {
    const task = uni.uploadFile({
      url: apiUrl(`/h5/stories/${encodeURIComponent(storyId)}/video`),
      filePath,
      name: 'video',
      timeout: 120000,
      header: {
        'X-PetCloud-Client': 'miniprogram',
        ...(usedToken ? { Authorization: 'Bearer ' + usedToken } : {}),
      },
      formData: duration && duration > 0 ? { duration: String(Math.round(duration)) } : {},
      success(r) {
        if (usedToken !== token) return reject(new Error('账号已切换，请重新打开页面'))
        let parsed: Record<string, unknown> = {}
        try {
          parsed = typeof r.data === 'string' ? JSON.parse(r.data) : (r.data as Record<string, unknown>) || {}
        } catch {
          parsed = {}
        }
        if (r.statusCode >= 200 && r.statusCode < 300) {
          resolve({
            ok: Boolean(parsed.ok ?? true),
            size: Number(parsed.size || 0),
            duration: typeof parsed.duration === 'number' ? parsed.duration : null,
          })
          return
        }
        if (r.statusCode === 401 && usedToken) forget()
        reject(new Error(typeof parsed.error === 'string' ? parsed.error : `视频上传失败（${r.statusCode}）`))
      },
      fail: () => reject(new Error('视频上传失败，请检查网络后重试')),
    })
    if (task && typeof task.onProgressUpdate === 'function' && onProgress) {
      task.onProgressUpdate(e => onProgress(e.progress))
    }
  })
}
export function storeLogo(id: string, version?: string | null) {
  return version ? publicImage('/h5/catalog/stores/'+encodeURIComponent(id)+'/logo?v='+encodeURIComponent(version)) : ''
}
export function message(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试'
}
export function toast(title: string) {
  uni.showToast({ title, icon: 'none' })
}
export function openPrivacyGuide() {
  const unavailable = () => toast('暂时无法打开隐私保护指引')
  if (typeof uni.openPrivacyContract === 'function') uni.openPrivacyContract({ fail: unavailable })
  else unavailable()
}
const tabPages = new Set(['home', 'support', 'orders', 'pets', 'account'])
export function go(page: string, args: Record<string, string> = {}) {
  if (tabPages.has(page)) {
    uni.switchTab({ url: '/pages/' + page + '/index' })
    return
  }
  const query = Object.entries(args)
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v))
    .join('&')
  uni.navigateTo({ url: pagePath(page) + (query ? '?' + query : '') })
}
export function petsTab() {
  go('pets')
}
export function confirm(title: string, content: string) {
  return new Promise<boolean>((resolve) =>
    uni.showModal({ title, content, success: (r) => resolve(r.confirm), fail: () => resolve(false) }),
  )
}
function forget() {
  token = ''
  user.value = null
  uni.removeStorageSync(sessionKey)
}
export function updateUser(value: User) {
  user.value = value
  uni.setStorageSync(sessionKey, { user: value, token })
}
export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
export function api<T>(path: string, method: Method = 'GET', data?: Record<string, unknown>, timeout = 18000): Promise<T> {
  const usedToken = token
  return new Promise((resolve, reject) =>
    uni.request({
      url: apiUrl(path),
      method,
      data: method === 'GET' ? undefined : data || {},
      timeout,
      header: {
        'Content-Type': 'application/json',
        'X-PetCloud-Client': 'miniprogram',
        ...(usedToken ? { Authorization: 'Bearer ' + usedToken } : {}),
      },
      success(r) {
        if (usedToken !== token) return reject(new Error('账号已切换，请重新打开页面'))
        if (r.statusCode >= 200 && r.statusCode < 300) return resolve(r.data as T)
        if (r.statusCode === 401 && usedToken) forget()
        reject(new Error((r.data as { error?: string })?.error || '请求失败（' + r.statusCode + '）'))
      },
      fail: () => reject(new Error('无法连接拼宠宠，请检查网络或服务域名')),
    }),
  )
}
export async function restoreSession() {
  if (!token) return
  try {
    const r = await api<{ user: User }>('/auth/me')
    updateUser(r.user)
  } catch {
    /* Offline users can retry in the page. */
  }
}
async function wechatLogin(profile?: RegistrationProfile): Promise<LoginResult> {
  const avatarImage = profile?.avatarPath ? await readPhoto(profile.avatarPath) : undefined
  const code = await new Promise<string>((resolve, reject) =>
    uni.login({
      provider: 'weixin',
      success: (r) => (r.code ? resolve(r.code) : reject(new Error('微信未返回登录凭证'))),
      fail: () => reject(new Error('微信登录未完成，请重试')),
    }),
  )
  const result = await api<Session | { needsRegistration: true }>('/auth/wechat', 'POST', {
    code,
    mode: profile ? 'register' : 'login',
    ...(profile?.displayName ? { displayName: profile.displayName } : {}),
    ...(avatarImage ? { avatarImage } : {}),
  })
  if ('needsRegistration' in result && result.needsRegistration === true && !profile) return 'needsRegistration'
  if (!('token' in result) || !result.token || !result.user?.id) throw new Error('微信登录失败，请重试')
  token = result.token
  updateUser(result.user)
  return 'signedIn'
}

export function login(profile?: RegistrationProfile): Promise<LoginResult> {
  if (user.value && token) return Promise.resolve('signedIn')
  if (pending) {
    if (!profile) return pending
    return pending.then(result => result === 'needsRegistration' ? login(profile) : result)
  }
  loggingIn.value = true
  pending = wechatLogin(profile).finally(() => {
    loggingIn.value = false
    pending = undefined
  })
  return pending
}
export async function logout() {
  await api('/auth/logout', 'POST')
  forget()
}
function downloadImage(path: string, label: string): Promise<string> {
  const usedToken = token
  return new Promise((resolve, reject) =>
    uni.downloadFile({
      url: apiUrl(path),
      header: { Authorization: 'Bearer ' + usedToken, 'X-PetCloud-Client': 'miniprogram' },
      success: (r) =>
        r.statusCode === 200 && token === usedToken
          ? resolve(r.tempFilePath)
          : reject(new Error(label + '暂时无法读取')),
      fail: () => reject(new Error(label + '下载失败')),
    }),
  )
}
export function downloadAsset(id: string) {
  return downloadImage('/assets/' + id + '/file', '照片')
}
export function downloadJobImage(managementPath: string, jobId: string, position: number) {
  return downloadImage(`${managementPath}/${encodeURIComponent(jobId)}/images/${position}`, '招聘配图')
}
export function downloadDraftImage(draftId: string, position: number) {
  return downloadImage(`/h5/catalog/store-drafts/${draftId}/images/${position}`, '草稿配图')
}
export function downloadDraftSlotImage(draftId: string, slot: 'main' | 'detail' | 'sku', position: number) {
  return downloadImage(`/h5/catalog/store-drafts/${draftId}/images/${slot}/${position}`, '草稿配图')
}
export function downloadStorySceneImage(storyId: string, position: number) {
  return downloadImage(`/h5/stories/${storyId}/scenes/${position}/image`, '分镜配图')
}
export function downloadAvatar(version: string) {
  return downloadImage('/auth/profile/avatar?v=' + encodeURIComponent(version), '头像')
}
export function downloadIdentityCode(id: string, kind: 'barcode'|'qrcode') {
  return downloadImage('/pets/' + id + '/identity/codes/' + kind, '身份证识别码')
}
export function today() {
  const d = new Date()
  return [
    String(d.getFullYear()),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export const speciesNames = { cat: '猫', dog: '狗', other: '其他' }
export const genderNames = { unknown: '未填写', female: '母', male: '公' }
