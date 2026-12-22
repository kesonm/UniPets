<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { api, user, go, toast, productCover, productSkuImage } from '../../lib/client'
import { cart, cartLineKey, quantity, checkout, money, refreshCartStores, type CartLine } from '../../lib/cart'
import { pageLoad, submitAction } from '../../lib/page'
import { useTabPage } from '../../lib/tab-page'
import UiIcon from '../../components/UiIcon.vue'
const tabLayout = useTabPage('pages/orders/index')
const selected = ref(new Set<string>())
const coverErrors = ref(new Set<string>())
const unavailable = ref(new Set<string>())
const payable = computed(() => cart.value.items.filter(item => !unavailable.value.has(item.itemId)))
const selectedItems = computed(() => payable.value.filter(item => selected.value.has(cartLineKey(item))))
const allSelected = computed(() => payable.value.length > 0 && selectedItems.value.length === payable.value.length)
const percent = ref(100)
const {refresh:refreshDiscount} = pageLoad(async () => {
  if (!user.value) return
  const {application} = await api<{application:{status:string;percent:number}|null}>('/h5/catalog/partners/application/host')
  percent.value = application?.status==='approved' ? application.percent : 100
}, () => {percent.value=100})
const total = computed(() => Math.round(selectedItems.value.reduce((sum, item) => sum + item.unitCents * item.quantity, 0)*percent.value/100))
type CartGroup = {storeId: string|null; label: string; items: CartLine[]}
const groups = computed(() => {
  const grouped = new Map<string|null, CartGroup>()
  for (const item of cart.value.items) {
    const storeId = item.storeId ?? null
    let group = grouped.get(storeId)
    if (!group) {
      group = {storeId,label:item.storeName || (storeId ? '门店' : '其他商品'),items:[]}
      grouped.set(storeId,group)
    }
    group.items.push(item)
  }
  return [...grouped.values()].map(group => {
    const eligible = group.items.filter(item => !unavailable.value.has(item.itemId))
    const count = eligible.filter(item => selected.value.has(cartLineKey(item))).length
    return {...group,eligible,checked:count > 0 && count === eligible.length,partial:count > 0 && count < eligible.length}
  })
})

watch(() => payable.value.map(item => cartLineKey(item)), keys => {
  selected.value = new Set(keys.filter(key => selected.value.has(key)))
})

