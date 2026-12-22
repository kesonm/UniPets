import { CancelledOrderError, payOnce } from './payment'
import { ref, watch } from 'vue'
import type { Listing, ProductSku } from '../../../src/h5/business'
import type { CartProductStore } from '../../../src/h5/types'
import { api, user } from './client'
type CheckoutLine = { itemId: string; skuId?: string | null; unitCents: number; quantity: number }
export type CartLine = CheckoutLine & {
  skuName?: string | null
  skuHasImage?: boolean
  title: string
  hasCover?: Listing['hasCover']
  storeId?: string|null
  storeName?: string|null
}
export function cartLineKey(line: Pick<CheckoutLine, 'itemId' | 'skuId'>) {
  return line.skuId ? `${line.itemId}:${line.skuId}` : line.itemId
}
type Cart = { items: CartLine[]; requestKey: string; checkoutKeys?: Record<string, string> }
const fresh = (): Cart => ({ items: [], requestKey: '' })
export const cart = ref<Cart>(fresh())
let storage = ''
let checkoutInProgress = false
function refreshBadge() {
  // #ifdef MP-WEIXIN
  const pages = getCurrentPages()
  const page = pages[pages.length - 1] as { getTabBar?: () => { setData(data: { cartCount: number }): void } } | undefined
  page?.getTabBar?.()?.setData({ cartCount: cart.value.items.reduce((sum, line) => sum + line.quantity, 0) })
  // #endif
}
watch(
  () => user.value?.id,
  (id) => {
    storage = id ? 'petcloud.cart.' + id : ''
    cart.value = (storage && uni.getStorageSync(storage)) || fresh()
    refreshBadge()
  },
  { immediate: true, flush: 'sync' },
)
function save() {
  if (storage) uni.setStorageSync(storage, cart.value)
  refreshBadge()
}
export function quantity(lineKey: string, n: number) {
  const line = cart.value.items.find((i) => cartLineKey(i) === lineKey)
  if (!line || !Number.isInteger(n) || n > 99) return
  if (n > 0) line.quantity = n
  else cart.value.items = cart.value.items.filter((i) => cartLineKey(i) !== lineKey)
  cart.value.requestKey = ''
  save()
}
export function addProduct(p: Listing, sku?: ProductSku, count = 1) {
  if (!user.value) throw new Error('请先微信登录')
  const unitCents = sku ? sku.priceCents : p.priceCents
  const stock = sku ? sku.stock : p.stock
  if (!unitCents || !stock) throw new Error('商品暂不可购买')
  const qty = Math.max(1, Math.min(99, Math.floor(count || 1)))
  const maxAllowed = Math.min(99, stock)
  const skuId = sku?.id || null
  const skuName = sku?.name || null
  const skuHasImage = Boolean(sku?.id && sku.hasImage)
  const key = cartLineKey({ itemId: p.id, skuId })
  const prior = cart.value.items.find((i) => cartLineKey(i) === key)
  const store = p.storeId === undefined ? {} : {storeId:p.storeId,storeName:p.storeId ? p.provider : null}
  const details = {title:p.title,unitCents,skuId,skuName,skuHasImage,hasCover:p.hasCover,...store}
  if (prior) {
    if (prior.quantity + qty > maxAllowed) throw new Error('已达到可购买数量')
    Object.assign(prior,details)
    prior.quantity += qty
  } else {
    if (qty > maxAllowed) throw new Error('已达到可购买数量')
    cart.value.items.push({itemId:p.id,quantity:qty,...details})
  }
  cart.value.requestKey = ''
  save()
}
export async function refreshCartStores() {
  const state = cart.value
  const unavailable = new Set<string>()
  const ids = state.items.map(item => item.itemId)
  for (let index=0; index<ids.length; index+=40) {
    const batch = ids.slice(index,index+40)
    const {items} = await api<{items:(CartProductStore & {canPayOnline?:boolean})[]}>('/h5/catalog/cart-stores?ids='+encodeURIComponent(batch.join(',')))
    if (cart.value !== state) return
    const metadata = new Map(items.map(item => [item.itemId,item]))
    for (const id of batch) {
      if (!metadata.has(id) || metadata.get(id)?.canPayOnline === false) unavailable.add(id)
    }
    let changed = false
    for (const line of state.items) {
      const store = metadata.get(line.itemId)
      if (!store || (line.storeId === store.storeId && line.storeName === store.storeName && line.hasCover === store.hasCover)) continue
      const {storeId,storeName,hasCover} = store
      Object.assign(line,{storeId,storeName,hasCover})
      changed = true
    }
    if (changed) save()
  }
  return unavailable
}
function checkoutSnapshot(items: readonly CheckoutLine[]) {
  return JSON.stringify(items.map(item => [cartLineKey(item), item.quantity, item.unitCents]).sort())
}

export function newOrderKey() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const n = Math.floor(Math.random() * 16)
    return (c === 'x' ? n : (n & 3) | 8).toString(16)
  })
}
export async function checkout(items: readonly CheckoutLine[], expectedPercent?:number) {
  if (!user.value) throw new Error('请先微信登录')
  if (checkoutInProgress) throw new Error('订单正在提交')
  if (!items.length) throw new Error('请选择要结算的商品')
  if (items.length > 40) throw new Error('每次最多结算 40 种商品，请分批结算')
  const state = cart.value
  const current = new Map(state.items.map(item => [cartLineKey(item), item]))
  const selected = new Map(items.map(item => [cartLineKey(item), item]))
  if (selected.size !== items.length || items.some(item => {
    const line = current.get(cartLineKey(item))
    return line?.quantity !== item.quantity || line.unitCents !== item.unitCents
  })) throw new Error('购物车已更新，请重新确认')

  // Keep the same key for an exact set of lines if the user retries after a lost response.
  const snapshot = checkoutSnapshot(items)
  const keys = state.checkoutKeys ?? (state.checkoutKeys = {})
  if (state.requestKey) {
    const legacySnapshot = checkoutSnapshot(state.items)
    keys[legacySnapshot] ||= state.requestKey
    state.requestKey = ''
  }
  const requestKey = keys[snapshot] || newOrderKey()
  keys[snapshot] = requestKey
  save()
  checkoutInProgress = true
  try {
    const payloadItems = items.map(({ itemId, skuId, quantity, unitCents }) => ({
      itemId,
      ...(skuId ? { skuId } : {}),
      quantity,
      unitCents,
    }))
    const total = Math.round(payloadItems.reduce((sum, item) => sum + item.unitCents * item.quantity, 0) * (expectedPercent ?? 100) / 100)
    await payOnce('cart', total, {requestKey, items: payloadItems, expectedPercent})
    if (cart.value === state) {
      state.items = state.items.filter(line => {
        const ordered = selected.get(cartLineKey(line))
        if (!ordered) return true
        line.quantity -= ordered.quantity
        return line.quantity > 0
      })
      delete keys[snapshot]
      save()
    }
  } catch (error) {
    // A lost checkout response can leave the key of an already cancelled order in this cart.
    // Only discard it when cancellation is definitive. A network error must keep the same key.
    if (error instanceof CancelledOrderError && cart.value === state) {
      delete keys[snapshot]
      save()
    }
    throw error
  } finally {
    checkoutInProgress = false
  }
}
export const money = (cents: number) => '¥' + (cents / 100).toFixed(2)
export const statusName: Record<string, string> = {
  submitted: '待确认',
  requested: '待确认',
  confirmed: '已确认',
  joined: '已参加',
  completed: '已完成',
  cancelled: '已取消',
}
