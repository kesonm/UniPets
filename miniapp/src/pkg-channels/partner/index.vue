<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { defaultOffers, getHostOffers } from '../../lib/partner-offers'
import type { HostTier } from '../../../../shared/partners.mjs'
import { api, confirm, toast, user } from '../../lib/client'
import { pageLoad, submitAction } from '../../lib/page'

import LoginDialog from '../../components/LoginDialog.vue'

const labels = {franchise:'招商加盟', creator:'达人入驻', host:'主理人入驻'}
type Kind = keyof typeof labels
const kind = ref<Kind>('franchise')
onLoad(query => {
  if (query?.type==='host' || query?.type==='creator') kind.value = query.type
  if (query?.tier==='star' || query?.tier==='platinum' || query?.tier==='diamond') tier.value = query.tier
  uni.setNavigationBarTitle({title:labels[kind.value]})
})
const name = ref('')
const phone = ref('')
const note = ref('')
const tier = ref<HostTier>('star')
const newAccount = () => ({platform:'',handle:'',followers:''})
const accounts = ref([newAccount()])
const totalFollowers = computed(() => accounts.value.reduce((sum,a) => sum + (Number(a.followers)||0),0))
const offers = ref(defaultOffers)
const selectedPlan = computed(() => offers.value.find(p => p.id===tier.value)!)
const loginOpen = ref(false)
interface Application {status:'pending'|'approved'|'rejected'|'paused'|'revoked';percent:number; reviewNote:string; feeCents:number; tier:HostTier|null;giftContents:string;deliveryNote:string}
const record = ref<Application|null>(null)
const memberLevel = computed(() => offers.value.find(p => p.id===record.value?.tier)?.label)
const contents = computed(() => selectedPlan.value.contents)
const url = () => '/h5/catalog/partners/application/'+kind.value
let formOwner = user.value?.id
const {loading,error,refresh} = pageLoad(async () => {
  if (kind.value==='host') offers.value=await getHostOffers()
  if (user.value) record.value = (await api<{application:Application|null}>(url())).application
}, () => {
  record.value=null
  // Keep this page's guest draft on its first sign-in, never across accounts.
  const guestLogin = !formOwner && !!user.value
  formOwner = user.value?.id
  loginOpen.value=false
  submitError.value=''
  if (guestLogin) return
  name.value=''
  phone.value=''
  note.value=''
  tier.value='star'
  accounts.value=[newAccount()]
})
const {busy,error:submitError,run} = submitAction()
function apply() {
  if (!user.value) { loginOpen.value=true; return }
  return run(async () => {
    if (!name.value.trim() || !/^[+\d][\d ()-]{5,30}\d$/.test(phone.value.trim())) throw new Error('请填写联系人及有效联系电话')
    if (kind.value==='creator' && accounts.value.some(a => !a.platform.trim() || !a.handle.trim() || !/^\d{1,10}$/.test(a.followers))) {
      throw new Error('请完整填写平台、账号和粉丝数')
    }
    const offer = selectedPlan.value
    const owner = user.value?.id
    if (kind.value==='host' && !await confirm('申请'+offer.label,'礼包金额 ¥'+offer.priceCents/100+'，商品 '+offer.percent/10+' 折。工作人员将通过联系电话核对款项及礼包交付。')) return
    if (!owner || user.value?.id!==owner) return
    await api(url(),'POST',{
      name:name.value,phone:phone.value,note:note.value,
      ...(kind.value==='host' && {tier:offer.id,giftContents:offer.contents,expectedFee:offer.priceCents,expectedPercent:offer.percent}),
      ...(kind.value==='creator' && {accounts:accounts.value.map(a => ({...a,followers:Number(a.followers)}))}),
    })
    toast('申请已提交')
    await refresh()
  })
}

