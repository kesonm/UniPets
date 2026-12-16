<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, Download, Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../lib/api'
import { downloadCsv } from './csv'
import { canDecideRefund, orderActions, refundDecision, type OrderReview } from './order-refunds'

const props = defineProps<{tab:string}>()
interface Item {
  title:string;provider:string;skuName:string|null;quantity:number;unitCents:number
}
interface RecordRow extends OrderReview {
  title:string;customer:string;publicId:string;applicantId?:string;provider?:string;createdAt:string;
  transactionId?:string;kind?:string;orderedAt?:string;items?:Item[]
  points?:number;discountPercent?:number
  phone?:string;seats?:number;petName?:string;participantRole?:string;city?:string;requirements?:string;chosen?:number
  startsAt?:string;endsAt?:string;checkedAt?:string;venue?:string;travelDay?:string;checkoutDay?:string;
  steps?:number;done?:number;certificateTitle?:string;certificateNo?:string;stepNumber?:number;stepTitle?:string
}
interface EventRow {operator:string;operation:string;reason:string;createdAt:string}
interface Page {items:RecordRow[];total:number;pageSize:number;paid?:number;refunded?:number;exceptions?:number}
const orderStates={submitted:'待确认',confirmed:'已确认',completed:'已完成',cancelled:'已取消'}
const paymentStates={review:'退款待审核',rejected:'退款已拒绝',requested:'退款排队中',processing:'退款中',refunded:'已退款',exception:'退款异常'}
const reviewStates={pending:paymentStates.review,rejected:paymentStates.rejected,approved:'退款已同意'}
const states: Record<string,Record<string,string>>={
  orders:{review:paymentStates.review,...orderStates},
  'support-orders':{open:'待处理',resolved:'已处理'},
  engagements:{requested:'待确认',confirmed:'已确认',joined:'已报名',completed:'已完成',cancelled:'已取消'},
  travel:{requested:'待接单',accepted:'已接单',started:'服务中',completed:'已完成',cancelled:'已取消'},
  signups:{confirmed:'已报名',redeemed:'已核销',cancelled:'已取消'},
  courses:{paid:'已付费',free:'免费'},
  checkins:{checked:'已打卡'},
  adoptions:{open:'待匹配',selected:'已选中',matching:'匹配中',adopted:'已领养'},
  payments:{paid:'已支付',...paymentStates},
  refunds:paymentStates,
}
const messages:Record<string,string>={
  'support-orders':'普通售后由客服处理。退款申请由管理员或财务审核，待审核期间暂停订单履约。',
  refunds:'仅用户提交的整单退款申请需要审核。请核对订单明细、实付金额及退货情况后处理。',
  adoptions:'由发起领养的门店选择申请人并确认领养结果。',
  signups:'在活动进行期间，核对报名用户出示的活动码后可完成一次核销。',
}
const labels:Record<string,string>={
  confirm:'确认',complete:'标记完成',cancel:'取消记录',redeem:'核销',accepted:'接单',started:'开始服务',
  completed:'完成服务',cancelled:'取消预订',resolve:'结束售后',approve:'同意整单退款',
  reject:'拒绝退款',verify:'核对微信流水',recheck:'查询微信退款结果',
  select:'选定领养人',adopt:'确认完成领养',reopen:'重新开放领养',
  'issue-cert':'补发结业证书','revoke-cert':'撤销结业证书',
}
const tone=(state:string)=>['requested','open','submitted','review','processing','exception','matching'].includes(state)?'warning'
  :['cancelled','refunded','resolved','rejected'].includes(state)?'muted':'positive'
const refundBadge=(row:RecordRow)=>row.refund || (row.refundReview==='pending'?'review':row.refundReview)
const displayDate=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short',hourCycle:'h23',timeZone:'Asia/Shanghai'})
const date=(value:string)=>displayDate.format(new Date(value))
const cash=(cents?:number)=>'¥'+(Number(cents||0)/100).toFixed(2)
const amount=(r:RecordRow)=>r.points ? r.points+' 积分' : r.cents!=null?cash(r.cents):''
const hint=(r:RecordRow)=> r.seats ? r.seats+' 人' : r.steps ? '进度 '+r.done+' / '+r.steps : r.travelDay ?
  r.travelDay+(r.checkoutDay?' 至 '+r.checkoutDay:'') : r.stepNumber ? '第 '+r.stepNumber+' 步' : r.petName
