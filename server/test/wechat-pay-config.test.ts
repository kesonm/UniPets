import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { loadWechatPayConfig, PaymentConfigError, selfOperatedStore } from '../src/wechat-pay-config.js'

test('only a single explicit self-operated store number can enable new payments', () => {
  assert.equal(selfOperatedStore({ WECHAT_PAY_STORE_ID: ' md00000001 ' }), 'MD00000001')
  for (const value of [undefined, '', '*', 'MD00000000', 'MD1', 'MD00000001,MD00000002']) {
    assert.throws(() => selfOperatedStore({ WECHAT_PAY_STORE_ID: value }), PaymentConfigError)
  }
})

test('WeChat merchant certificate, public key and file-backed APIv3 secret preflight', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'unipets-pay-check-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cert = join(dir, 'apiclient_cert.pem')
  const privateKey = join(dir, 'apiclient_key.pem')
  const publicKey = join(dir, 'pub_key.pem')
  const apiKey = join(dir, 'apiv3.key')
  const value = randomBytes(16).toString('hex')
  const platform = generateKeyPairSync('rsa', { modulusLength: 2048 })
  execFileSync('openssl', ['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-x509', '-days', '1',
    '-subj', '/CN=1230000109', '-set_serial', '0xFA1234', '-keyout', privateKey, '-out', cert], {stdio:'ignore'})
  writeFileSync(publicKey, platform.publicKey.export({ format: 'pem', type: 'spki' }))
  writeFileSync(apiKey, value + '\n')
  const base = {
    WECHAT_PAY_MCH_ID: '1230000109',
    WECHAT_PAY_PRIVATE_KEY_PATH: privateKey,
    WECHAT_PAY_CERT_PATH: cert,
    WECHAT_PAY_PUBLIC_KEY_PATH: publicKey,
    WECHAT_PAY_PUBLIC_KEY_ID: 'PUB_KEY_ID_UNITTEST',
    WECHAT_PAY_API_V3_KEY_PATH: apiKey,
    WECHAT_PAY_NOTIFY_URL: 'https://example.invalid/petcloud/api/wechat-pay/notify',
  }
  const load = (changes: NodeJS.ProcessEnv = {}) => loadWechatPayConfig('wxTestOnly', { ...base, ...changes })
  assert.equal(load().serial, 'FA1234')
  assert.equal(load().key.toString(), value)
  writeFileSync(join(dir, 'wechat-pay.env'), [
    'WECHAT_PAY_MCH_ID=' + base.WECHAT_PAY_MCH_ID,
    'WECHAT_PAY_PUBLIC_KEY_ID=' + base.WECHAT_PAY_PUBLIC_KEY_ID,
    'WECHAT_PAY_NOTIFY_URL=' + base.WECHAT_PAY_NOTIFY_URL,
    'WECHAT_PAY_STORE_ID=MD00000001',
  ].join('\n'))
  const cli = fileURLToPath(new URL('../src/check-wechat-pay.ts', import.meta.url))
  const output = execFileSync(process.execPath, ['--import', 'tsx', cli, 'wxTestOnly', dir], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, WECHAT_APP_ID: 'wxTestOnly', WECHAT_APP_SECRET: 'test-only' },
    encoding: 'utf8',
  })
  assert.match(output, /本地配置检查通过/)
  assert.ok(!output.includes(value) && !output.includes('PRIVATE KEY'))
  assert.equal(load({ WECHAT_PAY_SERIAL_NO: 'fa1234' }).serial, 'FA1234')
  for (const changes of [
    { WECHAT_PAY_SERIAL_NO: 'ABCD' },
    { WECHAT_PAY_MCH_ID: '' },
    { WECHAT_PAY_NOTIFY_URL: 'http://example.invalid/api/wechat-pay/notify' },
    { WECHAT_PAY_NOTIFY_URL: 'https://example.invalid/api/wechat-pay/notify?test=1' },
    { WECHAT_PAY_PUBLIC_KEY_ID: 'ABCD' },
    { WECHAT_PAY_PUBLIC_KEY_PATH: privateKey },
    { WECHAT_PAY_PUBLIC_KEY_PATH: cert },
    { WECHAT_PAY_API_V3_KEY_PATH: join(dir, 'missing'), WECHAT_PAY_API_V3_KEY: value },
  ]) assert.throws(() => load(changes), PaymentConfigError)
  writeFileSync(privateKey, platform.privateKey.export({ format: 'pem', type: 'pkcs8' }))
  assert.throws(() => load(), /证书与私钥不匹配/)
  writeFileSync(apiKey, value + 'x')
  assert.throws(() => load(), (error: unknown) => error instanceof PaymentConfigError && !error.message.includes(value))
})
