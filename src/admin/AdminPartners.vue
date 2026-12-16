<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Download, Search } from '@element-plus/icons-vue'
import { api } from '../lib/api'
import { downloadCsv } from './csv'
import { hostPlans, type HostTier } from '../../shared/partners.mjs'

const props = defineProps<{ tab?: string }>()
const kinds = { creator: '达人', franchise: '招商加盟', host: '主理人' }
const statuses = { pending: '待审核', approved: '已通过', rejected: '已退回', paused: '已暂停', revoked: '已撤销' }
const moves = { pause: '暂停权益', restore: '恢复权益', revoke: '撤销身份', tier: '调整等级' }
const level = (tier: string | null) => hostPlans.find((p) => p.id === tier)?.label
const money = (n: number) => '¥' + (Number(n) / 100).toFixed(2)
const date = (s: string) => (s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—')
interface Application {
  id: string
  kind: keyof typeof kinds
  name: string
  phone: string
  note: string
  tier: HostTier | null
  nickname: string
  publicId: string
  status: keyof typeof statuses
  feeCents: number
  percent: number
  giftContents: string
  deliveryNote: string
  reviewNote: string
  reviewer: string
  payment_reference: string
  createdAt: string
  reviewedAt: string
  fulfilledAt: string
  accounts: { platform: string; handle: string; followers: number }[]
}
interface Plan {
  tier: HostTier
  priceCents: number
  percent: number
  contents: string
  revision: number
  price: string
}
interface Good {
  id: string
  title: string
  provider: string
  points: number | null
}
interface Event {
  action: string
  operator: string
  tier: HostTier | null
  reason: string
  createdAt: string
  percent: number
}
interface Entry {
  nickname: string
  publicId: string
  label: string
  quantity: number
  createdAt: string
}
interface List<T> {
  items: T[]
  hasMore: boolean
}

const base = '/admin/partners/'
const hosts = computed(() => props.tab === 'hosts')
const points = computed(() => props.tab === 'points')
const mode = ref<'members' | 'offers' | 'ledger' | 'goods'>('members')
const status = ref('pending')
const tier = ref('')
const kind = ref('cooperation')
const q = ref('')
const list = ref<Application[]>([])
const plans = ref<Plan[]>([])
const goods = ref<Good[]>([])
const entries = ref<Entry[]>([])
const daily = ref(10)
const previous = ref(10)
const busy = ref(false)
const saving = ref(false)
const error = ref('')
const page = ref(1)
const more = ref(false)
const selected = ref<Application>()
const reference = ref('')
const reason = ref('')
const move = ref<keyof typeof moves>('pause')
const newTier = ref<HostTier>('star')
const target = computed(() => plans.value.find((p) => p.tier === newTier.value))
const events = ref<Event[]>([])
const eventPage = ref(1)
const moreEvents = ref(false)
const loadingHistory = ref(false)
const historyError = ref('')
const orderLabels = { submitted: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' }
const purchases = ref<
  {
    id: string
    title: string
    status: keyof typeof orderLabels
    discountPercent: number
    pointsSpent: number
    totalCents: number
    createdAt: string
  }[]
>([])
const summary = ref<{ orderCount: number; spend: number; savings: number }>()
let seq = 0
async function load(n = 1) {
  const version = ++seq
  page.value = n
  more.value = false
  busy.value = true
  error.value = ''
  list.value = []
  goods.value = []
  entries.value = []
  plans.value = []
  const params = new URLSearchParams({ q: q.value, page: String(n) })
  try {
    if (hosts.value) {
      const result = await api<List<Plan>>(base + 'gifts')
      if (version !== seq) return
      plans.value = result.items.map((p) => ({ ...p, price: (p.priceCents / 100).toFixed(2) }))
    }
    if (mode.value === 'members') {
      params.set('kind', hosts.value ? 'host' : kind.value)
      params.set('status', status.value)
      if (hosts.value && tier.value) params.set('tier', tier.value)
      const data = await api<List<Application>>(base + 'applications?' + params)
      if (version !== seq) return
      list.value = data.items
      more.value = data.hasMore
    } else if (mode.value === 'goods') {
      const data = await api<List<Good>>(base + 'goods?' + params)
      if (version !== seq) return
      goods.value = data.items
      more.value = data.hasMore
    } else if (mode.value === 'ledger') {
      const data = await api<List<Entry> & { dailyPoints: number }>(base + 'points?' + params)
      if (version !== seq) return
      entries.value = data.items
      more.value = data.hasMore
      daily.value = previous.value = data.dailyPoints
    }
  } catch (e) {
    if (version === seq) error.value = e instanceof Error ? e.message : '读取失败'
  } finally {
    if (version === seq) busy.value = false
  }
}
function switchTo(next: typeof mode.value) {
  selected.value = undefined
  mode.value = next
  q.value = ''
  tier.value = ''
  kind.value = 'cooperation'
  status.value = hosts.value ? 'all' : 'pending'
  void load()
}
watch(
  () => props.tab,
  () => switchTo(points.value ? 'ledger' : 'members'),
  { immediate: true },
)
async function history(n: number) {
  const item = selected.value
  if (!item) return
  loadingHistory.value = true
  historyError.value = ''
  try {
    const result = await api<List<Event> & { summary: typeof summary.value; orders: typeof purchases.value }>(
      base + 'applications/' + item.id + '/history?page=' + n,
    )
    if (selected.value === item) {
      eventPage.value = n
      events.value = result.items
      moreEvents.value = result.hasMore
      summary.value = result.summary
      purchases.value = result.orders
    }
  } catch (e) {
    if (selected.value === item) historyError.value = e instanceof Error ? e.message : '读取记录失败'
  } finally {
    if (selected.value === item) loadingHistory.value = false
  }
}
function open(item: Application) {
  selected.value = item
  reference.value = reason.value = ''
  move.value = item.status === 'approved' ? 'pause' : 'restore'
  newTier.value = item.tier ?? 'star'
  summary.value = undefined
  purchases.value = []
  events.value = []
  moreEvents.value = false
  eventPage.value = 1
  void history(1)
}
async function save(path: string, method: string, body: unknown, prompt?: string) {
  if (saving.value || busy.value || (prompt && !window.confirm(prompt))) return
  saving.value = true
  const version = seq
  try {
    await api(base + path, { method, body })
    ElMessage.success('已保存')
    if (version === seq) {
      selected.value = undefined
      await load(page.value)
    }
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '保存失败')
  } finally {
    saving.value = false
  }
}
function review(item: Application, approved: boolean) {
  const host = approved && item.kind === 'host'
  if (host && !reference.value.trim()) return ElMessage.warning('请核实收款并填写流水号')
  if (!approved && !reason.value.trim()) return ElMessage.warning('请填写退回原因')
  return save(
    'applications/' + item.id,
    'POST',
    { status: approved ? 'approved' : 'rejected', reference: reference.value, note: reason.value },
    host
      ? '确认已足额收到 ' + money(item.feeCents) + ' 并开通 ' + item.percent / 10 + ' 折权益？'
      : approved
        ? '确定通过这份申请？'
        : '确定退回这份申请？',
  )
}
function manage(item: Application) {
  const isTier = move.value === 'tier'
  if (!reason.value.trim()) return ElMessage.warning('请填写操作原因')
  return save(
    'applications/' + item.id + '/manage',
    'POST',
    {
      action: move.value,
      expectedStatus: item.status,
      expectedTier: item.tier,
      reason: reason.value,
      ...(isTier ? { tier: newTier.value, revision: target.value?.revision } : {}),
    },
    isTier
      ? '确认调整为' + level(newTier.value) + '？本次只修改折扣权益，原收款、礼包和历史订单均保留。'
      : '确认对 ' + item.nickname + ' ' + moves[move.value] + '？',
  )
}
function savePlan(p: Plan) {
  return save(
    'gifts/' + p.tier,
    'PUT',
    {
      contents: p.contents,
      priceCents: Math.round(Number(p.price) * 100),
      percent: Number(p.percent),
      revision: p.revision,
    },
    '保存' + level(p.tier) + '的价格、折扣和礼包？仅对新申请生效。',
  )
}
const exporting = ref(false)
async function exportPartnersCsv() {
  if (exporting.value) return
  exporting.value = true
  try {
    const today = new Date().toISOString().slice(0, 10)
    if (mode.value === 'members') {
      const all: Application[] = []
      for (let p = 1; p <= 20; p++) {
        const params = new URLSearchParams({ q: q.value, page: String(p), kind: hosts.value ? 'host' : kind.value, status: status.value })
        if (hosts.value && tier.value) params.set('tier', tier.value)
        const data = await api<List<Application>>(base + 'applications?' + params)
        all.push(...data.items)
        if (!data.hasMore) break
      }
      if (!all.length) return ElMessage.info('暂无可导出记录')
      downloadCsv(
        (hosts.value ? '主理人名单与礼包_' : '达人与招商申请_') + today,
        ['昵称', '用户ID', '联系人', '电话', '类型/等级', '折扣', '费用', '状态', '收款流水', '礼包交付备注', '提交时间'],
        all.map((a) => [
          a.nickname,
          a.publicId,
          a.name,
          a.phone,
          level(a.tier) || kinds[a.kind],
          hosts.value ? a.percent / 10 + '折' : '',
          hosts.value ? money(a.feeCents) : '',
          statuses[a.status],
          a.payment_reference || '',
          a.deliveryNote || '',
          date(a.createdAt),
        ]),
      )
      ElMessage.success(`已导出 ${all.length} 条记录`)
    } else if (mode.value === 'ledger') {
      const all: Entry[] = []
      for (let p = 1; p <= 20; p++) {
        const data = await api<List<Entry>>(base + 'points?' + new URLSearchParams({ q: q.value, page: String(p) }))
        all.push(...data.items)
        if (!data.hasMore) break
      }
      if (!all.length) return ElMessage.info('暂无可导出记录')
      downloadCsv(
        '积分流水_' + today,
        ['昵称', '用户ID', '变动原因', '积分变动', '时间'],
        all.map((e) => [e.nickname, e.publicId, e.label, e.quantity, date(e.createdAt)]),
      )
      ElMessage.success(`已导出 ${all.length} 条流水`)
    }
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '导出失败')
  } finally {
    exporting.value = false
  }
}
</script>
<template>
  <nav class="admin-section-tabs">
    <template v-if="points">
      <button class="admin-button" :class="{ 'admin-primary': mode === 'ledger' }" @click="switchTo('ledger')">
        积分流水与签到规则
      </button>
      <button class="admin-button" :class="{ 'admin-primary': mode === 'goods' }" @click="switchTo('goods')">
        兑换商品
      </button>
    </template>
    <template v-else>
      <button class="admin-button" :class="{ 'admin-primary': mode === 'members' }" @click="switchTo('members')">
        {{ hosts ? '主理人名单与审核' : '达人与招商审核' }}
      </button>
      <button v-if="hosts" class="admin-button" :class="{ 'admin-primary': mode === 'offers' }" @click="switchTo('offers')">
        等级与礼包配置
      </button>
    </template>
  </nav>
  <section class="admin-panel partners">
    <form
      v-if="mode === 'ledger' && !busy && !error"
      class="admin-toolbar rule"
      @submit.prevent="save('points', 'PUT', { dailyPoints: daily, previous }, '修改每日签到积分？已领取的积分不受影响。')"
    >
      <label
        >每天首次签到
        <input v-model.number="daily" class="numeric" type="number" required min="1" max="100000" /> 积分</label
      >
      <button class="admin-button" :disabled="saving || previous === daily">保存规则</button>
    </form>
    <form v-if="mode !== 'offers'" class="admin-toolbar" @submit.prevent="load()">
      <div class="admin-search">
        <el-icon><Search /></el-icon>
        <input
          v-model.trim="q"
          maxlength="120"
          type="search"
          :placeholder="
            mode === 'goods'
              ? '搜索商品'
              : mode === 'ledger'
                ? '昵称、用户 ID 或变动原因'
                : '昵称、用户 ID、联系人、电话或流水号'
          "
        />
      </div>
      <template v-if="mode === 'members'">
        <select v-if="hosts" v-model="tier" aria-label="等级" @change="load()">
          <option value="">全部等级</option>
          <option v-for="h in hostPlans" :key="h.id" :value="h.id">{{ h.label }}</option>
        </select>
        <select v-else v-model="kind" aria-label="合作类型" @change="load()">
          <option value="cooperation">全部合作</option>
          <option value="creator">达人</option>
          <option value="franchise">招商加盟</option>
        </select>
        <select v-model="status" aria-label="状态" @change="load()">
          <option value="all">全部状态</option>
          <option v-for="(label, s) in statuses" :key="s" :value="s">{{ label }}</option>
        </select>
      </template>
      <button class="admin-button admin-primary" :disabled="busy">搜索</button>
      <button
        v-if="mode === 'members' || mode === 'ledger'"
        type="button"
        class="admin-button"
        :disabled="busy || exporting"
        @click="exportPartnersCsv"
      >
        <el-icon><Download /></el-icon>{{ exporting ? '导出中…' : '导出 CSV' }}
      </button>
    </form>
    <div v-if="busy" class="admin-empty">正在读取…</div>
    <div v-else-if="error" class="admin-empty" role="alert">
      {{ error }} <button class="admin-button" @click="load(page)">重试</button>
    </div>
    <div v-else-if="mode === 'offers'" class="offer-list">
      <p>等级调整只对之后提交的申请生效。已提交的礼包和折扣按提交时的信息保留。</p>
      <form v-for="p in plans" :key="p.tier" class="admin-editor offer" @submit.prevent="savePlan(p)">
        <strong>{{ level(p.tier) }}</strong>
        <label>礼包金额（元）<input v-model="p.price" type="number" min="0.01" max="100000" step="0.01" required /></label>
        <label>商品实付比例（%）<input v-model.number="p.percent" type="number" min="1" max="100" required /></label>
        <label
          >礼包明细<textarea v-model="p.contents" maxlength="500" rows="3" placeholder="请输入商品、规格与数量" />
        </label>
        <button class="admin-button" :disabled="saving">保存 · {{ p.percent / 10 }} 折</button>
      </form>
    </div>
    <div v-else-if="!list.length && !entries.length && !goods.length" class="admin-empty">暂无符合条件的记录</div>
    <div v-else class="admin-table-scroll">
      <table v-if="mode === 'members'">
        <thead>
          <tr>
            <th>申请账号</th>
            <th>联系人</th>
            <th>{{ hosts ? '等级与折扣' : '类型' }}</th>
            <th>提交时间</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in list" :key="a.id">
            <td>
              <strong>{{ a.nickname }}</strong
              ><small>{{ a.publicId }}</small>
            </td>
            <td>
              {{ a.name }}<small>{{ a.phone }}</small>
            </td>
            <td>
              {{ level(a.tier) || kinds[a.kind]
              }}<small v-if="hosts">{{ a.percent / 10 }} 折 · {{ money(a.feeCents) }}</small>
            </td>
            <td>{{ date(a.createdAt) }}</td>
            <td>
              <span
                :class="[
                  'admin-status',
                  a.status === 'pending'
                    ? 'admin-status-warning'
                    : a.status === 'approved'
                      ? 'admin-status-positive'
                      : 'admin-status-muted',
                ]"
                >{{ statuses[a.status] }}</span
              >
              <small v-if="hosts && a.status === 'approved'">{{ a.deliveryNote ? '礼包已交付' : '礼包待交付' }}</small>
            </td>
            <td>
              <button class="admin-text-button" @click="open(a)">
                {{ a.status === 'pending' ? '审核' : '详情与管理' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <table v-else-if="mode === 'ledger'">
        <thead>
          <tr>
            <th>账号</th>
            <th>变动原因</th>
            <th>积分变动</th>
            <th>时间</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(e, i) in entries" :key="i">
            <td>
              {{ e.nickname }}<small>{{ e.publicId }}</small>
            </td>
            <td>{{ e.label }}</td>
            <td>{{ e.quantity > 0 ? '+' : '' }}{{ e.quantity }}</td>
            <td>{{ date(e.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
      <table v-else>
        <thead>
          <tr>
            <th>商品</th>
            <th>门店</th>
            <th>兑换积分</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="g in goods" :key="g.id">
            <td>{{ g.title }}</td>
            <td>{{ g.provider }}</td>
            <td>
              <form @submit.prevent="save('goods/' + g.id, 'PUT', { points: g.points || null })">
                <input
                  v-model.number="g.points"
                  type="number"
                  class="numeric"
                  min="1"
                  max="1000000"
                  placeholder="留空停用"
                />
                <button class="admin-text-button" :disabled="saving">保存</button>
              </form>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <footer v-if="mode !== 'offers' && !error && !busy" class="admin-pagination">
      <button class="admin-text-button" :disabled="page === 1" @click="load(page - 1)">上一页</button>第 {{ page }} 页
      <button class="admin-text-button" :disabled="!more" @click="load(page + 1)">下一页</button>
    </footer>
  </section>
  <el-drawer
    :model-value="!!selected"
    size="min(520px,100%)"
    class="admin-drawer"
    title="入驻详情与管理"
    :close-on-click-modal="false"
    @close="selected = undefined"
  >
    <div v-if="selected" class="partner-detail">
      <header>
        <strong>{{ selected.nickname }} · {{ selected.publicId }}</strong
        ><span>{{ statuses[selected.status] }}</span>
      </header>
      <p>{{ kinds[selected.kind] }} · {{ selected.name }} · {{ selected.phone }}</p>
      <p>{{ selected.note }}</p>
      <p v-for="(a, i) in selected.accounts" :key="i">{{ a.platform }} · {{ a.handle }} · {{ a.followers }} 粉丝</p>
      <template v-if="hosts">
        <p>{{ level(selected.tier) }} · {{ selected.percent / 10 }} 折 · 原礼包 {{ money(selected.feeCents) }}</p>
        <p>{{ selected.giftContents || '暂无礼包明细' }}</p>
        <p v-if="selected.payment_reference">收款流水号 {{ selected.payment_reference }}</p>
        <p v-if="selected.deliveryNote">交付 {{ date(selected.fulfilledAt) }} · {{ selected.deliveryNote }}</p>
        <p v-if="summary">
          有效商城订单 {{ summary.orderCount }} 笔 · 消费 {{ money(summary.spend) }} · 优惠 {{ money(summary.savings) }}
        </p>
      </template>
      <p v-if="selected.reviewedAt">审核人 {{ selected.reviewer }} · {{ date(selected.reviewedAt) }}</p>
      <form v-if="selected.status === 'pending'" class="admin-editor" @submit.prevent="review(selected, true)">
        <label v-if="hosts"
          >收款流水号<input v-model="reference" required maxlength="120" placeholder="核实足额收款后填写"
        /></label>
        <label>审核备注<textarea v-model="reason" maxlength="300" rows="2" placeholder="退回时请说明原因" /></label>
        <div class="actions">
          <button class="admin-button admin-primary" :disabled="saving">{{ hosts ? '确认收款并开通' : '通过' }}</button>
          <button class="admin-button" type="button" :disabled="saving" @click="review(selected, false)">退回</button>
        </div>
      </form>
      <template v-else-if="selected.status !== 'rejected'">
        <form
          v-if="hosts && selected.status === 'approved' && !selected.deliveryNote"
          class="admin-editor"
          @submit.prevent="
            save('applications/' + selected.id + '/fulfill', 'POST', { note: reference }, '确定已完成礼包交付？')
          "
        >
          <label>礼包交付<input v-model="reference" required maxlength="180" placeholder="快递单号或交付说明" /></label>
          <button class="admin-button" :disabled="saving">记录交付</button>
        </form>
        <form class="admin-editor" @submit.prevent="manage(selected)">
          <label
            >权益管理<select v-model="move">
              <option v-if="selected.status === 'approved'" value="pause">暂停权益</option>
              <option v-else value="restore">恢复权益</option>
              <option v-if="hosts && selected.status === 'approved'" value="tier">调整等级</option>
              <option v-if="selected.status !== 'revoked'" value="revoke">撤销身份</option>
            </select></label
          >
          <label v-if="move === 'tier'"
            >调整为<select v-model="newTier">
              <option v-for="p in plans" :key="p.tier" :value="p.tier">{{ level(p.tier) }} · {{ p.percent / 10 }} 折</option>
            </select></label
          >
          <label
            >操作原因<input
              v-model="reason"
              required
              maxlength="300"
              :placeholder="move === 'tier' ? '填写调级依据' : '申请人可见'"
          /></label>
          <button class="admin-button" :disabled="saving">{{ moves[move] }}</button>
        </form>
      </template>
      <details v-if="purchases.length">
        <summary>最近商城订单 · {{ purchases.length }} 笔</summary>
        <article v-for="o in purchases" :key="o.id">
          {{ o.title }}
          <p>
            {{ orderLabels[o.status] }} · {{ o.pointsSpent ? o.pointsSpent + ' 积分' : money(o.totalCents) }}
            {{ o.discountPercent < 100 ? o.discountPercent / 10 + ' 折' : '' }}
          </p>
          <small>{{ date(o.createdAt) }}</small>
        </article>
      </details>
      <h3>申请与权益变更记录</h3>
      <p v-if="historyError">
        {{ historyError }} <button class="admin-text-button" @click="history(eventPage)">重试</button>
      </p>
      <p v-else-if="loadingHistory">正在读取…</p>
      <article v-for="(e, i) in events" :key="i">
        <b>{{ e.action }}</b> {{ level(e.tier) }} {{ e.tier ? e.percent / 10 + ' 折' : '' }}
        <p>{{ e.reason }}</p>
        <small>{{ date(e.createdAt) }} · {{ e.operator || '系统' }}</small>
      </article>
      <div class="actions">
        <button v-if="eventPage > 1" class="admin-text-button" @click="history(eventPage - 1)">上一页</button>
        <button v-if="moreEvents" class="admin-text-button" @click="history(eventPage + 1)">下一页</button>
      </div>
    </div>
  </el-drawer>
</template>
<style scoped>
.partners .admin-toolbar {
  flex-wrap: wrap;
}
.rule {
  background: #f6f9f3;
  border-radius: 14px 14px 0 0;
  font-size: 14px;
}
.numeric {
  padding: 9px;
  width: 115px;
  border-radius: 8px;
  border: 1px solid #dde5d8;
  margin: 0 8px;
}
.offer-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 18px;
  padding: 20px;
}
.offer-list p {
  grid-column: 1/-1;
  color: #61715b;
  margin: 0;
  font-size: 14px;
}
.partner-detail {
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.6;
  padding-bottom: 30px;
}
.partner-detail header,
.actions {
  display: flex;
  gap: 12px;
  justify-content: space-between;
  align-items: center;
}
.partner-detail header {
  background: #eaf4ee;
  border-radius: 10px;
  padding: 14px;
  font-size: 15px;
  color: #164f39;
}
.partner-detail .admin-editor,
.offer {
  display: grid;
  gap: 12px;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid #e3e9df;
  margin: 14px 0;
}
.partner-detail p {
  margin: 9px 0;
}
.partner-detail h3 {
  margin-top: 24px;
  font-size: 15px;
}
.partner-detail summary {
  cursor: pointer;
  font-size: 15px;
  font-weight: 650;
}
.partner-detail article {
  padding: 12px 0;
  border-bottom: 1px solid #eaeee7;
}
.partner-detail small {
  color: #687364;
}
</style>
