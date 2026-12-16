<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api,apiUrl } from '../lib/api'
import { institutionTypes,type QualificationType } from '../../shared/institutions.mjs'
import { reviewChannels } from './navigation'
const props=defineProps<{tab:string;channel?:string}>()
const emit=defineEmits<{reviewed:[];'update:channel':[channel:string]}>()
const status={pending:'待审核',approved:'已通过',rejected:'未通过',blocked:'平台下架',withdrawn:'已撤回'}
type State=keyof typeof status
interface Row {id:number;kind:string;sourceId:string;label:string;title:string;revision:number;state:State;reason:string;note:string;
  author:string;publicId:string;storeName:string;storeNumber:string;submittedAt:string;reviewer:string;reviewedAt:string;
  reporter:string;report:string;reportId:number;result:string;reportedAt:string;actor:string;createdAt:string}
interface Detail {body:string;images?:string[];video?:string;history:Row[];revision:number;state:State;
  skus?:{name:string;priceCents:number;stock:number}[];grant?:{type:QualificationType;status:string}}
interface Rule {action:string;label:string;mode:'manual'|'screen'}
const reports=props.tab==='reports'
const history=props.tab==='history'
const isQueue=!reports&&!history&&props.tab!=='rules'
const activeChannel=ref(props.channel||'')
const state=ref(props.tab==='reviews'?'pending':'')
const resolved=ref(false)
const search=ref(''),action=ref(''),error=ref(''),reason=ref(''),detailError=ref('')
const total=ref<Record<string,number>>({}),types=ref<{id:string;label:string}[]>([])
const tabs=computed(()=>[{id:'',label:'全部',n:Object.values(total.value).reduce((a,b)=>a+Number(b),0)},
 ...Object.entries(status).map(([id,label])=>({id,label,n:total.value[id]||0}))])
