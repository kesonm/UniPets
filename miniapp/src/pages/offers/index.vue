<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { ref, watch } from 'vue'
import { onLoad, onReachBottom, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { loadOffers, offerImage, openOffer, placements, type Offer, type OfferKind, type Placement } from '../../lib/promotions'
import { message } from '../../lib/client'
import { money } from '../../lib/cart'

const placement = ref<Placement>('deal')
const kind = ref<OfferKind|''>('')
const kinds = [{id:'',label:'全部'},{id:'product',label:'商品'},{id:'service',label:'服务'}] as const
const items = ref<Offer[]>([])
const busy = ref(false)
const error = ref('')
const more = ref(false)
let page = 1
let revision = 0
async function load(reset = false) {
  if (!reset && busy.value) return
  const current = ++revision
  if (reset) { items.value = []; more.value = false; page = 1 }
  busy.value = true
  error.value = ''
  try {
    const result = await loadOffers(placement.value,kind.value || undefined,page)
    if (revision === current) { items.value.push(...result.items); more.value = result.hasMore; page++ }
  } catch (cause) { if (revision === current) error.value = message(cause) }
  finally { if (revision === current) busy.value = false }
}
onLoad(options => {
  placement.value = options?.placement === 'hot' ? 'hot' : 'deal'
  uni.setNavigationBarTitle({title:placements[placement.value]})
  void load(true)
})
watch(kind, () => load(true))
onReachBottom(() => { if (more.value) void load() })

const share = publicShare('offers', () => ({title:placements[placement.value],params:{placement:placement.value}}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>
<template>
  <view :class="['screen', 'offers', placement]">
    <view class="offers-toolbar">
      <view class="filters" role="group" aria-label="筛选商品或服务">
        <button v-for="filter in kinds" :key="filter.label" :class="['filter', {active:kind===filter.id}]"
          :aria-pressed="kind===filter.id" @tap="kind=filter.id">{{ filter.label }}</button>
      </view>
      <TimelineShare inline />
    </view>

    <view v-if="items.length" class="catalog">
      <button v-for="item in items" :key="item.id" class="offer" @tap="openOffer(item)">
        <view class="cover-wrap"><image class="cover" :src="offerImage(item)" mode="aspectFill" lazy-load /></view>
        <view class="copy">
          <text class="item-type">{{ item.kind==='product'?'商品':'服务' }}</text>
          <text class="item-title">{{ item.title }}</text>
          <text v-if="item.provider" class="provider">{{ item.provider }}</text>
          <view class="price-row">
            <text :class="['price',{ inquiry:item.priceCents===null }]">{{ item.priceCents===null?'到店咨询':money(item.priceCents) }}</text>
            <text v-if="item.referenceCents" class="original">{{ money(item.referenceCents) }}</text>
          </view>
        </view>
      </button>
    </view>

    <view v-if="error || busy || !items.length" :class="['state',{inline:items.length}]">
      <image v-if="!items.length" class="state-art" :src="placement==='deal'?'/static/icons/channel-shop.png':'/static/icons/channel-services.png'" mode="aspectFit" />
      <template v-if="error">
        <text class="state-title">{{ items.length?'更多内容加载失败':'暂时无法读取'+placements[placement] }}</text>
        <text class="state-detail">{{ error }}</text>
        <button class="state-action" @tap="load()">重新加载</button>
      </template>
      <text v-else-if="busy" class="state-title">正在读取…</text>
      <text v-else class="state-title">今天暂无{{ placements[placement].slice(2) }}{{ kind==='service'?'服务':kind==='product'?'商品':'项目' }}</text>
    </view>
    <button v-else-if="more" class="more" @tap="load()">查看更多</button>
  </view>
</template>
<style scoped>
.offers { min-height:100vh; padding:16px 16px calc(70px + env(safe-area-inset-bottom)); background:#faf8f2; color:#283c32; }
.offers-toolbar { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin:0 0 18px; }
.filters { display:flex; align-items:center; gap:2px; padding:3px; border:1px solid #e4e1d6; border-radius:24px; background:#f0eee5; }
.filter { min-width:51px; min-height:34px; padding:5px 12px; border:0; border-radius:20px; background:transparent; color:#62675e; font-size:13px; font-weight:550; }
.filter.active { background:#344d40; color:#fffdf5; font-weight:700; }
.catalog { display:flex; flex-direction:column; gap:12px; }
.offer { display:flex; align-items:stretch; gap:15px; width:100%; min-width:0; min-height:117px; margin:0; padding:9px; text-align:left; border:1px solid #e6e3d8; border-radius:18px; background:#fffcf6; }
.cover-wrap { flex:none; align-self:stretch; width:99px; border-radius:12px; overflow:hidden; position:relative; background:#ece9df; }
.cover { position:absolute; inset:0; width:100%; height:100%; }
.copy { display:flex; flex:1; flex-direction:column; align-items:flex-start; min-width:0; padding:3px 5px 3px 0; }
.item-type { font-size:10px; font-weight:700; color:#995238; line-height:16px; }
.hot .item-type { color:#4e7163; }
.item-title { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; margin:2px 0 3px; font-size:16px; line-height:1.35; font-weight:720; color:#233b31; }
.provider { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#696d63; font-size:12px; font-weight:400; }
.price-row { display:flex; align-items:baseline; flex-wrap:wrap; gap:7px; margin-top:auto; padding-top:8px; }
.price { font-family:Georgia,'Times New Roman',serif; font-size:24px; font-weight:700; line-height:1.05; color:#a34e33; }
.price.inquiry { font-family:inherit; font-size:14px; }
.original { font-size:11px; color:#827c70; font-weight:400; text-decoration:line-through; }
.state { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:9px; min-height:235px; padding:30px 20px; border:1px solid #e6e3d8; border-radius:20px; background:#fffcf6; }
.state.inline { min-height:70px; margin-top:12px; }
.state-art { width:58px; height:58px; margin-bottom:4px; }
.state-title { color:#394c41; font-size:15px; font-weight:650; }
.state-detail { max-width:100%; overflow-wrap:anywhere; font-size:12px; color:#766b5e; }
.state-action,.more { border-radius:20px; font-size:13px; }
.state-action { min-height:36px; margin-top:6px; padding:7px 18px; border:0; color:#fffaf0; background:#395543; }
.more { margin:12px auto; background:transparent; color:#4c624e; border-color:#d9ddd0; }
</style>