const options=computed(()=>states[props.tab]||{})
const finance=computed(()=>['payments','refunds'].includes(props.tab))
const order=computed(()=>['orders','support-orders'].includes(props.tab))
const endpoint=computed(()=>'/admin/commerce/'+props.tab)
const q=ref(''),status=ref(''),from=ref(''),to=ref(''),page=ref(1)
const listing=ref<Page>(),detail=ref<RecordRow>(),history=ref<EventRow[]>([])
const busy=ref(false),saving=ref(false),error=ref(''),historyError=ref('')
let revision=0
let request=0
const applied=ref({q:'',status:'',from:'',to:''})
async function load(at=1,apply=true){
  if(apply) applied.value={q:q.value.trim(),status:status.value,from:from.value,to:to.value}
  const search = new URLSearchParams({page:String(at)})
  for(const [key,value] of Object.entries(applied.value)) if(value) search.set(key,value)
  const seq=++request
  listing.value=undefined
  busy.value=true
  error.value=''
  try{
    const data=await api<Page>(endpoint.value+'?'+search)
    if(seq!==request)return
    if(!data.items.length && at>1) return void load(1,false)
    listing.value=data
    page.value=at
  }catch(e){
    if(seq===request) error.value=e instanceof Error?e.message:'数据加载失败'
  }finally{
    if(seq===request) busy.value=false
  }
}
function resetFilters() {
  q.value=status.value=from.value=to.value=''
  void load()
}
function clearDetail() {
  detail.value=undefined
  history.value=[]
  historyError.value=''
  revision++
}
watch(()=>props.tab,()=>{
  clearDetail()
  saving.value=false
  resetFilters()
},{immediate:true})
onBeforeUnmount(()=>{request++;revision++})

async function open(row:RecordRow){
  clearDetail()
  detail.value=row
  if(['checkins'].includes(props.tab))return
  const seq=revision
  try{
    const data=await api<{events:EventRow[]}>(endpoint.value+'/'+row.id+'/history')
    if(seq===revision) history.value=data.events
  }catch{
    if(seq===revision) historyError.value='操作记录加载失败'
  }
}

const actions=computed(()=>{
  const row=detail.value
  if(!row)return []
  const state=row.status
  switch(props.tab){
    case 'orders':
    case 'support-orders':
    case 'refunds': return orderActions(props.tab,row)
    case 'engagements':
      if(row.kind==='appointment') return state==='requested'?['confirm','cancel']:state==='confirmed'?['redeem','cancel']:[]
      if(!['joined','confirmed'].includes(state))return []
      return [...(row.kind==='enrollment'?['complete']:[]),...(row.checkedAt?[]:['cancel'])]
    case 'signups': return state==='confirmed'?['redeem']:[]
    case 'travel': return state==='requested'?['accepted','cancelled']:state==='accepted'?['started','cancelled']:state==='started'?['completed']:[]
    case 'adoptions':
      return state==='open'?['select','adopt']:state==='selected'?['adopt','reopen']:state==='adopted'?['reopen']:['select']
    case 'courses':
      return row.certificateNo ? ['revoke-cert'] : ['issue-cert']
    case 'payments': return ['verify']
    default:return []
  }
})

