<script setup lang="ts">
import { ref, watch } from 'vue'
import { api } from '../lib/api'
import { hostPlans, type HostTier } from '../../shared/partners.mjs'
const labels = {creator:'达人入驻',franchise:'招商加盟',host:'主理人礼包'}
interface Application {
  id:string;kind:keyof typeof labels;name:string;phone:string;tier:HostTier|null;note:string;reviewNote:string;
  feeCents:number;giftContents:string;deliveryNote:string;accounts:{platform:string;handle:string;followers:number}[]
}
interface Good {id:string;title:string;provider:string;points:number|null}
const tab = ref<'applications'|'goods'|'gifts'>('applications')
const gifts=ref<Partial<Record<HostTier,string>>>({})
const status = ref('pending')
const q = ref('')
const applications = ref<Application[]>([])
const goods = ref<Good[]>([])
const notes = ref<Record<string,string>>({})
const refs = ref<Record<string,string>>({})
const page = ref(1)
const more = ref(false)
const busy = ref(false)
const error = ref('')
let seq = 0
async function load() {
  const version = ++seq
  error.value=''
  busy.value=true
  applications.value=[]
  goods.value=[]
  try {
    if (tab.value==='applications') {
      const list = await api<{items:Application[];hasMore:boolean}>('/admin/partners/applications?status='+status.value+'&page='+page.value)
      if (seq!==version) return
      applications.value=list.items
      more.value=list.hasMore
    } else if(tab.value==='gifts') {
      const data=await api<{items:{tier:HostTier;contents:string}[]}>('/admin/partners/gifts')
      if(seq!==version) return
      gifts.value=Object.fromEntries(data.items.map(g=>[g.tier,g.contents]))
      more.value=false
    } else {
      const list = await api<{items:Good[];hasMore:boolean}>('/admin/partners/goods?q='+encodeURIComponent(q.value)+'&page='+page.value)
      if (seq!==version) return
      goods.value=list.items
      more.value=list.hasMore
    }
  } catch(e) {if (seq===version) error.value = e instanceof Error? e.message:'暂时无法加载'}
  finally {if(seq===version) busy.value=false}
}
watch([tab,status],() => {page.value=1; void load()},{immediate:true})
async function save(path:string,method:string,body:unknown) {
  if(busy.value) return
  busy.value=true
  try { await api('/admin/partners/'+path,{method,body}); await load() }
  catch(e) {error.value=e instanceof Error ? e.message:'保存失败'}
  finally {busy.value=false}
}
function review(item:Application,decision:'approved'|'rejected') {
  if (item.kind==='host' && decision==='approved' && !window.confirm('已核实足额收款 ¥'+item.feeCents/100+'？确认后开通此账号的商品折扣。')) return
  return save('applications/'+item.id,'POST',{status:decision,note:notes.value[item.id]??'',reference:refs.value[item.id]??''})
}
function move(n:number) {page.value+=n; void load()}
</script>
<template>
  <section class="admin-panel partners-panel">
    <div class="admin-section-tabs">
      <button class="admin-button" :class="{'admin-primary':tab==='applications'}" @click="tab='applications'">入驻审核</button>
      <button class="admin-button" :class="{'admin-primary':tab==='goods'}" @click="tab='goods'">兑换商品</button>
      <button class="admin-button" :class="{'admin-primary':tab==='gifts'}" @click="tab='gifts'">主理人礼包</button>
      <select v-if="tab==='applications'" v-model="status" aria-label="申请状态"><option value="pending">待审核</option><option value="approved">已通过</option><option value="rejected">已退回</option></select>
      <form v-else-if="tab==='goods'" @submit.prevent="page=1; load()"><input v-model="q" aria-label="搜索商品名称" placeholder="搜索商品名称"><button class="admin-button">搜索</button></form>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <article v-for="item in applications" :key="item.id">
      <h3>{{ labels[item.kind] }} · {{ item.name }}</h3>
      <p>{{ item.phone }} {{ item.note }}</p>
      <p v-if="item.kind==='host'">{{ hostPlans.find(p=>p.id===item.tier)?.label }} · ¥{{ item.feeCents/100 }}</p>
      <p v-if="item.giftContents">{{ item.giftContents }}</p>
      <template v-if="item.kind==='creator'"><p>综合粉丝量 {{ item.accounts.reduce((n,a)=>n+a.followers,0) }}</p>
        <p v-for="a in item.accounts" :key="a.platform+':'+a.handle">{{ a.platform }} · {{ a.handle }} · {{ a.followers }} 粉丝</p>
      </template>
      <template v-if="status==='pending'">
        <input v-if="item.kind==='host'" v-model="refs[item.id]" maxlength="120" aria-label="收款流水号" placeholder="核款后填写收款流水号">
        <input v-model="notes[item.id]" maxlength="300" aria-label="审核备注" placeholder="审核备注，退回时必填">
        <button class="admin-button admin-primary" :disabled="busy" @click="review(item,'approved')">{{ item.kind==='host'?'确认收款并开通':'通过' }}</button>
        <button class="admin-button" :disabled="busy" @click="review(item,'rejected')">退回</button>
      </template>
      <p v-else-if="item.reviewNote">{{ item.reviewNote }}</p>
      <template v-if="item.kind==='host' && status==='approved'">
        <p v-if="item.deliveryNote">已交付 · {{ item.deliveryNote }}</p>
        <form v-else @submit.prevent="save('applications/'+item.id+'/fulfill','POST',{note:notes[item.id]})">
          <input v-model="notes[item.id]" required maxlength="180" aria-label="快递单号或交付说明" placeholder="快递单号或交付说明"/>
          <button class="admin-button" :disabled="busy">记录礼包交付</button>
        </form>
      </template>
    </article>
    <article v-for="item in goods" :key="item.id">
      <h3>{{ item.title }}</h3><p>{{ item.provider }}</p>
      <form @submit.prevent="save('goods/'+item.id,'PUT',{points:item.points||null})">
        <input v-model.number="item.points" type="number" min="1" max="1000000" aria-label="兑换积分" placeholder="积分，留空停用">
        <button class="admin-button" :disabled="busy">保存</button>
      </form>
    </article>
    <template v-if="tab==='gifts'">
      <article v-for="p in hostPlans" :key="p.id">
        <h3>{{ p.label }} · ¥{{ p.priceCents/100 }}</h3>
        <form @submit.prevent="save('gifts/'+p.id,'PUT',{contents:gifts[p.id]??''})">
          <textarea v-model="gifts[p.id]" maxlength="500" aria-label="礼包商品明细" placeholder="填写随礼包交付的商品名称、规格与数量"/>
          <button class="admin-button" :disabled="busy">保存明细</button>
        </form>
      </article>
    </template>
    <p v-else-if="!busy && !error && !goods.length && !applications.length">暂无记录</p>
    <nav v-if="tab!=='gifts'" class="admin-section-tabs" aria-label="合作与积分分页">
      <button class="admin-button" :disabled="busy || page===1" @click="move(-1)">上一页</button>
      <button class="admin-button" :disabled="busy || !more" @click="move(1)">下一页</button>
    </nav>
  </section>
</template>
<style scoped>
.partners-panel {padding:18px;} .partners-panel article {padding:14px 0;border-bottom:1px solid #dfe5dd;}
.partners-panel input,.partners-panel select {padding:7px;border-radius:6px;border:1px solid #cad3c9;margin:2px;}
.partners-panel button {margin:2px;} .partners-panel p {margin:6px 0;}
</style>