const page=ref(1),more=ref(false),loading=ref(false),busy=ref(false)
const list=ref<Row[]>([]),rules=ref<Rule[]>([])
const selected=ref<Row>(),detail=ref<Detail>()
const date=(v:string)=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—'
const url='/admin/reviews'
const media=(key:string)=>apiUrl(url+'/'+selected.value?.id+'/media/'+key+'?v='+selected.value?.revision)
let seq=0
async function load(n=1){
 const version=++seq
 loading.value=true;error.value=''
 try {
   if(props.tab==='rules'){rules.value=(await api<{items:Rule[]}>(url+'/rules')).items;return}
   const params=new URLSearchParams({page:String(n),q:search.value.trim(),resolved:resolved.value?'1':'0'})
   if(activeChannel.value)params.set('channel',activeChannel.value)
   if(action.value)params.set('action',action.value)
   if(state.value)params.set('state',state.value)
   const data=await api<{items:Row[];hasMore:boolean;totals:Record<string,number>;types:{id:string;label:string}[]}>(url+(reports?'/reports':history?'/history':'')+'?'+params)
   if(version!==seq)return
   page.value=n;list.value=data.items;more.value=data.hasMore;total.value=data.totals||{};types.value=data.types||[]
 }catch(e){if(version===seq){list.value=[];error.value=(e as Error).message}}
 finally{if(version===seq)loading.value=false}
}
async function open(row:Row){
 selected.value=row;detail.value=undefined;detailError.value='';reason.value=''
 try{
   const item=await api<Detail>(url+'/'+row.id)
   if(selected.value?.id!==row.id)return
   if(item.revision!==row.revision||item.state!==row.state){await load(page.value);throw new Error('内容已更新，请关闭后重新查看')}
   detail.value=item
 }catch(e){detailError.value=(e as Error).message}
}
async function save(operation:State|'resolve'|'rules'){
 if(busy.value)return
 const row=selected.value
 if(operation!=='rules'&&operation!=='approved'&&!reason.value.trim())return ElMessage.warning('请填写处理原因')
 busy.value=true
 try{
   if(operation==='rules') await api(url+'/rules',{method:'PUT',body:rules.value.map(({action,mode})=>({action,mode}))})
   else if(row){
     if(operation==='resolve')await api(url+'/reports/'+row.reportId,{method:'POST',body:{result:reason.value}})
     else await api(url+'/'+row.id,{method:'POST',body:{state:operation,revision:row.revision,reason:reason.value}})
   }
   ElMessage.success(operation==='rules'?'审核规则已更新':'处理已保存')
   selected.value=undefined
   emit('reviewed')
   await load(page.value)
 }catch(e){ElMessage.error((e as Error).message)}
 finally{busy.value=false}
}
function pickChannel(ch:string){
 if(activeChannel.value===ch)return
 activeChannel.value=ch
 action.value=''
 emit('update:channel',ch)
 void load(1)
}
function resetFilters(){
 const hadChannel=Boolean(activeChannel.value)
 activeChannel.value=''
 action.value=''
 search.value=''
 if(hadChannel) emit('update:channel','')
 void load(1)
}
watch(()=>props.channel,next=>{
 const target=next||''
 if(target!==activeChannel.value){
   activeChannel.value=target
   action.value=''
   void load(1)
 }
})
onMounted(()=>load())
</script>
<template>
<section class="admin-panel console-review" :aria-busy="loading">
  <p v-if="error" class="admin-error">{{error}} <button class="admin-text-button" @click="load()">重试</button></p>
  <template v-else-if="tab==='rules'">
    <div class="rules-top"><p>仅影响之后的提交。文字筛查使用本地风险词与链接规则，命中规则、含图片或视频的内容交由人工复核。</p>
      <button class="admin-button admin-primary" :disabled="busy||!rules.length" @click="save('rules')">保存规则</button>
    </div>
    <div class="rule-list"><label v-for="r in rules" :key="r.action">{{r.label}}<select v-model="r.mode"><option value="manual">人工审核</option><option value="screen">文字筛查</option></select></label></div>
  </template>
  <template v-else>
    <div v-if="reports" class="queue-tabs"><button v-for="(label,i) in ['待处理','已处理']" :key="label" :class="{chosen:resolved===!!i}" @click="resolved=!!i;load()">{{label}}</button></div>
    <template v-else-if="!history">
      <div v-if="isQueue" class="channel-strip" role="group" aria-label="按业务频道筛选">
        <span class="channel-strip-label">频道筛选</span>
        <div class="channel-chips">
          <button
            v-for="ch in reviewChannels"
            :key="ch.id || 'all'"
            type="button"
            class="channel-chip"
            :class="{ active: activeChannel === ch.id }"
            @click="pickChannel(ch.id)"
          >{{ ch.label }}</button>
        </div>
      </div>
      <nav class="queue-tabs">
        <button v-for="t in tabs" :key="t.id" :class="{chosen:t.id===state}" @click="state=t.id;load()">{{t.label}} <span>{{t.n}}</span></button>
      </nav>
      <form class="admin-toolbar" @submit.prevent="load()">
        <input v-model="search" type="search" maxlength="120" placeholder="搜索标题、发布人、门店或编号" aria-label="搜索内容">
        <select v-model="action" aria-label="内容类型" @change="load()"><option value="">全部类型</option><option v-for="t in types" :key="t.id" :value="t.id">{{t.label}}</option></select>
        <button class="admin-button admin-primary">查询</button>
        <button type="button" class="admin-button" @click="resetFilters">重置</button>
      </form>
    </template>
    <div class="admin-table-scroll">
      <table>
        <thead><tr><th>内容</th><th>类型</th><th>{{history?'经办人':'发布主体'}}</th><th>状态</th><th>{{reports?'举报原因':history?'操作说明':'审核信息'}}</th><th>时间</th><th v-if="!history">操作</th></tr></thead>
        <tbody>
          <tr v-for="r in list" :key="r.reportId||r.id">
            <td><strong class="admin-record-title">{{r.title}}</strong></td><td>{{r.label}}</td>
            <td>{{history?(r.actor||'系统'):(r.storeName||r.author||'平台')}}<small v-if="!history">{{r.storeNumber||r.publicId}}</small></td>
            <td><span :class="['review-state',r.state]">{{status[r.state]}}</span></td>
            <td class="review-reason">{{reports?r.report:r.reason||r.note||'—'}}</td><td>{{date(r.reportedAt||r.createdAt||r.submittedAt)}}</td>
            <td v-if="!history"><button type="button" class="admin-text-button" @click="open(r)">{{reports?'处理详情':r.state==='pending'?'去审核':'查看详情'}}</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!list.length" class="admin-empty">{{loading?'正在读取…':state==='pending'?'暂无待审核内容':'暂无相关记录'}}</div>
    <footer class="admin-pagination"><span>本页 {{list.length}} 条</span><div><button class="admin-button" :disabled="loading||page<=1" @click="load(page-1)">上一页</button>第 {{page}} 页<button class="admin-button" :disabled="loading||!more" @click="load(page+1)">下一页</button></div></footer>
  </template>
