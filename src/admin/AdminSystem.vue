<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Clock, Download, Plus, Refresh, Search, ShoppingBag, User, Wallet } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { allowed, allowedModules, roleNames, type Role } from './navigation'
import { downloadCsv } from './csv'
import { api } from '../lib/api'

const props = defineProps<{ tab: string; role: Role }>()
const emit = defineEmits<{ 'summary-loaded': [summary: Record<string, number>] }>()

type Staff = { name: string; publicId: string; username: string; role: Role }
type Entry = { id: number; actor: string; method: string; resource: string; result: number; createdAt: string }
type Dashboard = {
  summary: Record<string, number>
  queue: { label: string; title: string; submittedAt: string }[]
  trend: { dayKey: string; total: number }[]
  gmvTrend?: { dayKey: string; gmvCents: number; orders: number }[]
  userTrend?: { dayKey: string; users: number }[]
}

const dashboard = ref<Dashboard>()
const staff = ref<Staff[]>([])
const logs = ref<Entry[]>([])
const name = ref('')
const role = ref<Role>('reviewer')
const page = ref(1)
const more = ref(false)
const busy = ref(false)
const error = ref('')

// P2-1: 趋势图表切换
const trendMode = ref<'gmv' | 'users' | 'reviews'>('gmv')

// P1-3: 后台直接新建员工账号弹窗
const createDialog = ref(false)
const createForm = ref({ username: '', displayName: '', password: '', role: 'operations' as Role })

// P2-2: 操作日志筛选
const auditQ = ref('')
const auditMethod = ref('')
const auditStatus = ref<'' | 'ok' | 'fail'>('')
const auditFrom = ref('')
const auditTo = ref('')

const date = (v: string) => new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
const money = (cents?: number) => '¥' + (Number(cents || 0) / 100).toFixed(2)
const show = (id: string) => allowed(props.role).some((i) => i.id === id)

const todoCards = [
  { key: 'refundExceptions', label: '退款异常告警', hash: 'refunds', critical: true },
  { key: 'refundReviews', label: '退款待审核', hash: 'refunds', critical: true },
  { key: 'pending', label: '内容待审', hash: 'reviews' },
  { key: 'reports', label: '举报待处理', hash: 'reports' },
  { key: 'orders', label: '订单待确认', hash: 'orders' },
  { key: 'qualifications', label: '资质待审', hash: 'stores/institutions' },
  { key: 'hosts', label: '主理人待审', hash: 'hosts' },
  { key: 'partners', label: '达人与加盟待审', hash: 'partners' },
  { key: 'support', label: '客服待回复', hash: 'support' },
]

const visibleTodos = computed(() => todoCards.filter((c) => show(c.hash)))
const totalPending = computed(() =>
  visibleTodos.value.reduce((sum, item) => sum + Number(dashboard.value?.summary[item.key] || 0), 0),
)
const featureMap = computed(() => allowedModules(props.role).filter((m) => m.id !== 'workbench'))

const activeTrend = computed(() => {
  const today = Date.now() + 8 * 3600000
  const days = Array.from({ length: 7 }, (_, i) => new Date(today - (6 - i) * 86400000).toISOString().slice(0, 10))
  const series = days.map((key) => {
    if (trendMode.value === 'gmv') {
      const hit = dashboard.value?.gmvTrend?.find((d) => d.dayKey === key)
      const val = Number(hit?.gmvCents || 0) / 100
      return { day: key.slice(5), value: val, display: val > 0 ? '¥' + val.toFixed(0) : '0' }
    }
    if (trendMode.value === 'users') {
      const hit = dashboard.value?.userTrend?.find((d) => d.dayKey === key)
      const val = Number(hit?.users || 0)
      return { day: key.slice(5), value: val, display: String(val) }
    }
    const hit = dashboard.value?.trend.find((d) => d.dayKey === key)
    const val = Number(hit?.total || 0)
    return { day: key.slice(5), value: val, display: String(val) }
  })
  const max = Math.max(1, ...series.map((s) => s.value))
  return series.map((s) => ({ ...s, height: Math.round((s.value / max) * 110) }))
})

