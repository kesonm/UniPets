// Run from the repository root after pnpm --dir miniapp build:mp-weixin.
// This checks the emitted mini-program files. All API and cashier calls stay inside the VM.
const fs = require('fs'),
  vm = require('vm'),
  assert = require('node:assert/strict'),
  path = require('path')
const base = 'miniapp/dist/build/mp-weixin/'
const app = JSON.parse(fs.readFileSync(base + 'app.json'))
const filenames = fs.readdirSync(base, { recursive: true }).filter((p) => fs.statSync(base + p).isFile())
let size = 0,
  missing = []
for (const name of filenames) {
  if (!name.startsWith('pkg-channels/')) size += fs.statSync(base + name).size
  if (name.endsWith('.js')) {
    const js = fs.readFileSync(base + name, 'utf8')
    for (const [, rel] of js.matchAll(/require\("([^"]+)"\)/g)) {
      if (rel.startsWith('.') && !fs.existsSync(path.resolve(base, path.dirname(name), rel)))
        missing.push(name + ':' + rel)
    }
  }
}
assert.deepEqual(missing, [])
const routes = {}
vm.runInNewContext(fs.readFileSync(base + 'lib/routes.js', 'utf8'), { exports: routes })
const pkg = app.subPackages.find((p) => p.root === 'pkg-channels')
assert.equal(pkg.pages.length, 15)
for (const p of pkg.pages) {
  const old = 'pages/' + p,
    route = 'pkg-channels/' + p
  assert.equal(routes.legacyPageUrl(old, { id: 'id +3' }), '/' + route + '?id=id%20%2B3')
  for (const ext of ['json', 'js', 'wxml', 'wxss']) assert.ok(filenames.includes(route + '.' + ext))
  const data = JSON.parse(fs.readFileSync(base + route + '.json'))
  assert.equal(!!data.usingComponents['floating-desk-pet'], !['rewards/index', 'activity-edit/index', 'education-task-edit/index'].includes(p))
}
console.log('分包路由', pkg.pages.length, '静态依赖完整，桌宠注入正确，主包大小', size)
// A loop alias can shadow the page's compiled busy flag and permanently disable the minus button.
const cartMarkup = fs.readFileSync(base + 'pages/orders/index.wxml', 'utf8')
const rowAlias = cartMarkup.match(/<view\b(?=[^>]*class="cart-item[ "])[^>]*wx:for-item="([^"]+)"/)?.[1]
const minusDisabled = cartMarkup.match(/<button\b(?=[^>]*class="cart-minus[ "])[^>]*disabled="{{([^}]+)}}"/)?.[1]
assert.ok(rowAlias && minusDisabled, '未找到购物车商品行或减号按钮的禁用条件')
assert.notEqual(minusDisabled.trim(), rowAlias, '购物车减号的禁用条件被商品循环变量遮蔽')
const code = fs.readFileSync(base + 'lib/payment.js', 'utf8')
async function scenario(name, outcome, replies, expect, existing = false) {
  let opens = 0,
    queries = 0
  const user = { value: { id: 'buyer' } }
  const api = async (p, m, b) => {
    if (p === '/h5/payments/prepare')
      return existing
        ? { state: 'success', result: 'ok' }
        : { state: 'ready', trade: 'same', payment: { package: 'prepay_id=wx123' } }
    assert.equal(p, '/h5/payments/confirm')
    assert.equal(b.trade, 'same')
    assert.equal(b.cancel, outcome !== 'paid')
    const state = replies[queries++]
    if (state === 'offline') throw Error('offline')
    return { state, result: 'ok' }
  }
  const platform = {
    index: {
      requestPayment(opts) {
        opens++
        assert.equal(opts.package, 'prepay_id=wx123')
        if (outcome === 'changed') user.value = { id: 'different' }
        if (outcome === 'cancel') opts.fail({ errMsg: 'requestPayment:fail cancel' })
        else opts.success()
      },
    },
  }
  const exports = {}
  vm.runInNewContext(code, {
    require: (p) => (p.includes('vendor') ? platform : { api, user }),
    exports,
    setTimeout: (f) => f(),
  })
  const once = () => exports.payOnce('cart', 3900, {})
  const first = once().catch((e) => e.message)
  await assert.rejects(once(), /请勿重复/)
  const actual = await first
  assert.match(actual, expect)
  assert.equal(opens, existing ? 0 : 1)
  assert.equal(queries, replies.length)
  console.log('通过', name, opens, '次收银台', queries, '次查单')
}
async function cartRetry() {
  const keys = [],
    pay = {},
    cart = {}
  let opens = 0
  const client = {
    user: { value: { id: 'buyer' } },
    api: async (p, m, payload) => {
      if (p.endsWith('confirm')) return { state: 'success', result: { id: 'neworder' } }
      keys.push(payload.input.requestKey)
      if (keys.length === 1) throw Error('offline')
      if (keys.length === 2) return { state: 'cancelled' }
      return { state: 'ready', trade: 'newtrade', payment: {} }
    },
  }
  const vendor = {
    index: {
      getStorageSync: () => null,
      setStorageSync() {},
      requestPayment(opts) {
        opens++
        opts.success()
      },
    },
    ref: (value) => ({ value }),
    watch: (get, cb) => cb(get()),
  }
  const load = (p) => (p.includes('vendor') ? vendor : p.includes('payment') ? pay : client)
  vm.runInNewContext(code, { exports: pay, require: load })
  vm.runInNewContext(fs.readFileSync(base + 'lib/cart.js', 'utf8'), {
    exports: cart,
    require: load,
    getCurrentPages: () => [],
  })
  const state = cart.cart.value
  const item = { itemId: 'item', quantity: 1, unitCents: 3900 }
  const sku = { ...item, skuId: 'small' }
  state.items.push({ ...item }, sku)
  const key = cart.cartLineKey(sku)
  cart.quantity(key, 2)
  assert.equal(sku.quantity, 2)
  cart.quantity(key, 1)
  assert.equal(sku.quantity, 1)
  cart.quantity(key, 0)
  assert.deepEqual([...state.items], [item])
  console.log('通过 购物车加减和移除商品，仅影响指定规格')
  await assert.rejects(cart.checkout([item], 100), /offline/)
  await assert.rejects(cart.checkout([item], 100), /原订单已取消/)
  assert.equal(keys[0], keys[1])
  assert.equal(opens, 0)
  assert.equal(state.items.length, 1)
  await cart.checkout([item], 100)
  assert.notEqual(keys[1], keys[2])
  assert.equal(opens, 1)
  assert.equal(state.items.length, 0)
  console.log('通过 断网保留结算编号，确认原单已取消后可重新购买')
  state.items.push(...['own', 'third', 'removed'].map((itemId) => ({ ...item, itemId })))
  client.api = async () => ({
    items: [{ itemId: 'own', canPayOnline: true }, { itemId: 'third', canPayOnline: false }],
  })
  assert.deepEqual([...(await cart.refreshCartStores())], ['third', 'removed'])
  assert.equal(state.items.length, 3)
  console.log('通过 购物车区分自营、其他门店和已下架商品，保留原购物车')
}
;(async () => {
  await cartRetry()
  await scenario('成功', 'paid', ['success'], /^ok$/)
  await scenario('取消', 'cancel', ['closed'], /已取消/)
  await scenario('断网恢复', 'paid', ['offline', 'pending', 'success'], /^ok$/)
  await scenario('仅客户端报成功', 'paid', ['pending', 'pending', 'pending'], /核对中/)
  await scenario('取消时已付款', 'cancel', ['success'], /^ok$/)
  await scenario('账号变化', 'changed', [], /账号已切换/)
  await scenario('重入已付款', 'paid', [], /^ok$/, true)
  await scenario('付款后库存不足', 'paid', ['refund'], /退回/)
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
