<script setup lang="ts">
import { ref } from 'vue'
import { dailyPoints } from '../../../../shared/partners.mjs'
import { api, confirm, go, toast, user } from '../../lib/client'
import { newOrderKey } from '../../lib/cart'
import { pageLoad, submitAction } from '../../lib/page'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'

interface Reward {id:string;title:string;provider:string;points:number;skuId:string|null;skuName:string|null;unitCents:number}
interface Summary {balance:number;checkedIn:boolean;items:Reward[]}
const summary = ref<Summary|null>(null)
const {error,loading,refresh} = pageLoad(async () => {
  if (user.value) summary.value = await api<Summary>('/h5/catalog/partners/rewards')
}, () => {summary.value=null})
const {error:submitError,busy,run} = submitAction()
function checkin() {
  return run(async () => {
    await api('/h5/catalog/partners/checkin','POST')
    await refresh()
    toast('今日已签到')
  })
}
function redeem(item:Reward) {
  return run(async () => {
    const owner = user.value?.id
    if (!owner || !await confirm('兑换商品','使用 '+item.points+' 积分兑换「'+item.title+(item.skuName?' · '+item.skuName:'')+'」？')) return
    if (owner!==user.value?.id) return
    const key = ['petcloud.redeem',owner,item.id,item.skuId??'',item.points,item.unitCents].join('.')
    const requestKey = uni.getStorageSync(key) || newOrderKey()
    uni.setStorageSync(key,requestKey)
    await api('/h5/orders','POST',{requestKey,points:item.points,items:[{itemId:item.id,skuId:item.skuId,quantity:1,unitCents:item.unitCents}]})
    uni.removeStorageSync(key)
    toast('商品已兑换，可在订单中查看')
    await refresh()
  })
}
</script>
<template>
  <view class="screen rewards-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading && !summary" :error="error" @retry="refresh"/>
      <template v-if="summary">
        <view class="checkin-card">
          <view><text class="balance-label">我的积分</text><text class="balance">{{ summary.balance }}</text></view>
          <button class="primary" :disabled="busy || summary.checkedIn" @tap="checkin">{{ summary.checkedIn ? '今日已签到' : '签到 +'+dailyPoints }}</button>
        </view>
        <view class="spread"><text class="heading">积分兑商品</text><button class="text-button" @tap="go('order-list')">查看订单</button></view>
        <text v-if="submitError" class="error">{{ submitError }}</text>
        <text v-if="!summary.items.length" class="empty">暂无可兑换商品</text>
        <view v-for="item in summary.items" :key="item.id+':'+item.skuId" class="card reward-item">
          <view class="grow"><text class="heading">{{ item.title }}</text><text class="sub">{{ [item.provider,item.skuName].filter(Boolean).join(' · ') }}</text><text class="cost">{{ item.points }} 积分</text></view>
          <button class="small" :disabled="busy || summary.balance<item.points" @tap="redeem(item)">{{ summary.balance<item.points?'积分不足':'兑换' }}</button>
        </view>
      </template>
    </template>
  </view>
</template>
<style scoped>
.rewards-page { padding-top:18px; }
.checkin-card { background:#e4efda;border-radius:20px;padding:22px 18px;display:flex;align-items:center;justify-content:space-between;margin-bottom:20px; }
.balance-label,.balance,.cost {display:block;} .balance {font-size:38px;font-weight:750;color:#355637;}
.reward-item {display:flex;align-items:center;justify-content:space-between;gap:10px;} .cost {font-weight:650;color:#476644;margin-top:5px;}
</style>