async function load(n = 1) {
  error.value = ''
  busy.value = true
  try {
    if (props.tab === 'dashboard') {
      dashboard.value = await api('/admin/dashboard')
      if (dashboard.value?.summary) emit('summary-loaded', dashboard.value.summary)
    }
    if (props.tab === 'staff') staff.value = (await api<{ items: Staff[] }>('/admin/staff')).items
    if (props.tab === 'audit') {
      const params = new URLSearchParams({ page: String(n) })
      if (auditQ.value.trim()) params.set('q', auditQ.value.trim())
      if (auditMethod.value) params.set('method', auditMethod.value)
      if (auditStatus.value) params.set('status', auditStatus.value)
      if (auditFrom.value) params.set('from', auditFrom.value)
      if (auditTo.value) params.set('to', auditTo.value)
      const data = await api<{ items: Entry[]; hasMore: boolean }>('/admin/audit?' + params)
      logs.value = data.items
      more.value = data.hasMore
      page.value = n
    }
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

function resetAuditFilters() {
  auditQ.value = ''
  auditMethod.value = ''
  auditStatus.value = ''
  auditFrom.value = ''
  auditTo.value = ''
  void load(1)
}

function exportAuditCsv() {
  if (!logs.value.length) return ElMessage.info('当前页暂无日志')
  downloadCsv(
    '后台操作审计日志_第' + page.value + '页_' + new Date().toISOString().slice(0, 10),
    ['ID', '操作人', '方式', '目标路径', '状态码', '时间'],
    logs.value.map((e) => [e.id, e.actor || '系统', e.method, e.resource, e.result, date(e.createdAt)]),
  )
}

async function assign(username: string, level: Role | null) {
  if (!username || busy.value) return
  try {
    await ElMessageBox.confirm(
      username + ' · ' + (level ? roleNames[level] : '撤销管理权限') + '，该账号将需要重新登录。',
      '确认调整权限',
    )
    busy.value = true
    await api('/admin/staff', { method: 'PUT', body: { username, role: level } })
    name.value = ''
    await load()
  } catch (e) {
    if (e instanceof Error) ElMessage.error(e.message)
  } finally {
    busy.value = false
  }
}

async function createStaff() {
  if (busy.value) return
  busy.value = true
  try {
    await api('/admin/staff/create', { method: 'POST', body: createForm.value })
    createDialog.value = false
    createForm.value = { username: '', displayName: '', password: '', role: 'operations' }
    ElMessage.success('员工账号已创建并开通后台权限')
    await load()
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '创建失败')
  } finally {
    busy.value = false
  }
}

async function resetStaffPassword(s: Staff) {
  try {
    const { value } = await ElMessageBox.prompt(`为「${s.name}（${s.username}）」设置新的登录密码（至少 8 位）：`, '重置员工密码', {
      inputType: 'password',
      inputValidator: (v) => (v && v.length >= 8 && v.length <= 128) || '密码需为 8–128 位字符',
      confirmButtonText: '确认重置',
      cancelButtonText: '取消',
    })
    busy.value = true
    await api('/admin/staff/' + encodeURIComponent(s.username) + '/reset-password', {
      method: 'POST',
      body: { password: value },
    })
    ElMessage.success(`已重置 ${s.username} 的密码，原登录会话已失效`)
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') ElMessage.error(e instanceof Error ? e.message : '重置失败')
  } finally {
    busy.value = false
  }
}

onMounted(() => load())
</script>

<template>
  <div v-if="error" class="admin-error">{{ error }} <button class="admin-button" @click="load()">重试</button></div>

  <section v-else-if="tab === 'dashboard' && dashboard" class="workbench">
    <!-- P2-1: 经营核心指标 KPI 卡 -->
    <div class="data-strip">
      <component
        :is="show('payments') ? 'a' : 'div'"
        class="kpi-card kpi-emerald"
        :class="{ 'kpi-clickable': show('payments') }"
        :href="show('payments') ? '#payments' : undefined"
      >
        <div class="kpi-top">
          <small>今日成交额（GMV）</small>
          <span class="kpi-icon"><el-icon><Wallet /></el-icon></span>
        </div>
        <strong>{{ money(dashboard.summary.todayGmvCents) }}</strong>
        <span class="kpi-sub">近 7 日 {{ money(dashboard.summary.weekGmvCents) }} · 退款 {{ money(dashboard.summary.weekRefundCents) }}</span>
      </component>

      <component
        :is="show('orders') ? 'a' : 'div'"
        class="kpi-card kpi-teal"
        :class="{ 'kpi-clickable': show('orders') }"
        :href="show('orders') ? '#orders' : undefined"
      >
        <div class="kpi-top">
          <small>今日有效订单</small>
          <span class="kpi-icon"><el-icon><ShoppingBag /></el-icon></span>
        </div>
        <strong>{{ dashboard.summary.todayOrders ?? 0 }}</strong>
        <span class="kpi-sub">近 7 日 {{ dashboard.summary.weekOrders ?? 0 }} 笔 · 待确认 {{ dashboard.summary.orders ?? 0 }}</span>
      </component>

      <component
        :is="show('users') ? 'a' : 'div'"
        class="kpi-card kpi-sage"
        :class="{ 'kpi-clickable': show('users') }"
        :href="show('users') ? '#users' : undefined"
      >
        <div class="kpi-top">
          <small>平台注册用户</small>
          <span class="kpi-icon"><el-icon><User /></el-icon></span>
        </div>
        <strong>{{ dashboard.summary.users ?? 0 }}</strong>
        <span class="kpi-sub">近 7 日新增 +{{ dashboard.summary.weekNewUsers ?? 0 }} · 门店 {{ dashboard.summary.stores ?? 0 }}</span>
      </component>

      <component
        :is="show('reviews') ? 'a' : 'div'"
        class="kpi-card kpi-amber"
        :class="{ 'kpi-clickable': show('reviews') }"
        :href="show('reviews') ? '#reviews' : undefined"
      >
        <div class="kpi-top">
          <small>当前待审核内容</small>
          <span class="kpi-icon"><el-icon><Clock /></el-icon></span>
        </div>
        <strong>{{ dashboard.summary.pending ?? 0 }}</strong>
        <span class="kpi-sub">累计已通过 {{ dashboard.summary.approved ?? 0 }} 条</span>
      </component>
    </div>

    <!-- 待办提醒（含退款异常与退款待审核告警） -->
    <div v-if="visibleTodos.length" class="admin-panel todo-panel">
      <h2>
        <span>待办与异常告警 <em v-if="totalPending > 0" class="todo-total">{{ totalPending }} 项待处理</em></span>
        <button class="admin-text-button" :disabled="busy" @click="load()">{{ busy ? '刷新中…' : '刷新数据' }}</button>
      </h2>
      <div class="todos">
        <a
          v-for="c in visibleTodos"
          :key="c.key"
          :href="'#' + c.hash"
          class="todo-item"
          :class="{
            urgent: Number(dashboard.summary[c.key] || 0) > 0,
            critical: c.critical && Number(dashboard.summary[c.key] || 0) > 0,
          }"
        >
          <span>{{ c.label }}</span>
          <b>{{ dashboard.summary[c.key] ?? 0 }}</b>
          <i>›</i>
        </a>
      </div>
    </div>

    <!-- 全站功能导航地图 -->
    <div class="admin-panel feature-map-panel">
      <h2>
        <span>全站功能导航地图</span>
        <small class="map-hint">点击任意子功能直达对应页面，也可按顶栏搜索框快速定位</small>
      </h2>
      <div class="feature-map-grid">
        <article v-for="mod in featureMap" :key="mod.id" class="feature-map-card">
          <header class="feature-map-head">
            <span class="feature-map-icon"><el-icon><component :is="mod.icon" /></el-icon></span>
            <div>
              <h3>{{ mod.title }}</h3>
              <p>{{ mod.description }}</p>
            </div>
          </header>
          <div class="feature-map-links">
            <a v-for="l in mod.links" :key="l.id" :href="'#' + l.id" class="feature-pill">
              <span>{{ l.title }}</span>
              <b
                v-if="
                  l.badgeKey &&
                  (l.badgeKey === 'refundAlerts'
                    ? Number(dashboard.summary.refundReviews || 0) + Number(dashboard.summary.refundExceptions || 0)
                    : Number(dashboard.summary[l.badgeKey] || 0)) > 0
                "
                class="feature-pill-badge"
              >
                {{
                  (l.badgeKey === 'refundAlerts'
                    ? Number(dashboard.summary.refundReviews || 0) + Number(dashboard.summary.refundExceptions || 0)
                    : Number(dashboard.summary[l.badgeKey] || 0)) > 99
                    ? '99+'
                    : l.badgeKey === 'refundAlerts'
                      ? Number(dashboard.summary.refundReviews || 0) + Number(dashboard.summary.refundExceptions || 0)
                      : dashboard.summary[l.badgeKey]
                }}
              </b>
            </a>
          </div>
        </article>
      </div>
    </div>

    <!-- 趋势图表 + 最新待审 -->
    <div class="work-columns">
      <div class="admin-panel">
        <h2 class="trend-head">
          <span>近七日经营趋势</span>
          <div class="trend-switch">
            <button type="button" :class="{ active: trendMode === 'gmv' }" @click="trendMode = 'gmv'">成交额</button>
            <button type="button" :class="{ active: trendMode === 'users' }" @click="trendMode = 'users'">新增用户</button>
            <button type="button" :class="{ active: trendMode === 'reviews' }" @click="trendMode = 'reviews'">内容提交</button>
          </div>
        </h2>
        <div class="trend">
          <div v-for="t in activeTrend" :key="t.day">
            <b>{{ t.display }}</b>
            <i :style="{ height: t.height + 4 + 'px' }" />
            <span>{{ t.day }}</span>
          </div>
        </div>
      </div>

      <div v-if="show('reviews')" class="admin-panel">
        <h2>
          <span>最新待审内容</span>
          <a href="#reviews">进入审核中心 ›</a>
        </h2>
        <p v-if="!dashboard.queue.length" class="queue-empty">当前暂无待审内容，所有频道均已清空</p>
        <div v-else class="queue-list">
          <a v-for="(row, i) in dashboard.queue" :key="i" class="work-queue" href="#reviews">
            <span class="queue-tag">{{ row.label }}</span>
            <strong>{{ row.title }}</strong>
            <small>{{ date(row.submittedAt) }}</small>
          </a>
        </div>
      </div>
    </div>
  </section>

  <!-- 管理员与角色（P1-3 支持直接创建员工账号 + 重置密码） -->
  <section v-else-if="tab === 'staff'" class="admin-panel">
    <form class="admin-toolbar staff-toolbar" @submit.prevent="assign(name, role)">
      <input v-model.trim="name" required placeholder="输入已有网页账号分配岗位" maxlength="32">
      <select v-model="role" aria-label="岗位">
        <option value="operations">运营</option>
        <option value="reviewer">审核员</option>
        <option value="support">客服</option>
        <option value="finance">财务</option>
      </select>
      <button class="admin-button" type="submit" :disabled="busy">分配岗位</button>
      <button class="admin-button admin-primary staff-create-btn" type="button" @click="createDialog = true">
        <el-icon><Plus /></el-icon>新建员工账号
      </button>
    </form>
    <p class="job-info">该岗位可访问 · {{ allowed(role).map((i) => i.title).join('、') }}</p>
    <div class="admin-table-scroll">
      <table>
        <thead>
          <tr>
            <th>昵称</th>
            <th>用户 ID</th>
            <th>账号</th>
            <th>岗位</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in staff" :key="s.publicId">
            <td><strong>{{ s.name }}</strong></td>
            <td>{{ s.publicId }}</td>
            <td>{{ s.username }}</td>
            <td><span class="role-chip">{{ roleNames[s.role] }}</span></td>
            <td class="admin-actions">
              <template v-if="s.role !== 'admin'">
                <button class="admin-text-button" @click="name = s.username; role = s.role">调整岗位</button>
                <button class="admin-text-button" @click="resetStaffPassword(s)">重置密码</button>
                <button class="admin-text-button admin-text-danger" @click="assign(s.username, null)">撤销</button>
              </template>
              <span v-else class="admin-muted">系统主管理员</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <el-dialog v-model="createDialog" title="新建员工后台账号" width="min(440px, 94vw)" destroy-on-close>
      <form class="admin-editor" @submit.prevent="createStaff">
        <label>登录账号（3–32 位字母/数字/下划线）<input v-model.trim="createForm.username" pattern="[A-Za-z0-9_]{3,32}" required></label>
        <label>员工姓名 / 昵称<input v-model.trim="createForm.displayName" maxlength="40" required></label>
        <label>初始密码（至少 8 位）<input v-model="createForm.password" type="password" minlength="8" maxlength="128" required></label>
        <label>分配岗位
          <select v-model="createForm.role">
            <option value="operations">运营</option>
            <option value="reviewer">审核员</option>
            <option value="support">客服</option>
            <option value="finance">财务</option>
          </select>
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
          <button class="admin-button" type="button" :disabled="busy" @click="createDialog = false">取消</button>
          <button class="admin-button admin-primary" type="submit" :disabled="busy">{{ busy ? '创建中…' : '确认创建' }}</button>
        </div>
      </form>
    </el-dialog>
  </section>

  <!-- 操作审计日志（P2-2 支持搜索、方式、结果、日期筛选与 CSV 导出） -->
  <section v-else-if="tab === 'audit'" class="admin-panel">
    <form class="admin-toolbar audit-toolbar" @submit.prevent="load(1)">
      <div class="admin-search">
        <el-icon><Search /></el-icon>
        <input v-model="auditQ" type="search" maxlength="120" placeholder="搜索操作人、账号或接口路径…" @search="!auditQ && load(1)">
      </div>
      <select v-model="auditMethod" aria-label="操作方式" @change="load(1)">
        <option value="">全部操作</option>
        <option value="POST">POST 新增/提交</option>
        <option value="PUT">PUT 修改/保存</option>
        <option value="PATCH">PATCH 状态变更</option>
        <option value="DELETE">DELETE 删除</option>
        <option value="ROLE">ROLE 角色调整</option>
        <option value="STAFF_CREATE">STAFF_CREATE 新建员工</option>
        <option value="RESET_PWD">RESET_PWD 重置密码</option>
      </select>
      <select v-model="auditStatus" aria-label="结果" @change="load(1)">
        <option value="">全部结果</option>
        <option value="ok">仅成功</option>
        <option value="fail">仅失败</option>
      </select>
      <div class="audit-dates">
        <input v-model="auditFrom" type="date" aria-label="开始日期">
        <span>至</span>
        <input v-model="auditTo" type="date" aria-label="结束日期">
      </div>
      <button class="admin-button admin-primary" type="submit" :disabled="busy">查询</button>
      <button v-if="auditQ || auditMethod || auditStatus || auditFrom || auditTo" type="button" class="admin-button" @click="resetAuditFilters">重置</button>
      <button type="button" class="admin-button" :disabled="!logs.length" @click="exportAuditCsv"><el-icon><Download /></el-icon>导出本页</button>
      <button type="button" class="admin-button admin-icon-button admin-reload" title="刷新" :disabled="busy" @click="load(page)"><el-icon><Refresh /></el-icon></button>
    </form>

    <div v-if="logs.length" class="admin-table-scroll">
      <table>
        <thead>
          <tr>
            <th>操作人</th>
            <th>操作</th>
            <th>目标</th>
            <th>结果</th>
            <th>时间</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="e in logs" :key="e.id">
            <td><strong>{{ e.actor || '系统' }}</strong></td>
            <td><span class="method-pill">{{ e.method }}</span></td>
            <td class="resource-col">{{ e.resource }}</td>
            <td>
              <span :class="['admin-status', e.result < 400 ? 'admin-status-positive' : 'admin-status-warning']">
                {{ e.result < 400 ? '成功' : '失败' }} · {{ e.result }}
              </span>
            </td>
            <td class="time-col">{{ date(e.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="admin-empty">{{ busy ? '正在读取日志…' : '暂无符合条件的操作记录' }}</div>
    <footer class="admin-pagination">
      <span>本页 {{ logs.length }} 条</span>
      <div>
        <button class="admin-button" :disabled="page <= 1 || busy" @click="load(page - 1)">上一页</button>
        第 {{ page }} 页
        <button class="admin-button" :disabled="!more || busy" @click="load(page + 1)">下一页</button>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.workbench { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
.workbench .admin-panel { padding: 18px 20px; }

.data-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.kpi-card {
  display: flex; flex-direction: column; gap: 6px; padding: 17px 19px;
  border-radius: 14px; color: #162820; text-decoration: none;
  background: #ffffff; border: 1px solid #e4ece7;
  box-shadow: 0 1px 2px rgba(16, 40, 29, 0.03), 0 4px 12px rgba(16, 40, 29, 0.02);
  transition: border-color 0.16s, box-shadow 0.16s, transform 0.16s;
}
.kpi-clickable:hover { border-color: #c2d9cb; box-shadow: 0 6px 18px rgba(20, 62, 44, 0.07); transform: translateY(-1px); }
.kpi-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.kpi-card small { color: #64776c; font-size: 13px; font-weight: 560; }
.kpi-icon { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; font-size: 16px; }
.kpi-emerald .kpi-icon { background: #e8f5ed; color: #1b6346; }
.kpi-teal .kpi-icon { background: #e7f4f3; color: #1c6a66; }
.kpi-sage .kpi-icon { background: #edf5ea; color: #316938; }
.kpi-amber .kpi-icon { background: #fff3df; color: #b56513; }
.kpi-card strong { font-size: 28px; font-weight: 760; line-height: 1.15; font-variant-numeric: tabular-nums; color: #13281f; }
.kpi-amber strong { color: #b45616; }
.kpi-sub { font-size: 12px; color: #75887d; }

.workbench h2 {
  display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
  font-size: 15px; font-weight: 700; margin: 0 0 14px; color: #192f26;
}
.workbench h2 a { color: #1d6449; text-decoration: none; font-size: 13px; font-weight: 600; }
.workbench h2 a:hover { text-decoration: underline; }
.todo-total {
  display: inline-block; margin-left: 8px; padding: 2px 9px; border-radius: 999px;
  background: #fdece8; color: #b83b2a; font-style: normal; font-size: 12px; font-weight: 650;
}

.todos { display: grid; grid-template-columns: repeat(auto-fill, minmax(188px, 1fr)); gap: 10px; }
.todo-item {
  display: flex; align-items: center; gap: 8px; padding: 11px 13px; border-radius: 10px;
  background: #f6f9f7; border: 1px solid #e5ede8; color: #4a5d53; text-decoration: none;
  font-size: 13px; font-weight: 550; transition: all 0.15s;
}
.todo-item b { margin-left: auto; font-size: 17px; font-variant-numeric: tabular-nums; color: #697c71; }
.todo-item i { font-style: normal; color: #90a397; }
.todo-item:hover { background: #eaf4ed; border-color: #c2dccb; color: #194d39; }
.todo-item.urgent { background: #fff8f3; border-color: #f4d6c7; color: #603120; }
.todo-item.urgent b { color: #c43c27; }
.todo-item.critical { background: #fff1ee; border-color: #ebb7ad; color: #8c2317; font-weight: 640; }

.map-hint { font-size: 12px; font-weight: 450; color: #718378; }
.feature-map-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(275px, 1fr)); gap: 12px; }
.feature-map-card {
  display: flex; flex-direction: column; gap: 11px; padding: 14px 16px;
  border-radius: 12px; border: 1px solid #e4ece6; background: #fbfdfb;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.feature-map-card:hover { border-color: #bfd6c7; box-shadow: 0 4px 12px rgba(24, 65, 48, 0.05); }
.feature-map-head { display: flex; align-items: flex-start; gap: 10px; }
.feature-map-icon {
  display: grid; place-items: center; flex: none; width: 32px; height: 32px;
  border-radius: 9px; background: #e6f2ea; color: #1f5c44; font-size: 16px;
}
.feature-map-head h3 { margin: 0; font-size: 14px; font-weight: 700; color: #1a3027; }
.feature-map-head p { margin: 2px 0 0; font-size: 12px; line-height: 1.45; color: #6c7e73; }
.feature-map-links { display: flex; flex-wrap: wrap; gap: 6px; }
.feature-pill {
  display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px;
  border-radius: 8px; border: 1px solid #dce6df; background: #fff;
  color: #28473b; font-size: 12px; font-weight: 550; text-decoration: none; transition: all 0.14s;
}
.feature-pill:hover { border-color: #1d6449; background: #1d6449; color: #fff; }
.feature-pill-badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px;
  padding: 0 5px; border-radius: 999px; background: #d64531; color: #fff; font-size: 10px; font-weight: 700;
}
.feature-pill:hover .feature-pill-badge { background: #fff; color: #c43c27; }

.work-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.trend-switch { display: inline-flex; padding: 3px; border-radius: 8px; background: #ebf1ed; gap: 2px; }
.trend-switch button {
  border: 0; padding: 4px 10px; border-radius: 6px; background: transparent;
  color: #54685d; font: inherit; font-size: 12px; font-weight: 550; cursor: pointer;
}
.trend-switch button.active { background: #fff; color: #145038; font-weight: 680; box-shadow: 0 1px 2px rgba(18, 52, 37, 0.09); }
.trend { display: flex; justify-content: space-around; height: 162px; align-items: end; font-size: 12px; color: #68776d; }
.trend div { text-align: center; flex: 1; }
.trend b { font-size: 11px; font-weight: 650; color: #2b4439; }
.trend i { display: block; margin: 6px auto; border-radius: 5px 5px 2px 2px; background: #7ab094; width: 42%; }
.trend div:last-child i { background: #1d6449; }

.queue-empty { margin: 22px 0 8px; color: #6e7f74; font-size: 13px; text-align: center; }
.queue-list { display: flex; flex-direction: column; }
.work-queue {
  padding: 10px 6px; display: flex; align-items: center; gap: 10px;
  border-top: 1px solid var(--admin-line); text-decoration: none; border-radius: 6px;
}
.work-queue:first-child { border-top: 0; }
.work-queue:hover { background: #f2f7f4; }
.queue-tag { flex-shrink: 0; padding: 2px 8px; border-radius: 6px; background: #eaf3ed; color: #215b43; font-size: 11px; font-weight: 650; }
.work-queue strong { color: #1f352c; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.work-queue small { margin-left: auto; flex-shrink: 0; font-size: 12px; color: #7b8c82; }

.staff-toolbar, .audit-toolbar { flex-wrap: wrap; }
.staff-create-btn { margin-left: auto; }
.role-chip { padding: 3px 9px; border-radius: 999px; background: #eaf4ee; color: #18583f; font-size: 12px; font-weight: 620; }
.job-info { color: #69776d; font-size: 13px; padding: 10px 18px; margin: 0; border-bottom: 1px solid #eef2ef; line-height: 1.7; background: #fafcfb; }
.audit-dates { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #6b7d72; }
.audit-dates input { min-height: 36px; padding: 0 8px; border: 1px solid #dae3dd; border-radius: 9px; background: #fff; font: inherit; font-size: 12px; }
.method-pill { padding: 2px 8px; border-radius: 6px; background: #eef3f0; color: #314b3e; font-family: ui-monospace, monospace; font-size: 11px; font-weight: 650; }
.resource-col { font-family: ui-monospace, monospace; font-size: 12px; color: #2c4137; overflow-wrap: anywhere; }
.time-col { white-space: nowrap; font-size: 12px; color: #6c7e73; }

@media (max-width: 1100px) {
  .data-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .work-columns { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .workbench .admin-panel { padding: 15px 13px; }
  .map-hint, .work-queue small { display: none; }
}
</style>
