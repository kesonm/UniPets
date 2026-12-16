import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { config } from './config.js'
import { loadWechatPayConfig, PaymentConfigError, selfOperatedStore } from './wechat-pay-config.js'

function directoryConfig(directory: string): NodeJS.ProcessEnv {
  const file = (name: string) => resolve(directory, name)
  try {
    return {
      ...parseEnv(readFileSync(file('wechat-pay.env'), 'utf8')),
      WECHAT_PAY_CERT_PATH: file('apiclient_cert.pem'),
      WECHAT_PAY_PRIVATE_KEY_PATH: file('apiclient_key.pem'),
      WECHAT_PAY_PUBLIC_KEY_PATH: file('pub_key.pem'),
      WECHAT_PAY_API_V3_KEY_PATH: file('apiv3.key'),
    }
  } catch {
    throw new PaymentConfigError('请检查资料目录内的 wechat-pay.env')
  }
}

try {
  const [, , expected, directory] = process.argv
  const env = directory ? directoryConfig(directory) : process.env
  if (expected && config.wechatAppId !== expected) throw new PaymentConfigError('服务端 WECHAT_APP_ID 与目标小程序不一致')
  if (!config.wechatAppSecret) throw new PaymentConfigError('缺少微信登录 WECHAT_APP_SECRET')
  loadWechatPayConfig(config.wechatAppId, env)
  selfOperatedStore(env)
  console.log('微信支付本地配置检查通过。未发起交易，尚需核实微信侧的权限、绑定和真实回调。')
  if (!env.WECHAT_PAY_CERT_PATH) console.warn('仅配置证书序列号，未验证商户证书有效期及私钥配对。')
} catch (error) {
  console.error('微信支付配置未就绪', error instanceof PaymentConfigError ? error.message : '请检查证书与密钥配置')
  process.exitCode = 1
}