const { run, busy, error: actionError } = submitAction()
watch(() => user.value?.id, () => {
  selected.value = new Set()
  coverErrors.value = new Set()
  unavailable.value = new Set()
  actionError.value = ''
}, { flush: 'sync' })
let revision = 0
onShow(async () => {
  const request = ++revision
  // If metadata cannot be refreshed, the payment endpoint still validates every line.
  const blocked = await refreshCartStores().catch(() => undefined)
  if (blocked && request === revision) unavailable.value = blocked
})
function shop() { go('directory', { module: 'shop' }) }
function product(id: string) { go('directory', { module: 'shop', id }) }
function toggleSelected(id: string) {
  if (selected.value.has(id)) selected.value.delete(id)
  else selected.value.add(id)
}
function toggleAll() {
  selected.value = new Set(allSelected.value ? [] : payable.value.map(item => cartLineKey(item)))
}
function toggleGroup(group: CartGroup & {checked:boolean; eligible: CartLine[]}) {
  for (const item of group.eligible) {
    const key = cartLineKey(item)
    if (group.checked) selected.value.delete(key)
    else selected.value.add(key)
  }
}
function order() {
  return run(async () => {
    const items = selectedItems.value.map(({ itemId, skuId, quantity, unitCents }) => ({
      itemId,
      ...(skuId ? { skuId } : {}),
      quantity,
      unitCents,
    }))
    const state = cart.value
    const owner = user.value?.id
    const quotedPercent=percent.value
    if (!items.length || !owner) return
    try { await checkout(items,quotedPercent) }
    catch (cause) { await refreshDiscount(); throw cause }
    if (cart.value !== state || user.value?.id !== owner) return
    toast('支付成功，订单已提交')
    const pages = getCurrentPages()
    if (pages[pages.length - 1]?.route === 'pages/orders/index') go('order-list')
  })
}
</script>
<template>
  <view class="screen tab-screen cart-page" :class="{ 'cart-with-checkout': cart.items.length }" :style="tabLayout">
    <view class="tab-leading cart-head">
      <text class="cart-head-title">购物车</text>
      <text v-if="cart.items.length" class="cart-head-count">共 {{ cart.items.length }} 件</text>
    </view>
    <text v-if="actionError" class="error">{{ actionError }}</text>
    <view v-if="!cart.items.length" class="cart-empty-stage">
      <view class="cart-hero-card">
        <image class="cart-hero-bg" src="/static/cart-empty-editorial.webp" mode="aspectFill" aria-hidden="true" />
        <view class="cart-hero-scrim" aria-hidden="true" />
        <view class="cart-hero-content">
          <view class="cart-hero-badge">
            <text class="cart-badge-star">✦</text>
            <text class="cart-badge-text">拼宠宠 · 线上超市</text>
          </view>
          <text class="cart-empty-title">购物车还是空的</text>
          <text class="cart-empty-sub">把毛孩子心仪的好物装进来吧</text>
          <button class="cart-shop-btn" hover-class="cart-btn-pressed" @tap="shop">去线上超市逛逛 ›</button>
        </view>
      </view>
    </view>
    <view v-else class="cart-groups">
      <view v-for="group in groups" :key="group.storeId || 'other'" class="cart-list">
        <view class="cart-store">
          <button class="cart-checkbox cart-store-checkbox" :aria-label="'选择' + group.label + '的全部商品'"
            :aria-pressed="group.checked" :disabled="busy || !group.eligible.length" @tap="toggleGroup(group)">
            <text :class="['cart-checkmark', {checked:group.checked,partial:group.partial}]">{{ group.checked ? '✓' : group.partial ? '−' : '' }}</text>
          </button>
          <button v-if="group.storeId" class="text-button cart-store-name" @tap="go('storefront',{id:group.storeId})">
            <UiIcon name="entry-shop" :size="15" /><text>{{ group.label }}</text><UiIcon name="right" :size="12" />
          </button>
          <text v-else class="cart-store-name">{{ group.label }}</text>
          <text v-if="!group.eligible.length" class="cart-unavailable">暂不可在线结算</text>
        </view>
        <view v-for="cartItem in group.items" :key="cartLineKey(cartItem)" class="cart-item">
          <button class="cart-checkbox" :aria-label="'勾选' + cartItem.title" :aria-pressed="selected.has(cartLineKey(cartItem))" :disabled="busy || unavailable.has(cartItem.itemId)"
            @tap="toggleSelected(cartLineKey(cartItem))">
            <text :class="['cart-checkmark', { checked: selected.has(cartLineKey(cartItem)) }]">{{ selected.has(cartLineKey(cartItem)) ? '✓' : '' }}</text>
          </button>
          <button class="cart-photo" :aria-label="'查看' + cartItem.title" @tap="product(cartItem.itemId)">
            <image v-if="cartItem.skuId && cartItem.skuHasImage && !coverErrors.has(cartLineKey(cartItem))"
              :src="productSkuImage(cartItem.itemId, cartItem.skuId)" mode="aspectFill" lazy-load @error="coverErrors.add(cartLineKey(cartItem))" />
            <image v-else-if="cartItem.hasCover !== false && cartItem.hasCover !== 0 && !coverErrors.has(cartItem.itemId)"
              :src="productCover(cartItem.itemId)" mode="aspectFill" lazy-load @error="coverErrors.add(cartItem.itemId)" />
            <UiIcon v-else name="entry-shop" :size="23" />
          </button>
          <view class="cart-item-details">
            <view @tap="product(cartItem.itemId)">
              <text class="cart-item-title">{{ cartItem.title }}</text>
              <text class="cart-item-spec">{{ cartItem.skuName || '标准规格' }}</text>
            </view>
            <text v-if="group.eligible.length && unavailable.has(cartItem.itemId)" class="cart-unavailable">暂不可在线结算</text>
            <view class="cart-item-meta">
              <text class="cart-price">{{ money(cartItem.unitCents) }}</text>
              <view class="cart-stepper" role="group" :aria-label="cartItem.title + '数量'">
                <button class="cart-minus" :aria-label="cartItem.quantity === 1 ? '移除' + cartItem.title : '减少数量'" :disabled="busy"
                  @tap="quantity(cartLineKey(cartItem), cartItem.quantity - 1)">−</button>
                <text class="cart-quantity">{{ cartItem.quantity }}</text>
                <button class="cart-plus" aria-label="增加数量" :disabled="busy || cartItem.quantity >= 99"
                  @tap="quantity(cartLineKey(cartItem), cartItem.quantity + 1)">＋</button>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>
    <view v-if="cart.items.length" class="cart-summary">
      <button class="cart-checkbox cart-select-all" :aria-pressed="allSelected" :disabled="busy || !payable.length" @tap="toggleAll">
        <text :class="['cart-checkmark', { checked: allSelected }]">{{ allSelected ? '✓' : '' }}</text>
        <text>全选</text>
      </button>
      <view class="cart-totals"><text>{{ percent<100 ? '主理人 '+percent/10+' 折' : '合计' }}</text><text class="cart-total">{{ money(total) }}</text></view>
      <button id="cart-checkout" class="primary cart-checkout" :disabled="busy || !selectedItems.length" @tap="order">
        {{ busy ? '支付确认中…' : selectedItems.length ? '微信支付（' + selectedItems.length + '）' : '结算' }}
      </button>
    </view>
  </view>
