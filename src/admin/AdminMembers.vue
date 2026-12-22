<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../lib/api'
import {
  applicationStatuses,
  institutionTypes,
  type QualificationType,
  type ApplicationStatus,
} from '../../shared/institutions.mjs'
import { hostPlans } from '../../shared/partners.mjs'

const props = defineProps<{ kind: 'users' | 'stores' | 'pets'; id: string }>()
defineEmits<{ close: [] }>()
const titles = { users: '用户详情', stores: '门店详情', pets: '宠物证与身份登记' }
const kinds = { host: '主理人', franchise: '招商加盟', creator: '达人' }
const states = { approved: '已通过', paused: '已暂停', revoked: '已撤销', pending: '待审核', rejected: '已退回' }
const orders = { submitted: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' }
const species = { dog: '犬', cat: '猫', other: '其他' }
const money = (n: number) => '¥' + (Number(n) / 100).toFixed(2)
const date = (s: string) => (s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—')
const membershipLabels = { trial: '免费试用中', paid: '付费会员', expired: '已到期' }
const planLabel = (months: number) => months === 12 ? '年卡' : '月卡'
interface DeskPetGrant {
  id: string
  months: number
  paymentRef: string
  amountCents: number
  startsAt: string
  expiresAt: string
  revokedAt: string | null
  reason: string | null
  createdAt: string
}
interface Details {
  record: Record<string, string>
  deskPetMembership?: {
    status: keyof typeof membershipLabels
    active: boolean
    expiresAt: string
    trialEndsAt: string
    paidUntil: string | null
    generated: number
    generationLimit: number
    serverTime: string
  }
  canManageDeskPet: boolean
  deskPetGrants: DeskPetGrant[]
  summary: { orderCount: number; spend: number; savings: number }
  pets: { name: string; identityNumber: string; species: keyof typeof species }[]
  partners: { kind: keyof typeof kinds; status: keyof typeof states; tier: string; percent: number }[]
  ledger: { label: string; quantity: number; createdAt: string }[]
  orders: {
    id: string
    title: string
    status: keyof typeof orders
    pointsSpent: number
    totalCents: number
    createdAt: string
  }[]
  qualifications: {
    type: QualificationType
    status: ApplicationStatus
    submittedAt: string
    expiresAt: string
    reason: string
  }[]
}
const info = ref<Details>()
const error = ref('')
const adjustMode = ref<'add' | 'sub'>('add')
const adjustAmount = ref<number | null>(null)
const adjustReason = ref('')
const adjusting = ref(false)
let seq = 0
const membership = computed(() => info.value?.deskPetMembership)
const deskPetMonths = ref<1 | 12>(1)
const paymentRef = ref('')
const amountYuan = ref('')
const savingDeskPet = ref(false)
const serverTime = computed(() => Date.parse(membership.value?.serverTime || ''))
const revocableGrant = computed(() => info.value?.deskPetGrants?.find(
  (grant) => !grant.revokedAt && Date.parse(grant.expiresAt) > serverTime.value,
))

function grantStatus(grant: DeskPetGrant) {
  if (grant.revokedAt) return '已撤销'
  if (Date.parse(grant.expiresAt) <= serverTime.value) return '已到期'
  return Date.parse(grant.startsAt) > serverTime.value ? '待生效' : '生效中'
}

async function updateDeskPet(revoke?: DeskPetGrant) {
  const user = info.value
  if (savingDeskPet.value || props.kind !== 'users' || !user?.canManageDeskPet || !membership.value) return
  const n = seq
  const account = `${user.record.username}（${user.record.publicId}）`
  let url = `/admin/members/users/${props.id}/desk-pet/grants`
  savingDeskPet.value = true
  try {
    let body: { reason: string } | { months: 1 | 12; amountCents: number; paymentRef: string; confirmed: true }
    if (revoke) {
      if (revoke.id !== revocableGrant.value?.id) return
      const { value } = await ElMessageBox.prompt(
        `仅撤销账号 ${account} 的这笔桌宠${planLabel(revoke.months)}权益，不会发起退款。收款 ${money(revoke.amountCents)}，流水号 ${revoke.paymentRef}。`,
        '撤销桌宠权益',
        {
          type: 'warning', confirmButtonText: '确认撤销权益', cancelButtonText: '取消', closeOnClickModal: false,
          inputType: 'textarea', inputPlaceholder: '请填写撤销原因（2–100 字）',
          inputValidator: (s) => (s?.trim().length >= 2 && s.trim().length <= 100) || '请填写 2–100 字的撤销原因',
        },
      )
      url += `/${revoke.id}/revoke`
      body = { reason: value.trim() }
    } else {
      if (user.record.disabledAt) return
      const reference = paymentRef.value.trim()
      const amount = amountYuan.value.trim()
      const amountCents = Math.round(Number(amount) * 100)
      const months = deskPetMonths.value
      if (!/^[A-Za-z0-9_.:-]{6,80}$/.test(reference)) {
        return ElMessage.warning('付款流水号须为 6–80 位，仅支持英文字母、数字和 - _ . :')
      }
      if (user.deskPetGrants.some((grant) => grant.paymentRef.toLowerCase() === reference.toLowerCase())) {
        return ElMessage.warning('该付款流水号已登记，请勿重复开通')
      }
      if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || amountCents < 1 || amountCents > 100000000) {
        return ElMessage.warning('实收金额应为 0.01–1000000 元，最多两位小数')
      }
      await ElMessageBox.confirm(
        `为账号 ${account} 开通桌宠${planLabel(months)}，实收 ${money(amountCents)}，流水号 ${reference}。请核实款项已到账。开通仅延长有效期，不增加生成名额。`,
        '核对桌宠会员收款',
        { type: 'warning', confirmButtonText: '已核实到账，确认开通', cancelButtonText: '返回修改', closeOnClickModal: false },
      )
      body = { months, amountCents, paymentRef: reference, confirmed: true }
    }
    if (n !== seq) return
    const result = await api<{ duplicate?: boolean }>(url, { method: 'POST', body })
    if (n !== seq) return
    if (result.duplicate) ElMessage.info('该付款流水号已登记，无需重复开通')
    else ElMessage.success(revoke ? '已撤销该笔桌宠权益，未发起退款' : '桌宠会员已开通')
    await load()
  } catch (e) {
    if (n === seq && e !== 'cancel' && e !== 'close') ElMessage.error(e instanceof Error ? e.message : '桌宠会员操作失败')
  } finally {
    savingDeskPet.value = false
  }
}

async function adjustPoints() {
  if (adjusting.value || props.kind !== 'users') return
  const qty = Math.floor(Number(adjustAmount.value || 0))
  if (!(qty > 0)) return ElMessage.warning('请输入大于 0 的积分数量')
  if (adjustReason.value.trim().length < 2) return ElMessage.warning('请填写至少 2 个字的调账原因')
  const delta = adjustMode.value === 'add' ? qty : -qty
  adjusting.value = true
  try {
    await api('/admin/members/users/' + props.id + '/points', {
      method: 'POST',
      body: { delta, reason: adjustReason.value.trim() },
    })
    ElMessage.success(delta > 0 ? `已补发 +${qty} 积分` : `已扣减 -${qty} 积分`)
    adjustAmount.value = null
    adjustReason.value = ''
    await load()
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '积分调账失败')
  } finally {
    adjusting.value = false
  }
}
async function load() {
  const n = ++seq
  error.value = ''
  info.value = undefined
  deskPetMonths.value = 1
  paymentRef.value = ''
  amountYuan.value = ''
  try {
    const result = await api<Details>('/admin/members/' + props.kind + '/' + props.id)
    if (n === seq) info.value = result
  } catch (e) {
    if (n === seq) error.value = e instanceof Error ? e.message : '读取失败'
  }
}
watch(() => [props.kind, props.id], load, { immediate: true })
onBeforeUnmount(() => { seq++ })
</script>
<template>
  <el-drawer :model-value="true" :title="titles[kind]" class="admin-drawer" size="min(540px,100%)" @close="$emit('close')">
    <p v-if="error" role="alert">{{ error }} <button class="admin-text-button" @click="load">重试</button></p>
    <p v-else-if="!info">正在读取…</p>
    <div v-else class="member">
      <header>
        <strong>{{ info.record.name }}</strong
        ><span>{{ info.record.publicId || '暂未签发宠物证' }}</span>
      </header>
      <p>
        登记时间 <span>{{ date(info.record.createdAt) }}</span>
      </p>
      <template v-if="kind === 'users'">
        <p>
          账号 <span>{{ info.record.username }} · {{ info.record.disabledAt ? '已停用' : '正常' }}</span>
        </p>
        <p>
          门店 <span>{{ info.record.storeName || '暂无门店' }} {{ info.record.storeNumber }}</span>
        </p>
        <p>
          发布记录 <span>{{ info.record.posts }} 条动态 · {{ info.record.works }} 个作品</span>
        </p>
        <p v-for="a in info.partners" :key="a.kind">
          {{ kinds[a.kind] }} <span>{{ hostPlans.find((p) => p.id === a.tier)?.label }} {{ states[a.status] }}</span>
        </p>
        <template v-if="membership">
          <h3>AI 桌宠会员 · {{ membershipLabels[membership.status] }}</h3>
          <p>已用生成名额 <span>{{ membership.generated }} / {{ membership.generationLimit }}</span></p>
          <small v-if="membership.generated >= membership.generationLimit">名额已用完，续费仅可继续使用已保留的桌宠。</small>
          <p>免费试用截止 <span>{{ date(membership.trialEndsAt) }}</span></p>
          <p v-if="membership.paidUntil">付费权益截止 <span>{{ date(membership.paidUntil) }}</span></p>
          <template v-if="info.canManageDeskPet">
            <small v-if="info.record.disabledAt">账号已停用，无法开通桌宠会员。</small>
            <form v-else class="admin-editor desk-pet-form" @submit.prevent="updateDeskPet()">
              <div class="admin-editor-pair">
                <label>会员时长
                  <select v-model="deskPetMonths" :disabled="savingDeskPet">
                    <option :value="1">月卡 · 1 个月</option>
                    <option :value="12">年卡 · 12 个月</option>
                  </select>
                </label>
                <label>实收金额（元）
                  <input v-model.trim="amountYuan" inputmode="decimal" placeholder="0.00" required :disabled="savingDeskPet">
                </label>
              </div>
              <label>付款流水号
                <input v-model.trim="paymentRef" autocomplete="off" placeholder="请输入真实付款流水号" required :disabled="savingDeskPet">
              </label>
              <small>请先核实收款，每笔流水仅可使用一次。{{ membership.active ? '开通后从现有权益到期时起算。' : '开通后立即生效。' }}</small>
              <button type="submit" class="admin-button admin-primary" :disabled="savingDeskPet">核对收款并开通</button>
            </form>
            <details v-if="info.deskPetGrants.length" class="desk-pet-grants">
              <summary>桌宠会员开通记录</summary>
              <small>优先展示未撤销的记录，最多显示 20 笔。</small>
              <article v-for="grant in info.deskPetGrants" :key="grant.id">
                <div>
                  <b>{{ planLabel(grant.months) }} · {{ money(grant.amountCents) }} · {{ grantStatus(grant) }}</b>
                  <button v-if="grant.id === revocableGrant?.id" type="button" class="admin-text-button admin-text-danger"
                    :disabled="savingDeskPet" @click="updateDeskPet(grant)">撤销权益</button>
                </div>
                <small>流水号 {{ grant.paymentRef }}</small>
                <small>登记时间 {{ date(grant.createdAt) }}</small>
                <small>有效期 {{ date(grant.startsAt) }} 至 {{ date(grant.expiresAt) }}</small>
                <small v-if="grant.revokedAt">撤销时间 {{ date(grant.revokedAt) }} · {{ grant.reason }}</small>
              </article>
            </details>
            <small v-else>暂无桌宠会员开通记录。</small>
          </template>
        </template>
        <h3>宠物档案 · {{ info.pets.length }}</h3>
        <p v-for="pet in info.pets" :key="pet.identityNumber || pet.name">
          {{ pet.name }} · {{ species[pet.species] }} <span>{{ pet.identityNumber || '暂未签发' }}</span>
        </p>
        <h3>商城订单 · {{ info.summary.orderCount }} 笔有效订单</h3>
        <p>
          消费 {{ money(info.summary.spend) }} <span>主理人优惠 {{ money(info.summary.savings) }}</span>
        </p>
        <p v-for="o in info.orders" :key="o.id">
          <span
            >{{ o.title }}<small>{{ date(o.createdAt) }}</small></span
          >
          <span
            >{{ o.pointsSpent ? o.pointsSpent + ' 积分' : money(o.totalCents) }}<small>{{ orders[o.status] }}</small></span
          >
        </p>
        <h3>积分余额 · {{ info.record.points }}</h3>
        <form class="points-adjust-box" @submit.prevent="adjustPoints">
          <div class="points-adjust-row">
            <select v-model="adjustMode" aria-label="调账方向">
              <option value="add">补发积分 (+)</option>
              <option value="sub">扣减积分 (-)</option>
            </select>
            <input v-model.number="adjustAmount" type="number" min="1" max="100000" step="1" placeholder="积分数量" required>
          </div>
          <div class="points-adjust-row">
            <input v-model.trim="adjustReason" maxlength="80" placeholder="填写调账原因（如客诉补偿、活动奖励，必填）" required>
            <button class="admin-button admin-primary" type="submit" :disabled="adjusting">{{ adjusting ? '提交中…' : '确认调账' }}</button>
          </div>
        </form>
        <p v-for="(row, n) in info.ledger" :key="n">
          <span
            >{{ row.label }}<small>{{ date(row.createdAt) }}</small></span
          >
          <b>{{ row.quantity > 0 ? '+' : '' }}{{ row.quantity }}</b>
        </p>
        <small>订单和积分明细各展示最近 10 条。</small>
      </template>
      <template v-else-if="kind === 'stores'">
        <p>
          营业状态 <span>{{ info.record.enabled ? '营业中' : '已停用' }}</span>
        </p>
        <p>
          店主 <span>{{ info.record.owner || '未绑定' }} {{ info.record.ownerId }}</span>
        </p>
        <p>
          电话 <span>{{ info.record.phone }}</span>
        </p>
        <p>
          地址 <span>{{ info.record.address }}</span>
        </p>
        <p v-if="info.record.bio">
          简介 <span>{{ info.record.bio }}</span>
        </p>
        <h3>业务记录</h3>
        <p>
          商品 {{ info.record.products }} · 服务和项目 {{ info.record.projects }} · 同城活动 {{ info.record.activities }}
        </p>
        <p>招聘 {{ info.record.jobs }} · 学习任务 {{ info.record.tasks }} · 动态 {{ info.record.posts }}</p>
        <h3>资质申请 · {{ info.qualifications.length }}</h3>
        <p v-for="(q, n) in info.qualifications" :key="n">
          <span
            >{{ institutionTypes[q.type] }}<small>{{ date(q.submittedAt) }} 提交</small></span
          >
          <span
            >{{ applicationStatuses[q.status] }}<small v-if="q.expiresAt">到期 {{ date(q.expiresAt) }}</small
            ><small>{{ q.reason }}</small></span
          >
        </p>
      </template>
      <template v-else>
        <p>
          主人 <span>{{ info.record.owner }} {{ info.record.ownerId }}</span>
        </p>
        <p>
          品种 <span>{{ info.record.breed || '未填写' }}</span>
        </p>
        <p>
          生日 <span>{{ info.record.birthday || '未填写' }}</span>
        </p>
        <h3>身份核验</h3>
        <p>
          签发时间 <span>{{ date(info.record.issuedAt) }}</span>
        </p>
        <p>
          登记方式 <span>{{ info.record.registration }}</span>
        </p>
        <p v-if="info.record.version">
          登记版本 <span>{{ info.record.version }}</span>
        </p>
      </template>
    </div>
  </el-drawer>