const share = publicShare('partner', () => ({title:labels[kind.value],params:{type:kind.value}}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>
<template>
  <view class="screen partner-page">
    <view class="section-bar">
      <view class="section-name">
        <image :src="'/static/icons/channel-'+(kind==='host'?'shop':kind)+'.png'" mode="aspectFit" aria-hidden="true"/>
        <text>{{ kind==='host'?(record&&record.status!=='rejected'?'主理人权益':'选择主理人礼包'):kind==='creator'?'创作者申请':'合作申请' }}</text>
      </view>
    </view>

    <view v-if="kind==='host' && !error && !loading && (!record || record.status==='rejected')" class="plans" role="group" aria-label="主理人产品礼包">
      <button v-for="p in offers" :key="p.id"
        :class="['plan',p.id,{chosen:tier===p.id}]"
        :disabled="busy" :aria-pressed="tier===p.id" @tap="tier=p.id">
        <text class="tier">{{ p.label }}</text>
        <view class="price-row"><text class="yuan">¥</text><text class="price">{{ p.priceCents/100 }}</text></view>
        <view class="benefit"><text>商品 {{ p.percent/10 }} 折</text>
          <text v-if="tier===p.id" class="selection" aria-hidden="true">✓</text>
        </view>
      </button>
    </view>

    <view v-if="error || loading" class="surface state">
      <text class="state-title">{{ error?'暂时无法读取入驻信息':'正在读取…' }}</text>
      <text v-if="error" class="hint">{{ error }}</text>
      <button v-if="error" class="retry" @tap="refresh">重新加载</button>
    </view>
    <view v-if="record" :class="['surface','status',record.status]">
      <text class="state-title">{{ record.status==='paused' ? '权益已暂停' : record.status==='revoked' ? '身份已撤销' : record.status==='approved' ? '入驻已通过' : record.status==='pending' ? (kind==='host' ? '等待核款与开通' : '申请审核中') : '申请已退回' }}</text>
      <text v-if="kind==='host' && record.status==='pending'" class="hint">礼包金额 ¥{{ record.feeCents/100 }}，请留意工作人员来电。核款后，商品折扣将自动在结算时生效。</text>
      <text v-if="kind==='host' && record.status==='approved'" class="hint">{{ memberLevel }} · 商品 {{ record.percent/10 }} 折</text>
      <text v-if="record.giftContents"  class="hint">礼包商品 · {{ record.giftContents }}</text>
      <text v-if="kind==='host' && record.status==='approved'" class="hint">{{ record.deliveryNote ? '礼包交付 · '+record.deliveryNote : '礼包待交付' }}</text>
      <text v-if="record.reviewNote" class="hint">{{ record.reviewNote }}</text>
    </view>

    <view v-if="!loading && !error && (!record || record.status==='rejected')" class="surface form">
      <text v-if="kind==='host'" class="gift-note">{{ contents ? '礼包商品 · '+contents : '礼包商品与交付方式由工作人员联系确认。' }}</text>
      <view class="field-group"><text class="field-label">联系人</text><input v-model="name" maxlength="80" placeholder="如何称呼你" placeholder-style="color:#858477"/></view>
      <view class="field-group"><text class="field-label">联系电话</text><input v-model="phone" maxlength="32" placeholder="运营人员将通过此号码联系你" placeholder-style="color:#858477"/></view>
      <view v-if="kind==='creator'" class="field-group account-group">
        <view class="accounts-title"><text class="field-label">平台账号</text><text class="total">综合粉丝数 {{ totalFollowers }}</text></view>
        <view v-for="(account,i) in accounts" :key="i" class="platform">
          <view class="platform-row">
            <input v-model="account.platform" maxlength="40" aria-label="平台名称" placeholder="平台名称" placeholder-style="color:#858477"/>
            <input v-model="account.followers" type="number" maxlength="10" aria-label="粉丝数" placeholder="粉丝数" placeholder-style="color:#858477"/>
          </view>
          <input v-model="account.handle" maxlength="100" aria-label="账号或主页标识" placeholder="账号或主页标识" placeholder-style="color:#858477"/>
          <button v-if="accounts.length>1" class="remove-link" @tap="accounts.splice(i,1)">移除此账号</button>
        </view>
        <button v-if="accounts.length<10" class="add-account" @tap="accounts.push(newAccount())">＋ 添加平台账号</button>
      </view>
      <view class="field-group"><view class="accounts-title"><text class="field-label">{{ kind==='creator' ? '达人简介' : kind==='franchise' ? '合作意向' : '礼包需求' }}</text><text class="optional">选填</text></view>
        <textarea v-model="note" maxlength="600" :placeholder="kind==='franchise' ? '意向城市、经营品类、合作方式' : '填写补充信息'" placeholder-style="color:#858477"/>
      </view>
      <text v-if="submitError" class="form-error">{{ submitError }}</text>
      <button class="apply" :loading="busy" :disabled="busy" @tap="apply">{{ kind==='host' ? '申请礼包 · ¥'+selectedPlan.priceCents/100 : '提交入驻申请' }}</button>
    </view>
    <LoginDialog v-if="loginOpen" @close="loginOpen=false"/>
  </view>
</template>
<style scoped>
.partner-page { min-height:100vh; padding:15px 16px calc(65px + env(safe-area-inset-bottom)); background:#faf8f2; color:#293c31; }
.section-bar,.section-name,.accounts-title { display:flex; align-items:center; }
.section-bar,.accounts-title { justify-content:space-between; gap:10px; }
.section-bar { margin:0 0 15px; }
.section-name { gap:7px; font-size:18px; font-weight:720; letter-spacing:.25px; }
.section-name image { width:37px; height:37px; }
.plans { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:7px; margin:0 0 15px; }
.plan { display:flex; flex-direction:column; align-items:flex-start; min-width:0; height:115px; padding:12px 9px 0; margin:0; text-align:left; border:1px solid transparent; border-radius:13px; }
.plan.star { background:#f4e3ba; color:#604322; border-color:#dec794; }
.plan.platinum { background:#dce8dd; color:#385544; border-color:#bfcfc0; }
.plan.diamond { background:#e6dfed; color:#5a496c; border-color:#d1c6dc; }
.plan.chosen { box-shadow:inset 0 0 0 1px currentColor; border-color:currentColor; }
.plan[disabled] { opacity:.82; }
.plan.chosen[disabled] { opacity:1; }
.tier { font-size:12px; line-height:1.5; font-weight:680; }
.price-row { display:flex; align-items:baseline; gap:2px; margin:4px 0 auto; font-family:Georgia,'Times New Roman',serif; font-weight:700; }
.yuan { font-size:13px; }
.price { font-size:25px; line-height:1.2; letter-spacing:-.75px; }
.benefit { display:flex; align-items:center; justify-content:space-between; align-self:stretch; gap:2px; min-height:32px; border-top:1px solid rgba(90,74,47,.15); font-size:11px; font-weight:600; }
.selection { display:flex; align-items:center; justify-content:center; width:12px; height:12px; flex:none; border-radius:50%; background:#375341; color:#fff9e9; font-size:9px; }
.surface { padding:18px 16px; border:1px solid #e4e1d5; border-radius:18px; background:#fffdf7; }
.state,.status { display:flex; flex-direction:column; align-items:flex-start; gap:7px; margin:0 0 12px; }
.state-title { font-weight:700; font-size:16px; color:#364b3b; }
.hint { color:#686a5d; font-size:13px; line-height:1.65; }
.status.approved { border-color:#c1d4bd; background:#eef3e9; }
.status.rejected { border-color:#e1c5b9; background:#fbefea; }
.retry,.add-account { border:1px solid #d0d7c7; background:#f2f4e9; color:#425a43; font-size:12px; border-radius:16px; min-height:34px; }
.form { display:flex; flex-direction:column; gap:18px; }
.gift-note { font-size:12px; color:#71674f; line-height:1.6; border-bottom:1px solid #ebe6d8; padding-bottom:14px; }
.field-group,.platform { display:flex; flex-direction:column; gap:7px; }
.field-label { font-size:14px; font-weight:650; color:#334637; }
.form input,.form textarea { width:100%; min-width:0; border-radius:9px; border:1px solid #dfdecf; background:#f8f7f0; color:#27382d; font-size:14px; }
.form input { height:43px; padding:0 11px; }
.form textarea { height:96px; padding:10px 11px; }
.optional,.total { color:#74786a; font-size:11px; }
.platform { padding:9px; border:1px solid #e7e4d8; border-radius:12px; }
.platform-row { display:grid; grid-template-columns:3fr 2fr; gap:7px; }
.remove-link { align-self:flex-end; border:0; background:transparent; padding:3px; color:#9a5840; font-size:11px; }
.add-account { align-self:flex-start; padding:6px 12px; }
.apply { width:100%; min-height:45px; border:0; border-radius:11px; background:#344f3e; color:#fffdf2; font-size:15px; font-weight:650; }
.form-error { padding:9px 11px; color:#99452e; background:#fbefe6; border-radius:8px; font-size:12px; }
</style>
