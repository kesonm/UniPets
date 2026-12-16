import { createPrivateKey, createPublicKey, X509Certificate, type KeyObject } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'

// Only the local preflight command may surface these errors. Never include input values or PEM content.
export class PaymentConfigError extends Error {}

// New payments require an explicit seller. Reconciliation and refunds must still work when sales are paused.
export function selfOperatedStore(env: NodeJS.ProcessEnv) {
  const id = env.WECHAT_PAY_STORE_ID?.trim().toUpperCase()
  if (!id || !/^MD(?:\d{8}|[1-9]\d{8,19})$/.test(id) || id === 'MD00000000')
    throw new PaymentConfigError('WECHAT_PAY_STORE_ID 需要填写公司自营门店的 MD 编号')
  return id
}

// A display hint only. Public catalog requests must never need to load the merchant private key.
export function canPayOnline(storeNumber: string | null) {
  if (!storeNumber || !process.env.WECHAT_PAY_MCH_ID?.trim() || !process.env.WECHAT_PAY_STORE_ID) return false
  try {
    return storeNumber === selfOperatedStore(process.env)
  } catch {
    return false
  }
}

function readCredential(file: string | undefined, name: string) {
  if (!file || !isAbsolute(file)) throw new PaymentConfigError(name + ' 需要文件绝对路径')
  try {
    return readFileSync(file, 'utf8')
  } catch {
    throw new PaymentConfigError(name + ' 无法读取，请检查文件挂载与 API 用户权限')
  }
}

function readRsaKey(file: string | undefined, kind: 'merchant' | 'platform'): KeyObject {
  const merchant = kind === 'merchant'
  const name = merchant ? 'WECHAT_PAY_PRIVATE_KEY_PATH' : 'WECHAT_PAY_PUBLIC_KEY_PATH'
  const pem = readCredential(file, name)
  try {
    // createPublicKey also accepts private keys and certificates. Require the actual WeChat public PEM.
    if (!merchant && !/^-----BEGIN (RSA )?PUBLIC KEY-----/.test(pem.trimStart())) throw new Error()
    const key = merchant ? createPrivateKey(pem) : createPublicKey(pem)
    if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails?.modulusLength !== 2048) throw new Error()
    return key
  } catch {
    throw new PaymentConfigError(name + ' 需要有效的 RSA 2048 ' + (merchant ? '商户私钥' : '微信支付公钥'))
  }
}

function getSerial(env: NodeJS.ProcessEnv, key: KeyObject) {
  const serial = env.WECHAT_PAY_SERIAL_NO?.trim().toUpperCase()
  if (!env.WECHAT_PAY_CERT_PATH) {
    if (!serial || !/^[A-F0-9]+$/.test(serial)) throw new PaymentConfigError('请提供商户 API 证书或 WECHAT_PAY_SERIAL_NO')
    return serial
  }
  const pem = readCredential(env.WECHAT_PAY_CERT_PATH, 'WECHAT_PAY_CERT_PATH')
  let cert: X509Certificate
  try {
    cert = new X509Certificate(pem)
  } catch {
    throw new PaymentConfigError('无法解析商户 API 证书 apiclient_cert.pem')
  }
  if (Date.now() < Date.parse(cert.validFrom) || Date.now() >= Date.parse(cert.validTo))
    throw new PaymentConfigError('商户 API 证书不在有效期内')
  if (!cert.checkPrivateKey(key)) throw new PaymentConfigError('商户 API 证书与私钥不匹配')
  if (serial && serial !== cert.serialNumber) throw new PaymentConfigError('商户 API 证书序列号与配置不一致')
  return cert.serialNumber
}

export function loadWechatPayConfig(appid: string, env: NodeJS.ProcessEnv) {
  const mchid = env.WECHAT_PAY_MCH_ID?.trim()
  const publicId = env.WECHAT_PAY_PUBLIC_KEY_ID?.trim()
  const notify = env.WECHAT_PAY_NOTIFY_URL?.trim()
  if (!appid) throw new PaymentConfigError('缺少 WECHAT_APP_ID')
  if (!mchid || !/^\d+$/.test(mchid)) throw new PaymentConfigError('WECHAT_PAY_MCH_ID 需要填写微信支付商户号')
  if (!publicId || !/^PUB_KEY_ID_[A-Za-z0-9]+$/.test(publicId))
    throw new PaymentConfigError('WECHAT_PAY_PUBLIC_KEY_ID 需要包含 PUB_KEY_ID_ 前缀')
  if (!notify || !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9_-]+)*\/api\/wechat-pay\/notify$/i.test(notify)
    || !URL.canParse(notify) || !new URL(notify).pathname.endsWith('/api/wechat-pay/notify'))
    throw new PaymentConfigError('WECHAT_PAY_NOTIFY_URL 需要填写指向 /api/wechat-pay/notify 的 HTTPS 地址')
  const apiKey = env.WECHAT_PAY_API_V3_KEY_PATH
    ? readCredential(env.WECHAT_PAY_API_V3_KEY_PATH, 'WECHAT_PAY_API_V3_KEY_PATH').replace(/\r?\n$/, '')
    : env.WECHAT_PAY_API_V3_KEY
  if (!apiKey || !/^[A-Za-z0-9]{32}$/.test(apiKey)) throw new PaymentConfigError('APIv3 密钥应为 32 位字母或数字')
  const merchantKey = readRsaKey(env.WECHAT_PAY_PRIVATE_KEY_PATH, 'merchant')
  const serial = getSerial(env, merchantKey)
  const platformKey = readRsaKey(env.WECHAT_PAY_PUBLIC_KEY_PATH, 'platform')
  return { appid, mchid, publicId, notify, key: Buffer.from(apiKey), merchantKey, platformKey, serial }
}