async function act(action:string){
  const row=detail.value
  if(saving.value || !row || !actions.value.includes(action))return
  const seq=revision
  const tab=props.tab
  let url=endpoint.value+'/'+row.id
  saving.value=true
  try{
    let body:Record<string,unknown>={action}
    if(['cancel','cancelled','resolve','approve','reject','select','adopt','reopen','issue-cert','revoke-cert'].includes(action)){
      const deciding=action==='approve'||action==='reject'
      const prompt=deciding?'请填写审核理由，用户可在售后中查看，最多 400 字。':'请填写处理原因，最多 400 字。'
      const {value}=await ElMessageBox.prompt(prompt,labels[action],{
        inputType:'textarea',inputValidator:v=>Boolean(v?.trim()&&v.trim().length<=400)||'处理原因不能为空或超过 400 字',
        confirmButtonText:deciding?'下一步':labels[action],cancelButtonText:'返回',closeOnClickModal:false,
      })
      if(seq!==revision)return
      body.reason=value.trim()
      if(['select','adopt'].includes(action) && row.applicantId) body.applicantId = row.applicantId
      if(action==='resolve') {
        body.supportAt=row.supportAt
        body.message=row.note
      }
      if(deciding){
        const decision=refundDecision(tab,row,action,value.trim())
        url=decision.url
        body=decision.body
        const orderId=tab==='refunds'?row.businessId:row.id
        const message=action==='approve'
          ? '将取消订单 '+orderId+'，恢复库存并向微信申请原路退回 '+amount(row)+'。提交后无法撤销。'
          : '将拒绝订单 '+orderId+' 的 '+amount(row)+' 退款申请，订单与库存保持不变。'
        await ElMessageBox.confirm(message+' 审核理由为「'+value.trim()+'」。',labels[action],{
          type:'warning',confirmButtonText:action==='approve'?'确认原路退回 '+amount(row):'确认拒绝退款',
          cancelButtonText:'返回',closeOnClickModal:false,
        })
      }
    }else if(action==='redeem'){
      const {value}=await ElMessageBox.prompt(tab==='signups'?'请输入用户出示的活动核销码':'请输入用户出示的预约编号','核验凭证',{
        inputPlaceholder:tab==='signups'?'PC-ACT-XXXXXX':'预约编号',confirmButtonText:'确认核销',cancelButtonText:'返回',
        inputValidator:v=>Boolean(v?.trim())||'请填写核销凭证',
      })
      body.code=value.trim()
    }else if(!['verify','recheck'].includes(action)){
      await ElMessageBox.confirm('为「'+row.customer+'」执行此操作？',labels[action],{confirmButtonText:labels[action],cancelButtonText:'返回'})
    }
    if(seq!==revision)return
    const result=await api<{message?:string}>(url,{method:'PATCH',body})
    if(seq!==revision)return
    ElMessage.success(result.message||'处理成功')
    saving.value=false
    clearDetail()
    void load(page.value,false)
  }catch(e){
    if(seq===revision && e!=='close' && e!=='cancel')ElMessage.error(e instanceof Error?e.message:'操作失败')
  }finally{
    if(seq===revision)saving.value=false
  }
}
const exporting = ref(false)
async function exportCsv() {
  if (exporting.value) return
  exporting.value = true
  try {
    const all: RecordRow[] = []
    for (let p = 1; p <= 20; p++) {
      const search = new URLSearchParams({ page: String(p) })
      for (const [key, value] of Object.entries(applied.value)) if (value) search.set(key, value)
      const data = await api<Page>(endpoint.value + '?' + search)
      all.push(...data.items)
      if (all.length >= data.total || !data.items.length) break
    }
    if (!all.length) return ElMessage.info('当前筛选条件下没有可导出的数据')
    const headers = ['编号', '项目/标题', '门店/提供方', '用户', '用户ID', '联系电话', '金额/摘要', '状态', '时间', '备注/证书']
    const rows = all.map((r) => [
      r.id,
      r.title || '商品订单',
      r.provider || '',
      r.customer || '',
      r.publicId || '',
      r.phone || '',
      amount(r) || hint(r) || '',
      options.value[r.status] || r.status,
      date(r.createdAt),
      r.certificateNo || r.refundReason || r.note || '',
    ])
    downloadCsv('拼宠宠_' + props.tab + '_' + new Date().toISOString().slice(0, 10), headers, rows)
    ElMessage.success(`已导出 ${all.length} 条记录`)
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '导出失败')
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <section class="admin-panel commerce" :aria-busy="busy">
    <form class="admin-toolbar" role="search" @submit.prevent="load()">
      <div class="admin-search">
        <el-icon><Search /></el-icon>
        <input v-model="q" type="search" maxlength="120" aria-label="筛选关键字"
          :placeholder="finance?'流水号、业务编号、用户或 ID':'搜索项目、门店、编号、用户或 ID'">
      </div>
      <select v-if="Object.keys(options).length>1" v-model="status" aria-label="状态" @change="load()">
        <option value="">全部状态</option>
        <option v-for="(label,key) in options" :key="key" :value="key">{{ label }}</option>
      </select>
      <button v-if="tab==='orders'" type="button" class="admin-button review-filter" :aria-pressed="status==='review'"
        :disabled="busy" @click="status=status==='review'?'':'review';load()">只看退款待审核</button>
      <div class="date-range">
        <input v-model="from" type="date" aria-label="开始日期" :max="to || undefined">
        <span>至</span>
        <input v-model="to" type="date" aria-label="结束日期" :min="from || undefined">
      </div>
      <button type="submit" class="admin-button admin-primary" :disabled="busy">查询</button>
      <button type="button" class="admin-text-button" :disabled="busy" @click="resetFilters()">重置</button>
      <button type="button" class="admin-button" :disabled="busy || exporting || !listing?.total" @click="exportCsv">
        <el-icon><Download /></el-icon>{{ exporting ? '导出中…' : '导出 CSV' }}
      </button>
      <button type="button" class="admin-button admin-icon-button admin-reload" aria-label="刷新" :disabled="busy" @click="load(page,false)"><el-icon><Refresh/></el-icon></button>
    </form>
    <div v-if="finance && listing" class="money">
      <div>筛选内收款<strong>{{ cash(listing.paid) }}</strong></div>
      <div>微信已退款<strong>{{ cash(listing.refunded) }}</strong></div>
      <div>退款异常<strong>{{ listing.exceptions }} 笔</strong></div>
    </div>
    <p v-if="messages[tab]" class="hint">{{ messages[tab] }}</p>
    <div v-if="busy" class="admin-empty">正在读取…</div>
    <div v-else-if="error" class="admin-empty" role="alert">{{ error }}<button class="admin-button" @click="load()">重试</button></div>
    <template v-else-if="listing">
      <div v-if="listing.items.length" class="admin-table-scroll">
        <table>
          <thead><tr><th>{{ finance?'业务 / 商户单号':'项目 / 门店' }}</th><th>用户</th>
            <th>{{ finance||order?'金额':'摘要' }}</th><th>{{ finance?'收款时间':'登记时间' }}</th><th>状态</th><th>操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="row in listing.items" :key="row.id+row.publicId">
              <td><span class="admin-record-title">{{ row.title || '商品订单' }}</span>
                <small>{{ finance?row.id:row.provider }}</small>
                <small v-if="order">{{ row.id }}</small>
                <small v-if="row.refundReview && row.note" class="review-note">申请理由 · {{ row.note }}</small>
                <small v-if="row.refundReason" class="review-note">{{ row.refundReview==='rejected'?'拒绝原因':'审核意见' }} · {{ row.refundReason }}</small>
              </td>
              <td>{{ row.customer||'已注销' }}<small>{{ row.publicId }}</small></td>
              <td><strong v-if="amount(row)">{{ amount(row) }}</strong>
                <div v-if="hint(row)">{{ hint(row) }}</div><span v-else-if="!amount(row)">—</span>
              </td>
              <td>{{ date(row.createdAt) }}</td>
              <td>
                <template v-if="order && (row.refund || row.refundReview)">
                  <span class="admin-status" :class="'admin-status-'+tone(refundBadge(row) || '')">
                    {{ row.refund ? states.refunds[row.refund] : row.refundReview && reviewStates[row.refundReview] }}
                  </span>
                  <small>{{ options[row.status] }}</small>
                </template>
                <template v-else>
                  <span class="admin-status" :class="'admin-status-'+tone(row.status)">{{ options[row.status]||row.status }}</span>
                  <small v-if="tab==='orders'&&row.resolved===0">售后待处理</small>
                </template>
              </td>
              <td><button class="admin-text-button" @click="open(row)">{{ canDecideRefund(tab,row)?'审核退款':'查看详情' }}</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="admin-empty">暂无符合条件的记录</div>
      <footer class="admin-pagination">
        <span>共 {{ listing.total }} 条</span>
        <div>
          <button class="admin-button" aria-label="上一页" :disabled="page===1" @click="load(page-1,false)"><el-icon><ArrowLeft/></el-icon></button>
          第 {{ page }} 页
          <button class="admin-button" aria-label="下一页" :disabled="page*listing.pageSize>=listing.total" @click="load(page+1,false)"><el-icon><ArrowRight/></el-icon></button>
        </div>
      </footer>
    </template>
  </section>
  <el-drawer :model-value="!!detail" class="admin-drawer" :title="detail && canDecideRefund(tab,detail)?'审核退款':'记录详情'" size="min(515px,100%)"
    :show-close="!saving" :close-on-click-modal="!saving" :close-on-press-escape="!saving" @close="clearDetail">
    <div v-if="detail" class="commerce-detail">
      <span class="admin-status" :class="'admin-status-'+tone(detail.status)">{{ options[detail.status] }}</span>
      <h2>{{ detail.title||'商品订单' }}</h2>
      <p v-if="detail.provider">{{ detail.provider }}</p>
      <dl>
        <dt>{{ finance?'商户单号':'记录编号' }}</dt><dd>{{ detail.id }}</dd>
        <template v-if="detail.transactionId"><dt>微信流水号</dt><dd>{{ detail.transactionId }}</dd></template>
        <template v-if="detail.businessId"><dt>业务编号</dt><dd>{{ detail.businessId }}</dd></template>
        <dt>用户</dt><dd>{{ detail.customer||'已注销' }} {{ detail.publicId }}</dd>
        <dt>{{ finance?'收款时间':'登记时间' }}</dt><dd>{{ date(detail.createdAt) }}</dd>
        <template v-if="detail.phone"><dt>联系电话</dt><dd>{{ detail.phone }}</dd></template>
        <template v-if="detail.petName"><dt>宠物</dt><dd>{{ detail.petName }}</dd></template>
        <template v-if="detail.seats"><dt>人数</dt><dd>{{ detail.seats }} 人</dd></template>
        <template v-if="detail.city"><dt>所在城市</dt><dd>{{ detail.city }}</dd></template>
        <template v-if="detail.venue"><dt>地点</dt><dd>{{ detail.venue }}</dd></template>
        <template v-if="detail.startsAt"><dt>开始时间</dt><dd>{{ date(detail.startsAt) }}</dd></template>
        <template v-if="detail.endsAt"><dt>结束时间</dt><dd>{{ date(detail.endsAt) }}</dd></template>
        <template v-if="detail.checkedAt"><dt>签到时间</dt><dd>{{ date(detail.checkedAt) }}</dd></template>
        <template v-if="detail.travelDay"><dt>{{ detail.checkoutDay?'入住日期':'出发日期' }}</dt><dd>{{ detail.travelDay }}</dd></template>
        <template v-if="detail.checkoutDay"><dt>退房日期</dt><dd>{{ detail.checkoutDay }}</dd></template>
        <template v-if="detail.requirements"><dt>领养条件</dt><dd>{{ detail.requirements }}</dd></template>
        <template v-if="tab==='adoptions'"><dt>当前申请人</dt><dd>{{ detail.chosen?'已选中':'未选中' }}</dd></template>
        <template v-if="detail.stepNumber"><dt>打卡任务</dt><dd>第 {{ detail.stepNumber }} 步 {{ detail.stepTitle }}</dd></template>
        <template v-if="detail.steps">
          <dt>已完成</dt><dd>{{ detail.done }} / {{ detail.steps }}</dd>
          <dt>结业证书</dt><dd>{{ detail.done===detail.steps?(detail.certificateTitle||'已结业')+' '+detail.certificateNo:'尚未结业' }}</dd>
        </template>
        <template v-if="detail.orderStatus"><dt>订单状态</dt><dd>{{ states.orders[detail.orderStatus] }}</dd></template>
        <template v-if="detail.discountPercent && detail.discountPercent<100"><dt>折扣</dt><dd>{{ detail.discountPercent/10 }} 折</dd></template>
        <template v-if="amount(detail)"><dt>{{ detail.refundReview?'实付金额':'金额' }}</dt><dd><strong>{{ amount(detail) }}</strong></dd></template>
        <template v-if="detail.refundReview"><dt>退款审核</dt><dd>{{ reviewStates[detail.refundReview] }}</dd></template>
        <template v-if="detail.refund"><dt>退款状态</dt><dd>{{ states.refunds[detail.refund] }}</dd></template>
        <template v-if="detail.supportAt"><dt>申请时间</dt><dd>{{ date(detail.supportAt) }}</dd></template>
        <template v-if="detail.note"><dt>{{ detail.refundReview?'退款理由':detail.supportAt?'售后诉求':'备注' }}</dt><dd>{{ detail.note }}</dd></template>
        <template v-if="detail.refundReason"><dt>{{ detail.refundReview==='rejected'?'拒绝原因':'审核意见' }}</dt><dd>{{ detail.refundReason }}</dd></template>
      </dl>
      <div v-for="line in detail.items" :key="line.title+line.skuName+line.provider" class="line">
        <div>{{ line.title }} {{ line.skuName }}<small>{{ line.provider }}</small></div>
        <strong>{{ cash(line.unitCents) }} × {{ line.quantity }}</strong>
      </div>
      <p v-if="detail.refundReview==='pending'" class="attention">
        {{ canDecideRefund(tab,detail)?'请核对全部商品和退货情况。同意后将整单原路退款，拒绝后保留原订单。':'退款申请待审核，请由有权限的管理员或财务在「商品订单」中处理。' }}
      </p>
      <p v-else-if="tab==='orders' && detail.resolved===0" class="attention">有未处理的售后，请先在「售后处理」中跟进。</p>
      <p v-if="historyError" role="alert">{{ historyError }}</p>
      <div v-if="history.length">
        <h3>处理记录</h3>
        <div v-for="(event,index) in history" :key="index" class="line">
          <div>{{ event.operation }} · {{ event.operator || '管理员' }}<small>{{ event.reason }}</small></div>
          <span>{{ date(event.createdAt) }}</span>
        </div>
      </div>
    </div>
    <template v-if="actions.length" #footer>
      <div class="commerce-buttons">
        <button v-for="action in actions" :key="action" class="admin-button" :disabled="saving"
          :class="['reject','cancel','cancelled','revoke-cert','reopen'].includes(action)?'danger':'admin-primary'" @click="act(action)">{{ labels[action] }}</button>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.commerce .admin-toolbar,.commerce-buttons,.date-range {display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.review-filter[aria-pressed=true] {background:#eaf5ed;color:#205e43;border-color:#96c2a5}
.commerce .admin-table-scroll td small.review-note {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px;color:var(--admin-ink)}
.date-range {font-size:12px;color:var(--admin-muted)}
.date-range input {border-radius:8px;border:1px solid var(--admin-line);min-height:37px;padding:0 8px;font-size:13px;color:var(--admin-ink);background:white}
.commerce .money {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:14px 18px;gap:12px}
.commerce .money > div {background:#f8fbf9;border:1px solid #e6ede8;padding:14px 16px;border-radius:11px;font-size:12px;color:var(--admin-muted)}
.money strong {display:block;font-size:clamp(18px,2vw,24px);margin-top:6px;color:#14281f;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.hint {font-size:13px;color:#4e6357;margin:12px 18px;padding:10px 14px;border-radius:9px;background:#f4f8f5;border:1px solid #e4ece7;line-height:1.55}
.commerce-detail {font-size:14px;line-height:1.55;color:var(--admin-ink);overflow-wrap:anywhere}
.commerce-detail h2 {margin:12px 0 4px;font-size:18px}
.commerce-detail h3 {margin:24px 0 10px;font-size:15px}
.commerce-detail p {margin:0;color:var(--admin-muted)}
.commerce-detail dl {display:grid;grid-template-columns:85px minmax(0,1fr);gap:13px 8px;margin:18px 0;padding:16px;background:var(--admin-bg);border-radius:10px}
.commerce-detail dt,.line small {color:var(--admin-muted)}
.commerce-detail dd {margin:0;white-space:pre-wrap}
.commerce-detail .attention {padding:12px;margin-top:20px;border-radius:8px;background:#fff8e9;color:#805815;font-size:13px}
.line {display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--admin-line)}
.line span,.line strong {white-space:nowrap;font-size:13px}
.line small {display:block;margin-top:3px}
.commerce-buttons {justify-content:flex-end}
.commerce-buttons .danger {color:#a33128;border-color:#e8c0b9}
</style>