</section>
<el-drawer :model-value="!!selected" size="min(610px,100%)" title="内容详情" :close-on-click-modal="false" destroy-on-close @close="selected=undefined">
  <div v-if="selected" class="review-detail">
    <div><span class="review-state" :class="selected.state">{{status[selected.state]}}</span>　{{selected.label}}</div>
    <h2>{{selected.title}}</h2>
    <p>{{selected.storeName}} {{selected.storeNumber}} · {{selected.author||'平台'}} {{selected.publicId}} · {{date(selected.submittedAt)}}</p>
    <p v-if="reports" class="report-note">{{selected.reporter}} 举报 · {{selected.report}} <br>{{selected.result}}</p>
    <p v-if="detailError" role="alert">{{detailError}}</p>
    <template v-else-if="detail">
      <p v-if="detail.grant">关联资质 · {{institutionTypes[detail.grant.type]}} · {{detail.grant.status==='approved'?'已认证':'请核验'}}</p>
      <p class="review-body">{{detail.body}}</p>
      <p v-for="sku in detail.skus" :key="sku.name">{{sku.name}}　¥{{(sku.priceCents/100).toFixed(2)}}　库存 {{sku.stock}}</p>
      <video v-if="detail.video" controls :src="media(detail.video)" preload="metadata"/>
      <div class="media-grid"><a v-for="key in detail.images" :key="key" :href="media(key)" target="_blank" rel="noopener"><img :src="media(key)" loading="lazy" alt="查看原图"></a></div>
      <section v-if="detail.history.length" class="review-history"><strong>审核记录</strong>
        <p v-for="e in detail.history" :key="e.revision">{{date(e.createdAt)}} · {{e.actor||'系统'}} · {{status[e.state]}}<br>{{e.reason}}</p>
      </section>
    </template>
    <p v-else>正在读取详情…</p>
  </div>
  <template #footer>
    <div v-if="selected&&(detail||reports)&&(selected.state!=='withdrawn'||reports)" class="review-controls">
      <textarea v-model="reason" maxlength="500" placeholder="填写处理原因，驳回、下架或复核时必填，发布者可见"/>
      <button v-if="reports&&!selected.result" class="admin-button" :disabled="busy" @click="save('resolve')">记录处理结果</button>
      <template v-if="detail">
        <template v-if="selected.state==='pending'"><button class="admin-button admin-text-danger" :disabled="busy" @click="save('rejected')">驳回</button><button class="admin-button admin-primary" :disabled="busy" @click="save('approved')">通过并发布</button></template>
        <button v-else-if="selected.state==='approved'" class="admin-button admin-text-danger" :disabled="busy" @click="save('blocked')">平台下架</button>
        <button v-else-if="['blocked','rejected'].includes(selected.state)" class="admin-button admin-primary" :disabled="busy" @click="save('pending')">发起复核</button>
      </template>
    </div>
  </template>
</el-drawer>
</template>
<style scoped>
.channel-strip{display:flex;align-items:flex-start;gap:12px;padding:12px 18px;border-bottom:1px solid #ebf0ec;background:#fafcfb;border-radius:14px 14px 0 0}
.channel-strip-label{flex:none;font-size:12px;font-weight:650;color:#66786d;padding-top:5px;white-space:nowrap}
.channel-chips{display:flex;flex-wrap:wrap;gap:6px}
.channel-chip{border:1px solid #dce5df;background:#fff;color:#45584e;font:inherit;font-size:12px;font-weight:540;padding:4px 11px;border-radius:999px;cursor:pointer;transition:all .14s}
.channel-chip:hover{border-color:#a2c3b1;background:#eef6f1;color:#174f39}
.channel-chip.active{border-color:#1d6449;background:#1d6449;color:#fff;font-weight:620;box-shadow:0 1px 3px rgba(20,74,52,.18)}
.queue-tabs,.rules-top{display:flex;gap:18px;align-items:center;padding:0 18px;border-bottom:1px solid #ebf0ec;overflow:auto}
.queue-tabs button{font:inherit;border:0;white-space:nowrap;background:none;color:#627469;font-size:13px;font-weight:560;padding:13px 2px;border-bottom:2.5px solid transparent;cursor:pointer;transition:color .14s}
.queue-tabs button:hover{color:#174f39}
.queue-tabs .chosen{border-color:#1d6449;color:#144d37;font-weight:700}
.queue-tabs span{display:inline-block;padding:1px 6px;border-radius:999px;background:#eef3f0;color:#5a6d62;font-size:11px;font-variant-numeric:tabular-nums;margin-left:5px}
.queue-tabs .chosen span{background:#e4f2e9;color:#16543c}
.admin-toolbar{flex-wrap:wrap}.admin-toolbar input{width:min(310px,100%)}
.review-state{background:#eef0f2;color:#657080;padding:5px 9px;font-size:12px;border-radius:7px;white-space:nowrap}
.approved{background:#e6f5ed;color:#21634d}.pending{background:#fff2ce;color:#925413}.blocked,.rejected,.report-note{background:#ffede9;color:#a53c2f}
.review-reason{overflow-wrap:anywhere;max-width:190px}
.review-controls textarea{width:100%;min-height:66px;padding:10px;border:1px solid var(--admin-line);border-radius:10px;resize:vertical;margin-bottom:10px;font:inherit;font-size:14px}
.review-controls button{margin-left:8px}
.review-detail{font-size:14px;line-height:1.75;overflow-wrap:anywhere}.review-detail h2{font-size:21px;margin:12px 0 0}
.review-detail p{margin:8px 0;color:#606d62}.review-detail .review-body{margin:20px 0;color:#293a32;white-space:pre-wrap}
.review-detail video{width:100%;max-height:350px;background:#121815;border-radius:12px}
.media-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.media-grid img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:9px}
.review-history{padding:15px;background:#f6f8f7;border-radius:12px;margin-top:20px}.review-history p{font-size:13px}
.rules-top{justify-content:space-between;font-size:14px;line-height:1.6;padding-block:10px}.rules-top button{flex-shrink:0}
.rule-list{padding:10px 20px;display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));column-gap:36px}
.rule-list label{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;font-size:14px;border-bottom:1px solid var(--admin-line)}
.rule-list select{font:inherit;background:white;border:1px solid var(--admin-line);border-radius:7px;padding:7px}
</style>