</template>
<style scoped>
.member {
  font-size: 14px;
  padding-bottom: 36px;
  color: var(--admin-ink);
}
.member header,
.member p {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
  line-height: 1.6;
}
.member header {
  background: #f1f6eb;
  border-radius: 12px;
  padding: 16px;
  color: #305236;
}
.member strong {
  font-size: 19px;
  overflow-wrap: anywhere;
}
.member p {
  padding: 11px 0;
  border-bottom: 1px solid #edf0ea;
  margin: 0;
}
.member p span {
  overflow-wrap: anywhere;
  max-width: 74%;
}
.member p span:last-child {
  text-align: right;
}
.member h3 {
  font-size: 15px;
  margin: 24px 0 4px;
}
.member small {
  display: block;
  color: #73806c;
  margin-top: 4px;
}
.desk-pet-form, .points-adjust-box { display: grid; gap: 8px; padding: 12px; margin: 6px 0 12px; border-radius: 10px; background: #f6faf7; border: 1px solid #e2ece5; }
.desk-pet-grants summary { cursor: pointer; color: var(--admin-accent); font-weight: 600; }
.desk-pet-grants article { padding: 10px 0; border-bottom: 1px solid var(--admin-line); overflow-wrap: anywhere; }
.desk-pet-grants article > div { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.points-adjust-row { display: flex; gap: 8px; align-items: center; }
.points-adjust-row select, .points-adjust-row input { min-height: 34px; padding: 0 10px; border: 1px solid #d8e3dc; border-radius: 8px; background: #fff; font: inherit; font-size: 13px; flex: 1; min-width: 0; }
.points-adjust-row select { flex: 0 0 124px; }
</style>
