import {
  type KeyObject,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  verify,
} from 'node:crypto'
import { readFileSync } from 'node:fs'
import { config } from './config.js'
import { HttpError } from './errors.js'

const nonce = () => randomBytes(16).toString('hex')
const seconds = () => String(Math.floor(Date.now() / 1000))
const unavailable = () => new HttpError(503, '微信支付暂未配置完成，请稍后再试')
const invalid = () => new HttpError(502, '无法确认微信支付结果，请稍后再试')

export function wechatPay() {
  const appid = config.wechatAppId
  const env = process.env
  const mchid = env.WECHAT_PAY_MCH_ID?.trim()
  const serial = env.WECHAT_PAY_SERIAL_NO?.trim()
  const publicId = env.WECHAT_PAY_PUBLIC_KEY_ID?.trim()
  const notify = env.WECHAT_PAY_NOTIFY_URL?.trim()
  const key = Buffer.from(env.WECHAT_PAY_API_V3_KEY || '')
  if (
    !appid ||
    !mchid ||
    !/^\d+$/.test(mchid) ||
    !serial ||
    !/^[A-F0-9]+$/i.test(serial) ||
    !publicId ||
    !notify ||
    !/^https:\/\/[^?#\s]+\/api\/wechat-pay\/notify$/.test(notify) ||
    key.length !== 32
  )
    throw unavailable()
  let merchantKey: KeyObject, platformKey: KeyObject
  try {
    merchantKey = createPrivateKey(readFileSync(env.WECHAT_PAY_PRIVATE_KEY_PATH || ''))
    platformKey = createPublicKey(readFileSync(env.WECHAT_PAY_PUBLIC_KEY_PATH || ''))
    if (merchantKey.asymmetricKeyType !== 'rsa' || platformKey.asymmetricKeyType !== 'rsa') throw unavailable()
  } catch {
    throw unavailable()
  }

  const signature = (...fields: string[]) =>
    sign('RSA-SHA256', Buffer.from(fields.join('\n') + '\n'), merchantKey).toString('base64')
  function verifyMessage(get: (key: string) => string | null | undefined, raw: string) {
    const timestamp = get('wechatpay-timestamp')
    const salt = get('wechatpay-nonce')
    const proof = get('wechatpay-signature')
    if (
      !timestamp ||
      !/^\d+$/.test(timestamp) ||
      Math.abs(Number(seconds()) - Number(timestamp)) > 300 ||
      get('wechatpay-serial') !== publicId ||
      !salt ||
      !proof ||
      !verify(
        'RSA-SHA256',
        Buffer.from([timestamp, salt, raw, ''].join('\n')),
        platformKey,
        Buffer.from(proof, 'base64'),
      )
    ) {
      throw invalid()
    }
  }

  async function request(path: string, data?: object) {
    const method = data ? 'POST' : 'GET'
    const raw = data ? JSON.stringify(data) : ''
    const timestamp = seconds(),
      salt = nonce()
    const auth =
      'WECHATPAY2-SHA256-RSA2048 mchid="' +
      mchid +
      '",nonce_str="' +
      salt +
      '",timestamp="' +
      timestamp +
      '",serial_no="' +
      serial +
      '",signature="' +
      signature(method, path, timestamp, salt, raw) +
      '"'
    let response: Response
    try {
      response = await fetch('https://api.mch.weixin.qq.com' + path, {
        method,
        body: raw || undefined,
        signal: AbortSignal.timeout(6500),
        redirect: 'error',
        headers: {
          Authorization: auth,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'UniPets/1.0',
          'Wechatpay-Serial': publicId!,
        },
      })
    } catch {
      throw invalid()
    }
    const body = await response.text()
    verifyMessage((k) => response.headers.get(k), body)
    const result = body ? JSON.parse(body) : {}
    if (!response.ok) {
      if (method === 'GET' && result.code === 'ORDER_NOT_EXIST' && response.status === 404)
        return { trade_state: 'MISSING' }
      console.warn('微信支付接口返回异常', response.status, result.code)
      throw invalid()
    }
    return result
  }

  const orderPath = (trade: string) => '/v3/pay/transactions/out-trade-no/' + trade
  return {
    appid,
    mchid,
    async prepare(trade: string, openid: string, total: number, description: string, expires: Date) {
      const result = await request('/v3/pay/transactions/jsapi', {
        appid,
        mchid,
        description: Array.from(description).slice(0, 30).join(''),
        out_trade_no: trade,
        notify_url: notify,
        time_expire: expires.toISOString().slice(0, 19) + '+00:00',
        amount: { total, currency: 'CNY' },
        payer: { openid },
      })
      if (!result.prepay_id || typeof result.prepay_id !== 'string') throw invalid()
      const timeStamp = seconds(),
        nonceStr = nonce(),
        pkg = 'prepay_id=' + result.prepay_id
      return { timeStamp, nonceStr, package: pkg, signType: 'RSA', paySign: signature(appid, timeStamp, nonceStr, pkg) }
    },
    query: (trade: string) => request(orderPath(trade) + '?mchid=' + mchid),
    close: (trade: string) => request(orderPath(trade) + '/close', { mchid }),
    refund: (trade: string, total: number, checkOnly: boolean) =>
      checkOnly
        ? request('/v3/refund/domestic/refunds/' + trade)
        : request('/v3/refund/domestic/refunds', {
            out_trade_no: trade,
            out_refund_no: trade,
            amount: { refund: total, total, currency: 'CNY' },
          }),
    notification(raw: string, get: (key: string) => string | undefined) {
      verifyMessage(get, raw)
      const { event_type, resource } = JSON.parse(raw)
      if (event_type !== 'TRANSACTION.SUCCESS' || resource?.algorithm !== 'AEAD_AES_256_GCM') throw invalid()
      const encrypted = Buffer.from(resource.ciphertext, 'base64')
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(resource.nonce))
      decipher.setAuthTag(encrypted.subarray(-16))
      decipher.setAAD(Buffer.from(resource.associated_data ?? ''))
      return JSON.parse(Buffer.concat([decipher.update(encrypted.subarray(0, -16)), decipher.final()]).toString('utf8'))
    },
  }
}