</template>
<style scoped>
.cart-page {
  background: #fffdf8;
}
.cart-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 14px;
  padding: 2px 2px 0;
}
.cart-head-title {
  color: #193729;
  font-size: 22px;
  font-weight: 850;
  letter-spacing: -0.3px;
}
.cart-head-count {
  color: #778175;
  font-size: 12px;
  font-weight: 600;
}

.cart-empty-stage {
  padding-top: 8px;
}
.cart-hero-card {
  position: relative;
  width: 100%;
  height: 416px;
  overflow: hidden;
  border: 1px solid #e6dac2;
  border-radius: 24px;
  background: #f5eee0;
  box-shadow: 0 16px 34px -22px rgba(84, 62, 28, 0.32);
}
.cart-hero-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
/* 上半通透展示晨光萌宠与空藤篮，底部暖奶油柔光承托精简文字 */
.cart-hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(255, 250, 240, 0) 0%,
    rgba(255, 250, 240, 0) 52%,
    rgba(255, 249, 238, 0.78) 72%,
    rgba(255, 249, 237, 0.96) 90%,
    rgba(255, 249, 237, 0.99) 100%
  );
  pointer-events: none;
}
.cart-hero-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  text-align: center;
  width: 100%;
  height: 100%;
  padding: 20px 24px 26px;
  box-sizing: border-box;
}
.cart-hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2.5px 10px;
  margin-bottom: 8px;
  border-radius: 999px;
  background: linear-gradient(135deg, #1d4a36 0%, #143627 100%);
  box-shadow: 0 4px 10px -6px rgba(18, 52, 36, 0.55);
}
.cart-badge-star {
  color: #f6d78e;
  font-size: 9px;
  line-height: 1;
}
.cart-badge-text {
  color: #fae5b1;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.3px;
  line-height: 15px;
}
.cart-empty-title {
  color: #193729;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: -0.2px;
  line-height: 1.25;
}
.cart-empty-sub {
  margin-top: 5px;
  color: #6b5f4b;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
}
.cart-shop-btn {
  margin-top: 16px;
  min-width: 186px;
  height: 44px;
  padding: 0 26px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #1d4a36 0%, #285f46 100%);
  color: #fae5b2;
  font-size: 14.5px;
  font-weight: 850;
  line-height: 44px;
  letter-spacing: 0.2px;
  box-shadow: 0 10px 22px -12px rgba(20, 58, 39, 0.65);
  transition: transform 0.14s ease;
}
.cart-shop-btn::after { border: 0; }
.cart-btn-pressed { transform: scale(0.97); }
@media (max-width: 350px) {
  .cart-hero-card { height: 376px; }
}
.screen.tab-screen.cart-with-checkout { padding-bottom: calc(131px + env(safe-area-inset-bottom, 0px)); }
.cart-list {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--paper);
}
.cart-list + .cart-list { margin-top: 10px; }
.cart-store { display:flex; align-items:center; gap:7px; padding:2px 10px 0 3px; }
.cart-unavailable { flex:none; margin-left:auto; color:var(--muted); font-size:11px; }
.cart-checkbox[disabled] { opacity:0.45; }
.cart-store-name { display:flex; align-items:center; gap:6px; min-width:0; color:var(--ink); font-size:14px; font-weight:800; }
button.cart-store-name { min-height:40px; padding:0; color:var(--ink); }
.cart-store-name text { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cart-item {
  display: grid;
  grid-template-columns: 36px 72px minmax(0,1fr);
  align-items: center;
  gap: 7px;
  padding: 12px 10px 12px 3px;
}
.cart-item + .cart-item { border-top: 1px solid var(--border); }
.cart-checkbox, .cart-photo, .cart-stepper button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
}
.cart-checkbox { min-width: 36px; height: 44px; color: var(--muted); font-size: 12px; }
.cart-checkmark {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 1px solid #bcb5a6;
  border-radius: 7px;
  color: var(--ink);
  font-size: 13px;
}
.cart-checkmark.checked { border-color: var(--accent-strong); background: var(--accent-strong); color: var(--paper); }
.cart-checkmark.partial { border-color: var(--accent-strong); background: var(--accent-soft); color: var(--accent-ink); }
.cart-photo {
  width: 72px;
  height: 72px;
  overflow: hidden;
  border-radius: 8px;
  background: var(--accent-soft);
}
.cart-photo image { display: block; width: 100%; height: 100%; }
.cart-item-details { align-self: stretch; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; padding: 1px 0; }
.cart-item-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--ink);
  font-size: 14px;
  font-weight: 750;
}
.cart-item-spec {
  display: block;
  margin: 3px 0 5px;
  color: var(--muted);
  font-size: 12px;
  line-height: 16px;
  overflow-wrap: anywhere;
}
.cart-item-meta { display: flex; align-items: center; justify-content: space-between; gap: 4px; flex-wrap: wrap; }
.cart-price, .cart-total { white-space: nowrap; color: #a94b20; font-weight: 850; font-variant-numeric: tabular-nums; }
.cart-price { font-size: 16px; }
.cart-stepper {
  display: flex;
  flex: none;
  align-items: center;
  min-height: 32px;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--ink);
}
.cart-stepper button { width: 29px; height: 32px; font-size: 14px; }
.cart-quantity { min-width: 24px; padding: 0 2px; border-inline: 1px solid var(--border); text-align: center; font-variant-numeric: tabular-nums; }
.cart-summary {
  position: fixed;
  z-index: 29;
  right: 0;
  bottom: calc(53px + env(safe-area-inset-bottom, 0px));
  left: 0;
  display: flex;
  align-items: center;
  gap: 9px;
  max-width: 500px;
  min-height: 62px;
  margin: auto;
  padding: 8px 14px;
  border-top: 1px solid var(--border);
  background: var(--paper);
  box-shadow: 0 -4px 12px rgba(38, 51, 36, .04);
}
.cart-select-all { flex: none; gap: 5px; }
.cart-totals { display: flex; flex: 1; align-items: baseline; justify-content: flex-end; flex-wrap: wrap; gap: 0 5px; color: var(--muted); font-size: 12px; }
.cart-total { font-size: 18px; }
.cart-summary .cart-checkout { flex: none; min-width: 78px; min-height: 42px; padding: 7px 10px; border-radius: 21px; }
</style>
