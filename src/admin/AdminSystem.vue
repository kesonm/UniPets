<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { CircleCheck, Clock, Shop, User } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { allowed, allowedModules, roleNames, type Role } from './navigation'
import { api } from '../lib/api'

const props = defineProps<{ tab: string; role: Role }>()
const emit = defineEmits<{ 'summary-loaded': [summary: Record<string, number>] }>()

type Staff = { name: string; publicId: string; username: string; role: Role }
type Entry = { id: number; actor: string; method: string; resource: string; result: number; createdAt: string }
type Dashboard = {
  summary: Record<string, number>
  queue: { label: string; title: string; submittedAt: string }[]
  trend: { dayKey: string; total: number }[]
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

const date = (v: string) => new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
const show = (id: string) => allowed(props.role).some((i) => i.id === id)

const kpis = [
  { key: 'users', label: '注册用户', hash: 'users', icon: User, tone: 'emerald' },
  { key: 'stores', label: '登记门店', hash: 'stores', icon: Shop, tone: 'teal' },
  { key: 'approved', label: '审核通过', hash: 'history', icon: CircleCheck, tone: 'sage' },
  { key: 'pending', label: '等待审核', hash: 'reviews', icon: Clock, tone: 'amber' },
]

const todoCards = [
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

const trend = computed(() => {
  const today = Date.now() + 8 * 3600000
  const series = Array.from({ length: 7 }, (_, i) => {
    const key = new Date(today - (6 - i) * 86400000).toISOString().slice(0, 10)
    return { day: key.slice(5), value: Number(dashboard.value?.trend.find((d) => d.dayKey === key)?.total || 0) }
  })
  const max = Math.max(1, ...series.map((s) => s.value))
  return series.map((s) => ({ ...s, height: Math.round((s.value / max) * 116) }))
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
      const data = await api<{ items: Entry[]; hasMore: boolean }>('/admin/audit?page=' + n)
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

onMounted(() => load())
</script>

<template>
  <div v-if="error" class="admin-error">{{ error }} <button class="admin-button" @click="load()">重试</button></div>

  <section v-else-if="tab === 'dashboard' && dashboard" class="workbench">
    <div class="data-strip">
      <component
        :is="show(item.hash) ? 'a' : 'div'"
        v-for="item in kpis"
        :key="item.key"
        class="kpi-card"
        :class="['kpi-' + item.tone, { 'kpi-clickable': show(item.hash) }]"
        :href="show(item.hash) ? '#' + item.hash : undefined"
      >
        <div class="kpi-top">
          <small>{{ item.label }}</small>
          <span class="kpi-icon"><el-icon><component :is="item.icon" /></el-icon></span>
        </div>
        <strong>{{ dashboard.summary[item.key] ?? 0 }}</strong>
        <span v-if="show(item.hash)" class="kpi-go">进入查看 ›</span>
      </component>
    </div>

    <div v-if="visibleTodos.length" class="admin-panel todo-panel">
      <h2>
        <span>待办提醒 <em v-if="totalPending > 0" class="todo-total">{{ totalPending }} 项待处理</em></span>
        <button class="admin-text-button" :disabled="busy" @click="load()">{{ busy ? '刷新中…' : '刷新数据' }}</button>
      </h2>
      <div class="todos">
        <a
          v-for="c in visibleTodos"
          :key="c.key"
          :href="'#' + c.hash"
          class="todo-item"
          :class="{ urgent: Number(dashboard.summary[c.key] || 0) > 0 }"
        >
          <span>{{ c.label }}</span>
          <b>{{ dashboard.summary[c.key] ?? 0 }}</b>
          <i>›</i>
        </a>
      </div>
    </div>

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
              <b v-if="l.badgeKey && Number(dashboard.summary[l.badgeKey] || 0) > 0" class="feature-pill-badge">
                {{ Number(dashboard.summary[l.badgeKey]) > 99 ? '99+' : dashboard.summary[l.badgeKey] }}
              </b>
            </a>
          </div>
        </article>
      </div>
    </div>

    <div class="work-columns">
      <div class="admin-panel">
        <h2><span>近七日内容提交趋势</span></h2>
        <div class="trend">
          <div v-for="t in trend" :key="t.day">
            <b>{{ t.value }}</b>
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

  <section v-else-if="tab === 'staff'" class="admin-panel">
    <form class="admin-toolbar" @submit.prevent="assign(name, role)">
      <input v-model.trim="name" required placeholder="已注册的网页账号" maxlength="32">
      <select v-model="role" aria-label="岗位">
        <option value="operations">运营</option>
        <option value="reviewer">审核员</option>
        <option value="support">客服</option>
        <option value="finance">财务</option>
      </select>
      <button class="admin-button admin-primary" :disabled="busy">分配岗位</button>
    </form>
    <p class="job-info">可访问 · {{ allowed(role).map((i) => i.title).join('、') }}</p>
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
            <td>{{ s.name }}</td>
            <td>{{ s.publicId }}</td>
            <td>{{ s.username }}</td>
            <td>{{ roleNames[s.role] }}</td>
            <td>
              <template v-if="s.role !== 'admin'">
                <button class="admin-text-button" @click="name = s.username; role = s.role">调整</button>
                　
                <button class="admin-text-button admin-text-danger" @click="assign(s.username, null)">撤销</button>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <section v-else-if="tab === 'audit'" class="admin-panel">
    <div class="admin-table-scroll">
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
            <td>{{ e.actor }}</td>
            <td>{{ e.method }}</td>
            <td>{{ e.resource }}</td>
            <td>{{ e.result < 400 ? '成功' : '失败' }} · {{ e.result }}</td>
            <td>{{ date(e.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!logs.length" class="admin-empty">暂无操作记录</div>
    <footer class="admin-pagination">
      <button class="admin-button" :disabled="page <= 1 || busy" @click="load(page - 1)">上一页</button>
      第 {{ page }} 页
      <button class="admin-button" :disabled="!more || busy" @click="load(page + 1)">下一页</button>
    </footer>
  </section>
</template>

<style scoped>
.workbench { display: grid; gap: 18px; grid-template-columns: minmax(0, 1fr); }
.workbench .admin-panel { padding: 20px 22px; }

.data-strip {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px;
}
.kpi-card {
  display: flex; flex-direction: column; gap: 6px; padding: 18px 20px;
  border-radius: 14px; color: #162820; text-decoration: none;
  background: #ffffff; border: 1px solid #e4ece7;
  box-shadow: 0 1px 2px rgba(16, 40, 29, 0.03), 0 4px 12px rgba(16, 40, 29, 0.02);
  transition: border-color 0.16s, box-shadow 0.16s, transform 0.16s;
}
.kpi-clickable:hover {
  border-color: #c2d9cb;
  box-shadow: 0 6px 18px rgba(20, 62, 44, 0.07);
  transform: translateY(-1px);
}
.kpi-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.kpi-card small { color: #64776c; font-size: 13px; font-weight: 560; }
.kpi-icon {
  display: grid; place-items: center; width: 32px; height: 32px;
  border-radius: 9px; font-size: 16px;
}
.kpi-emerald .kpi-icon { background: #e8f5ed; color: #1b6346; }
.kpi-teal .kpi-icon { background: #e7f4f3; color: #1c6a66; }
.kpi-sage .kpi-icon { background: #edf5ea; color: #316938; }
.kpi-amber .kpi-icon { background: #fff3df; color: #b56513; }
.kpi-card strong { font-size: 30px; font-weight: 760; line-height: 1.15; font-variant-numeric: tabular-nums; color: #13281f; }
.kpi-amber strong { color: #b45616; }
.kpi-go { margin-top: 2px; font-size: 12px; color: #7a8d82; transition: color 0.15s; }
.kpi-clickable:hover .kpi-go { color: #1d6449; }

.workbench h2 {
  display: flex; justify-content: space-between; align-items: center; gap: 12px;
  font-size: 16px; font-weight: 700; margin: 0 0 14px; color: #192f26;
}
.workbench h2 a { color: #24654c; text-decoration: none; font-size: 13px; font-weight: 600; }
.workbench h2 a:hover { text-decoration: underline; }
.todo-total {
  display: inline-block; margin-left: 8px; padding: 2px 9px; border-radius: 999px;
  background: #fdece8; color: #b83b2a; font-style: normal; font-size: 12px; font-weight: 650;
}

.todos { display: grid; grid-template-columns: repeat(auto-fill, minmax(195px, 1fr)); gap: 10px; }
.todo-item {
  display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-radius: 10px;
  background: #f5f8f6; border: 1px solid #e4ece6; color: #4a5d53; text-decoration: none;
  font-size: 13px; font-weight: 550; transition: all .15s;
}
.todo-item b { margin-left: auto; font-size: 18px; font-variant-numeric: tabular-nums; color: #697c71; }
.todo-item i { font-style: normal; color: #90a397; }
.todo-item:hover { background: #eaf4ed; border-color: #c2dccb; color: #194d39; }
.todo-item.urgent { background: #fff7f2; border-color: #f4d3c5; color: #5b2e1e; }
.todo-item.urgent b { color: #c43c27; }
.todo-item.urgent:hover { background: #ffece3; border-color: #ebb7a2; }

.map-hint { font-size: 12px; font-weight: 450; color: #718378; }
.feature-map-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px;
}
.feature-map-card {
  display: flex; flex-direction: column; gap: 12px; padding: 15px 16px;
  border-radius: 12px; border: 1px solid #e4ece6; background: #fbfdfb;
  transition: border-color .15s, box-shadow .15s;
}
.feature-map-card:hover { border-color: #bfd6c7; box-shadow: 0 4px 12px rgba(24, 65, 48, 0.05); }
.feature-map-head { display: flex; align-items: flex-start; gap: 10px; }
.feature-map-icon {
  display: grid; place-items: center; flex: none; width: 34px; height: 34px;
  border-radius: 9px; background: #e6f2ea; color: #1f5c44; font-size: 17px;
}
.feature-map-head h3 { margin: 0; font-size: 14px; font-weight: 700; color: #1a3027; }
.feature-map-head p { margin: 3px 0 0; font-size: 12px; line-height: 1.45; color: #6c7e73; }
.feature-map-links { display: flex; flex-wrap: wrap; gap: 7px; }
.feature-pill {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 11px;
  border-radius: 8px; border: 1px solid #dce6df; background: #fff;
  color: #28473b; font-size: 12px; font-weight: 550; text-decoration: none;
  transition: all .14s;
}
.feature-pill:hover { border-color: #24654c; background: #24654c; color: #fff; }
.feature-pill-badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 17px;
  padding: 0 5px; border-radius: 999px; background: #d64531; color: #fff; font-size: 11px; font-weight: 700;
}
.feature-pill:hover .feature-pill-badge { background: #fff; color: #c43c27; }

.work-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.trend { display: flex; justify-content: space-around; height: 165px; align-items: end; font-size: 12px; color: #68776d; }
.trend div { text-align: center; flex: 1; }
.trend b { font-size: 12px; font-weight: 650; color: #2b4439; }
.trend i { display: block; margin: 6px auto; border-radius: 5px 5px 2px 2px; background: #7ab094; width: 44%; }
.trend div:last-child i { background: #235942; }

.queue-empty { margin: 18px 0 6px; color: #6e7f74; font-size: 13px; text-align: center; }
.queue-list { display: flex; flex-direction: column; }
.work-queue {
  padding: 10px 6px; display: flex; align-items: center; gap: 10px;
  border-top: 1px solid var(--admin-line); text-decoration: none; border-radius: 6px;
}
.work-queue:first-child { border-top: 0; }
.work-queue:hover { background: #f2f7f4; }
.queue-tag {
  flex-shrink: 0; padding: 2px 8px; border-radius: 6px;
  background: #eaf3ed; color: #215b43; font-size: 11px; font-weight: 650;
}
.work-queue strong { color: #1f352c; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.work-queue small { margin-left: auto; flex-shrink: 0; font-size: 12px; color: #7b8c82; }

.job-info { color: #69776d; font-size: 13px; padding: 0 18px 12px; margin: 0; line-height: 1.8; }

@media (max-width: 1100px) {
  .data-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .work-columns { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .workbench .admin-panel { padding: 16px 14px; }
  .map-hint { display: none; }
  .work-queue small { display: none; }
}
</style>
