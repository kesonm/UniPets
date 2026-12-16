<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, Check, Document, Plus, Refresh, Search, Warning } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, apiUrl } from '../lib/api'
import { institutionTypes, type QualificationType } from '../../shared/institutions.mjs'
import { reviewChannels, type ReviewChannel } from './navigation'

const props = defineProps<{ tab: string; channel?: string }>()
const emit = defineEmits<{ reviewed: []; 'update:channel': [channel: string] }>()

const status = {
  pending: '待审核',
  approved: '已通过',
  rejected: '未通过',
  blocked: '平台下架',
  withdrawn: '已撤回',
}
type State = keyof typeof status

interface Row {
  id: number
  kind: string
  sourceId: string
  label: string
  title: string
  revision: number
  state: State
  reason: string
  note: string
  author: string
  publicId: string
  storeName: string
  storeNumber: string
  submittedAt: string
  reviewer: string
  reviewedAt: string
  reporter: string
  report: string
  reportId: number
  result: string
  reportedAt: string
  actor: string
  createdAt: string
}

interface Detail {
  body: string
  images?: string[]
  video?: string
  history: Row[]
  revision: number
  state: State
  skus?: { name: string; priceCents: number; stock: number }[]
  grant?: { type: QualificationType; status: string }
}

interface Rule {
  action: string
  label: string
  mode: 'manual' | 'screen'
}

const reports = props.tab === 'reports'
const history = props.tab === 'history'
const isQueue = !reports && !history && props.tab !== 'rules'
const activeChannel = ref(props.channel || '')
const state = ref(props.tab === 'reviews' ? 'pending' : '')
const resolved = ref(false)
const search = ref('')
const action = ref('')
const fromDate = ref('')
const toDate = ref('')
const historyState = ref('')
const error = ref('')
const reason = ref('')
const detailError = ref('')
const total = ref<Record<string, number>>({})
const types = ref<{ id: string; label: string }[]>([])

// P1-2: 批量审核 + 连续审核 + 自定义敏感词库
const checkedIds = ref<number[]>([])
const autoNext = ref(true)
const riskWords = ref<string[]>([])
const newRiskWord = ref('')
const savingWords = ref(false)
const pendingRows = computed(() => list.value.filter((r) => r.state === 'pending'))
const allPendingChecked = computed(() => pendingRows.value.length > 0 && pendingRows.value.every((r) => checkedIds.value.includes(r.id)))

const quickReasons = ['含违规或广告引流内容', '图片/信息不完整，请补充后重提', '不符合平台宠物社区发布规范']

const channelGroups = computed(() => {
  const order = ['社区', '商品服务', '业务频道']
  const groupLabels: Record<string, string> = {
    社区: '社区互动',
    商品服务: '商品与门店',
    业务频道: '业务频道',
  }
  return order.map((g) => ({
    key: g,
    label: groupLabels[g] || g,
    items: reviewChannels.filter((c) => c.id && c.group === g),
  }))
})

const activeChannelMeta = computed<ReviewChannel | undefined>(() => reviewChannels.find((c) => c.id === activeChannel.value))

const statusTabs = computed(() => [
  { id: 'pending', label: '待审核', n: Number(total.value.pending || 0), tone: 'amber' },
  { id: '', label: '全部', n: Object.values(total.value).reduce((a, b) => a + Number(b), 0), tone: 'neutral' },
  { id: 'approved', label: '已通过', n: Number(total.value.approved || 0), tone: 'emerald' },
  { id: 'rejected', label: '未通过', n: Number(total.value.rejected || 0), tone: 'rose' },
  { id: 'blocked', label: '平台下架', n: Number(total.value.blocked || 0), tone: 'rose' },
  { id: 'withdrawn', label: '已撤回', n: Number(total.value.withdrawn || 0), tone: 'slate' },
])

const page = ref(1)
const more = ref(false)
const loading = ref(false)
const busy = ref(false)
const list = ref<Row[]>([])
const rules = ref<Rule[]>([])
const selected = ref<Row>()
const detail = ref<Detail>()

const date = (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—')
const url = '/admin/reviews'
const media = (key: string) => apiUrl(url + '/' + selected.value?.id + '/media/' + key + '?v=' + selected.value?.revision)
const publisherName = (r: Row) => (history ? r.actor || '系统' : r.storeName || r.author || '平台')
const publisherInitial = (r: Row) => publisherName(r).slice(0, 1).toUpperCase()

let seq = 0
async function load(n = 1) {
  const version = ++seq
  loading.value = true
  error.value = ''
  try {
    if (props.tab === 'rules') {
      const [rulesRes, wordsRes] = await Promise.all([
        api<{ items: Rule[] }>(url + '/rules'),
        api<{ words: string[] }>(url + '/risk-words').catch(() => ({ words: [] })),
      ])
      if (version !== seq) return
      rules.value = rulesRes.items
      riskWords.value = wordsRes.words
      return
    }
    const params = new URLSearchParams({ page: String(n), q: search.value.trim(), resolved: resolved.value ? '1' : '0' })
    if (activeChannel.value) params.set('channel', activeChannel.value)
    if (action.value) params.set('action', action.value)
    if (isQueue && state.value) params.set('state', state.value)
    if (history && historyState.value) params.set('state', historyState.value)
    if (fromDate.value) params.set('from', fromDate.value)
    if (toDate.value) params.set('to', toDate.value)
    const data = await api<{
      items: Row[]
      hasMore: boolean
      totals: Record<string, number>
      types: { id: string; label: string }[]
    }>(url + (reports ? '/reports' : history ? '/history' : '') + '?' + params)
    if (version !== seq) return
    page.value = n
    list.value = data.items
    checkedIds.value = []
    more.value = data.hasMore
    total.value = data.totals || {}
    types.value = data.types || []
  } catch (e) {
    if (version === seq) {
      list.value = []
      error.value = (e as Error).message
    }
  } finally {
    if (version === seq) loading.value = false
  }
}

async function open(row: Row) {
  selected.value = row
  detail.value = undefined
  detailError.value = ''
  reason.value = ''
  try {
    const item = await api<Detail>(url + '/' + row.id)
    if (selected.value?.id !== row.id) return
    if (item.revision !== row.revision || item.state !== row.state) {
      await load(page.value)
      throw new Error('内容已更新，请关闭后重新查看')
    }
    detail.value = item
  } catch (e) {
    detailError.value = (e as Error).message
  }
}

async function save(operation: State | 'resolve' | 'rules') {
  if (busy.value) return
  const row = selected.value
  if (operation !== 'rules' && operation !== 'approved' && !reason.value.trim()) {
    return ElMessage.warning('请填写处理原因')
  }
  busy.value = true
  try {
    if (operation === 'rules') {
      await api(url + '/rules', { method: 'PUT', body: rules.value.map(({ action, mode }) => ({ action, mode })) })
    } else if (row) {
      if (operation === 'resolve') {
        await api(url + '/reports/' + row.reportId, { method: 'POST', body: { result: reason.value } })
      } else {
        await api(url + '/' + row.id, { method: 'POST', body: { state: operation, revision: row.revision, reason: reason.value } })
      }
    }
    ElMessage.success(operation === 'rules' ? '审核规则已更新' : '处理已保存')
    const wasPendingQueue = isQueue && row?.state === 'pending' && operation !== 'rules'
    const currentId = row?.id
    selected.value = undefined
    emit('reviewed')
    await load(page.value)
    if (wasPendingQueue && autoNext.value) {
      const next = list.value.find((r) => r.state === 'pending' && r.id !== currentId)
      if (next) void open(next)
    }
  } catch (e) {
    ElMessage.error((e as Error).message)
  } finally {
    busy.value = false
  }
}

function toggleCheckAll(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  checkedIds.value = checked ? pendingRows.value.map((r) => r.id) : []
}
function toggleCheck(id: number) {
  if (checkedIds.value.includes(id)) checkedIds.value = checkedIds.value.filter((i) => i !== id)
  else checkedIds.value = [...checkedIds.value, id]
}
async function batchReview(decision: 'approved' | 'rejected') {
  if (busy.value || !checkedIds.value.length) return
  const targets = pendingRows.value.filter((r) => checkedIds.value.includes(r.id)).map((r) => ({ id: r.id, revision: r.revision }))
  if (!targets.length) return
  let batchReason = ''
  try {
    if (decision === 'rejected') {
      const { value } = await ElMessageBox.prompt(`将批量驳回选中的 ${targets.length} 条待审内容，请填写统一驳回原因：`, '批量驳回', {
        inputType: 'textarea',
        inputPattern: /\S/,
        inputErrorMessage: '请填写驳回原因',
        confirmButtonText: '确认批量驳回',
        cancelButtonText: '取消',
      })
      batchReason = value.trim()
    } else {
      await ElMessageBox.confirm(`确认批量通过并发布选中的 ${targets.length} 条待审内容？`, '批量通过', {
        confirmButtonText: '确认通过',
        cancelButtonText: '取消',
      })
    }
    busy.value = true
    const res = await api<{ succeeded: number; failed: { id: number; message: string }[] }>(url + '/batch', {
      method: 'POST',
      body: { items: targets, state: decision, reason: batchReason },
    })
    ElMessage.success(res.failed.length ? `已处理 ${res.succeeded} 条，${res.failed.length} 条状态已变更跳过` : `已批量处理 ${res.succeeded} 条内容`)
    emit('reviewed')
    await load(page.value)
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') ElMessage.error(e instanceof Error ? e.message : '批量处理失败')
  } finally {
    busy.value = false
  }
}

function addRiskWord() {
  const parts = newRiskWord.value
    .split(/[,，、\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length) return
  riskWords.value = [...new Set([...parts, ...riskWords.value])].slice(0, 200)
  newRiskWord.value = ''
}
function removeRiskWord(word: string) {
  riskWords.value = riskWords.value.filter((w) => w !== word)
}
async function saveRiskWords() {
  if (savingWords.value) return
  savingWords.value = true
  try {
    const res = await api<{ words: string[] }>(url + '/risk-words', { method: 'PUT', body: { words: riskWords.value } })
    riskWords.value = res.words
    ElMessage.success(`敏感词库已保存（共 ${res.words.length} 个词）`)
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '保存敏感词库失败')
  } finally {
    savingWords.value = false
  }
}

function pickChannel(ch: string) {
  if (activeChannel.value === ch) return
  activeChannel.value = ch
  action.value = ''
  emit('update:channel', ch)
  void load(1)
}

function resetFilters() {
  const hadChannel = Boolean(activeChannel.value)
  activeChannel.value = ''
  action.value = ''
  search.value = ''
  fromDate.value = ''
  toDate.value = ''
  historyState.value = ''
  if (hadChannel) emit('update:channel', '')
  void load(1)
}

watch(
  () => props.channel,
  (next) => {
    const target = next || ''
    if (target !== activeChannel.value) {
      activeChannel.value = target
      action.value = ''
      void load(1)
    }
  },
)

onMounted(() => load())
</script>

<template>
  <!-- 审核规则页 -->
  <section v-if="tab === 'rules'" class="admin-panel rules-panel" :aria-busy="loading">
    <p v-if="error" class="admin-error">{{ error }} <button class="admin-text-button" @click="load()">重试</button></p>
    <template v-else>
      <header class="rules-header">
        <div>
          <h2>内容审核策略</h2>
          <p>仅对保存后的新提交生效。「文字筛查」使用本地风险词与链接规则，命中规则或含图片/视频时自动转人工复核。</p>
        </div>
        <button class="admin-button admin-primary" :disabled="busy || !rules.length" @click="save('rules')">
          {{ busy ? '保存中…' : '保存规则' }}
        </button>
      </header>
      <div v-if="loading && !rules.length" class="admin-empty">正在读取审核规则…</div>
      <div v-else class="rule-grid">
        <div v-for="r in rules" :key="r.action" class="rule-card">
          <div class="rule-card-title">
            <strong>{{ r.label }}</strong>
            <small>{{ r.mode === 'manual' ? '提交后均由人工审核放行' : '纯文字先筛查，含图/视频或风险词转人工' }}</small>
          </div>
          <div class="rule-toggle" role="radiogroup" :aria-label="r.label">
            <button type="button" :class="{ active: r.mode === 'manual' }" @click="r.mode = 'manual'">人工审核</button>
            <button type="button" :class="{ active: r.mode === 'screen' }" @click="r.mode = 'screen'">文字筛查</button>
          </div>
        </div>
      </div>

      <!-- 自定义敏感词库 -->
      <div class="risk-words-section">
        <div class="risk-words-head">
          <div>
            <h3>自定义敏感词库（{{ riskWords.length }}/200）</h3>
            <p>命中自定义敏感词的内容将自动转入人工审核队列，并在审核信息中标明命中的关键词（支持空格或逗号一次添加多个）。</p>
          </div>
          <button class="admin-button admin-primary" type="button" :disabled="savingWords" @click="saveRiskWords">
            {{ savingWords ? '保存中…' : '保存词库' }}
          </button>
        </div>
        <form class="risk-word-form" @submit.prevent="addRiskWord">
          <input v-model="newRiskWord" maxlength="120" placeholder="输入敏感词（如：私下转账 微信二维码），按回车添加">
          <button class="admin-button" type="submit"><el-icon><Plus /></el-icon>添加</button>
        </form>
        <div v-if="riskWords.length" class="risk-word-tags">
          <span v-for="w in riskWords" :key="w" class="risk-tag">
            {{ w }}
            <button type="button" aria-label="移除敏感词" @click="removeRiskWord(w)">×</button>
          </span>
        </div>
        <p v-else class="risk-empty">暂未添加自定义敏感词（系统已内置基础赌博、外链、引流等默认风险词规则）。</p>
      </div>
    </template>
  </section>

  <!-- 内容审核双栏工作台 / 举报与历史视图 -->
  <div v-else class="review-layout" :class="{ 'review-layout-split': isQueue }">
    <!-- 左侧分组频道栏（仅内容审核视图显示） -->
    <aside v-if="isQueue" class="admin-panel channel-rail" aria-label="按业务频道筛选">
      <div class="channel-rail-head">
        <span>业务频道</span>
        <button v-if="activeChannel" type="button" class="rail-clear" @click="pickChannel('')">全部</button>
      </div>
      <div class="channel-rail-body">
        <button
          type="button"
          class="rail-item rail-all"
          :class="{ active: activeChannel === '' }"
          @click="pickChannel('')"
        >
          <span>全部频道</span>
          <i v-if="activeChannel === ''" class="rail-dot" />
        </button>

        <div v-for="grp in channelGroups" :key="grp.key" class="rail-group">
          <div class="rail-group-title">{{ grp.label }}</div>
          <button
            v-for="ch in grp.items"
            :key="ch.id"
            type="button"
            class="rail-item"
            :class="{ active: activeChannel === ch.id }"
            @click="pickChannel(ch.id)"
          >
            <span>{{ ch.label }}</span>
            <i v-if="activeChannel === ch.id" class="rail-dot" />
          </button>
        </div>
      </div>
    </aside>

    <!-- 右侧主审核队列卡片 -->
    <section class="admin-panel review-main" :aria-busy="loading">
      <p v-if="error" class="admin-error">{{ error }} <button class="admin-text-button" @click="load()">重试</button></p>
      <template v-else>
        <!-- 举报处理切换栏 + 筛选 -->
        <template v-if="reports">
          <div class="queue-header">
            <div class="segmented-bar">
              <button
                v-for="(label, i) in ['待处理举报', '已处理举报']"
                :key="label"
                type="button"
                :class="{ active: resolved === !!i }"
                @click="resolved = !!i; load(1)"
              >{{ label }}</button>
            </div>
            <button type="button" class="admin-button admin-icon-button" title="刷新" aria-label="刷新" :disabled="loading" @click="load(page)">
              <el-icon><Refresh /></el-icon>
            </button>
          </div>
          <form class="review-toolbar" @submit.prevent="load(1)">
            <div class="admin-search review-search">
              <el-icon aria-hidden="true"><Search /></el-icon>
              <input v-model="search" type="search" maxlength="120" placeholder="搜索被举报标题、举报人或原因…" @search="!search && load(1)">
            </div>
            <div class="date-pair">
              <input v-model="fromDate" type="date" aria-label="开始日期">
              <span>至</span>
              <input v-model="toDate" type="date" aria-label="结束日期">
            </div>
            <button class="admin-button admin-primary" type="submit" :disabled="loading">查询</button>
            <button v-if="search || fromDate || toDate" type="button" class="admin-button" @click="resetFilters">重置</button>
          </form>
        </template>

        <!-- 内容审核：状态胶囊 + 单行筛选工具栏 -->
        <template v-else-if="isQueue">
          <div class="queue-header">
            <div class="status-pills" role="tablist" aria-label="审核状态">
              <button
                v-for="t in statusTabs"
                :key="t.id || 'all'"
                type="button"
                role="tab"
                class="status-pill"
                :class="['tone-' + t.tone, { active: t.id === state }]"
                :aria-selected="t.id === state"
                @click="state = t.id; load(1)"
              >
                <span class="pill-label">{{ t.label }}</span>
                <span class="pill-count">{{ t.n }}</span>
              </button>
            </div>
            <div class="queue-meta">
              <span v-if="activeChannelMeta && activeChannel" class="active-channel-tag">
                {{ activeChannelMeta.label }}
                <button type="button" aria-label="清除频道筛选" @click="pickChannel('')">×</button>
              </span>
              <button type="button" class="admin-button admin-icon-button" title="刷新列表" aria-label="刷新列表" :disabled="loading" @click="load(page)">
                <el-icon><Refresh /></el-icon>
              </button>
            </div>
          </div>

          <form class="review-toolbar" @submit.prevent="load(1)">
            <!-- 窄屏频道下拉兜底 -->
            <select
              class="mobile-channel-select"
              :value="activeChannel"
              aria-label="选择业务频道"
              @change="pickChannel(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="ch in reviewChannels" :key="ch.id || 'all'" :value="ch.id">{{ ch.label }}</option>
            </select>

            <div class="admin-search review-search">
              <el-icon aria-hidden="true"><Search /></el-icon>
              <input
                v-model="search"
                type="search"
                maxlength="120"
                placeholder="搜索标题、发布人、门店或编号…"
                aria-label="搜索内容"
                @search="!search && load(1)"
              >
            </div>

            <select v-model="action" class="type-select" aria-label="内容类型" @change="load(1)">
              <option value="">全部内容类型</option>
              <option v-for="t in types" :key="t.id" :value="t.id">{{ t.label }}</option>
            </select>

            <button class="admin-button admin-primary" type="submit" :disabled="loading">查询</button>
            <button v-if="search || action || activeChannel" type="button" class="admin-button" @click="resetFilters">重置</button>
          </form>
        </template>

        <!-- 审核记录顶部筛选条 -->
        <template v-else>
          <form class="review-toolbar" @submit.prevent="load(1)">
            <div class="admin-search review-search">
              <el-icon aria-hidden="true"><Search /></el-icon>
              <input v-model="search" type="search" maxlength="120" placeholder="搜索内容标题、经办人或审核说明…" @search="!search && load(1)">
            </div>
            <select v-model="historyState" class="type-select" aria-label="审核结果" @change="load(1)">
              <option value="">全部结果</option>
              <option v-for="(label, key) in status" :key="key" :value="key">{{ label }}</option>
            </select>
            <div class="date-pair">
              <input v-model="fromDate" type="date" aria-label="开始日期">
              <span>至</span>
              <input v-model="toDate" type="date" aria-label="结束日期">
            </div>
            <button class="admin-button admin-primary" type="submit" :disabled="loading">查询</button>
            <button v-if="search || historyState || fromDate || toDate" type="button" class="admin-button" @click="resetFilters">重置</button>
            <button type="button" class="admin-button admin-icon-button admin-reload" title="刷新" aria-label="刷新" :disabled="loading" @click="load(page)">
              <el-icon><Refresh /></el-icon>
            </button>
          </form>
        </template>

        <!-- 批量审核操作条 -->
        <div v-if="isQueue && checkedIds.length" class="batch-bar">
          <span>已勾选 <strong>{{ checkedIds.length }}</strong> 条待审内容</span>
          <div class="batch-actions">
            <button type="button" class="admin-button" @click="checkedIds = []">取消选择</button>
            <button type="button" class="admin-button danger-outline" :disabled="busy" @click="batchReview('rejected')">批量驳回</button>
            <button type="button" class="admin-button admin-primary" :disabled="busy" @click="batchReview('approved')">批量通过</button>
          </div>
        </div>

        <!-- 数据表格 -->
        <div v-if="list.length" class="admin-table-scroll">
          <table class="review-table">
            <thead>
              <tr>
                <th v-if="isQueue && pendingRows.length" class="check-col">
                  <input type="checkbox" :checked="allPendingChecked" aria-label="全选本页待审" @change="toggleCheckAll">
                </th>
                <th>内容与类型</th>
                <th>{{ history ? '经办人' : '发布主体' }}</th>
                <th>状态</th>
                <th>{{ reports ? '举报原因' : history ? '操作说明' : '审核信息' }}</th>
                <th>时间</th>
                <th v-if="!history">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in list" :key="r.reportId || r.id" @dblclick="!history && open(r)">
                <td v-if="isQueue && pendingRows.length" class="check-col">
                  <input
                    v-if="r.state === 'pending'"
                    type="checkbox"
                    :checked="checkedIds.includes(r.id)"
                    :aria-label="'勾选 ' + r.title"
                    @change="toggleCheck(r.id)"
                  >
                </td>
                <td>
                  <div class="title-cell">
                    <strong class="admin-record-title">{{ r.title || '无标题内容' }}</strong>
                    <span class="type-badge">{{ r.label }}</span>
                  </div>
                </td>
                <td>
                  <div class="publisher-cell">
                    <span class="publisher-avatar" aria-hidden="true">{{ publisherInitial(r) }}</span>
                    <div>
                      <span class="publisher-name">{{ publisherName(r) }}</span>
                      <small v-if="!history && (r.storeNumber || r.publicId)">{{ r.storeNumber || r.publicId }}</small>
                    </div>
                  </div>
                </td>
                <td>
                  <span :class="['review-state', r.state]">
                    <i class="state-dot" />
                    {{ status[r.state] }}
                  </span>
                </td>
                <td class="review-reason">{{ reports ? r.report : r.reason || r.note || '—' }}</td>
                <td class="time-cell">{{ date(r.reportedAt || r.createdAt || r.submittedAt) }}</td>
                <td v-if="!history">
                  <button
                    type="button"
                    :class="r.state === 'pending' || reports ? 'action-pill-primary' : 'admin-text-button'"
                    @click="open(r)"
                  >
                    {{ reports ? '处理举报' : r.state === 'pending' ? '去审核' : '查看详情' }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 空态 -->
        <div v-else class="review-empty">
          <span class="review-empty-icon">
            <el-icon><component :is="state === 'pending' && !loading ? Check : Document" /></el-icon>
          </span>
          <strong>{{ loading ? '正在读取内容…' : state === 'pending' ? '暂无待审核内容' : '暂无符合条件的记录' }}</strong>
          <p v-if="!loading">
            {{
              state === 'pending'
                ? '当前筛选条件下所有待审内容均已处理完毕，可切换左侧频道或上方状态查看历史记录。'
                : '试试清空关键词或切换其他频道与审核状态。'
            }}
          </p>
        </div>

        <!-- 分页 -->
        <footer class="admin-pagination">
          <span>本页 {{ list.length }} 条</span>
          <div>
            <button class="admin-button admin-icon-button" type="button" title="上一页" aria-label="上一页" :disabled="loading || page <= 1" @click="load(page - 1)">
              <el-icon><ArrowLeft /></el-icon>
            </button>
            <span>第 {{ page }} 页</span>
            <button class="admin-button admin-icon-button" type="button" title="下一页" aria-label="下一页" :disabled="loading || !more" @click="load(page + 1)">
              <el-icon><ArrowRight /></el-icon>
            </button>
          </div>
        </footer>
      </template>
    </section>
  </div>

  <!-- 审核详情抽屉 -->
  <el-drawer
    :model-value="!!selected"
    size="min(620px, 100%)"
    class="admin-drawer"
    title="内容审核详情"
    :close-on-click-modal="false"
    destroy-on-close
    @close="selected = undefined"
  >
    <div v-if="selected" class="review-detail">
      <div class="detail-head-card">
        <div class="detail-badges">
          <span class="review-state" :class="selected.state"><i class="state-dot" />{{ status[selected.state] }}</span>
          <span class="type-badge">{{ selected.label }}</span>
        </div>
        <h2>{{ selected.title || '无标题内容' }}</h2>
        <div class="detail-meta">
          <span>主体：{{ selected.storeName || selected.author || '平台' }} {{ selected.storeNumber || selected.publicId }}</span>
          <span>提交时间：{{ date(selected.submittedAt) }}</span>
        </div>
      </div>

      <div v-if="reports" class="report-callout">
        <el-icon><Warning /></el-icon>
        <div>
          <strong>{{ selected.reporter }} 提交举报</strong>
          <p>{{ selected.report }}</p>
          <p v-if="selected.result" class="report-result">处理结果：{{ selected.result }}</p>
        </div>
      </div>

      <p v-if="detailError" class="admin-error" role="alert">{{ detailError }}</p>
      <template v-else-if="detail">
        <div v-if="detail.grant" class="grant-strip">
          <span>关联机构资质：<strong>{{ institutionTypes[detail.grant.type] }}</strong></span>
          <span :class="['grant-badge', detail.grant.status === 'approved' ? 'ok' : 'warn']">
            {{ detail.grant.status === 'approved' ? '已认证' : '请核验' }}
          </span>
        </div>

        <div v-if="detail.body" class="detail-section">
          <h3>正文内容</h3>
          <p class="review-body">{{ detail.body }}</p>
        </div>

        <div v-if="detail.skus?.length" class="detail-section">
          <h3>商品规格</h3>
          <div class="sku-list">
            <div v-for="sku in detail.skus" :key="sku.name" class="sku-row">
              <strong>{{ sku.name }}</strong>
              <span>¥{{ (sku.priceCents / 100).toFixed(2) }}</span>
              <small>库存 {{ sku.stock }}</small>
            </div>
          </div>
        </div>

        <div v-if="detail.video || detail.images?.length" class="detail-section">
          <h3>多媒体附件</h3>
          <video v-if="detail.video" controls :src="media(detail.video)" preload="metadata" />
          <div v-if="detail.images?.length" class="media-grid">
            <a v-for="key in detail.images" :key="key" :href="media(key)" target="_blank" rel="noopener">
              <img :src="media(key)" loading="lazy" alt="查看原图">
            </a>
          </div>
        </div>

        <section v-if="detail.history.length" class="review-history">
          <h3>审核记录</h3>
          <div class="timeline">
            <div v-for="e in detail.history" :key="e.revision" class="timeline-item">
              <span class="timeline-dot" />
              <div>
                <div class="timeline-head">
                  <strong>{{ status[e.state] }}</strong>
                  <span>{{ e.actor || '系统' }}</span>
                  <small>{{ date(e.createdAt) }}</small>
                </div>
                <p v-if="e.reason">{{ e.reason }}</p>
              </div>
            </div>
          </div>
        </section>
      </template>
      <p v-else class="detail-loading">正在读取详情…</p>
    </div>

    <template #footer>
      <div v-if="selected && (detail || reports) && (selected.state !== 'withdrawn' || reports)" class="review-controls">
        <div class="quick-reason-bar">
          <button v-for="preset in quickReasons" :key="preset" type="button" class="reason-chip" @click="reason = preset">
            {{ preset }}
          </button>
        </div>
        <textarea
          v-model="reason"
          maxlength="500"
          placeholder="填写审核/处理说明（驳回、下架或复核时必填，发布者可见）"
        />
        <div class="review-control-actions">
          <label v-if="isQueue && selected.state === 'pending'" class="auto-next-check">
            <input v-model="autoNext" type="checkbox"> 审批后自动打开下一条待审
          </label>
          <button v-if="reports && !selected.result" class="admin-button" :disabled="busy" @click="save('resolve')">记录处理结果</button>
          <template v-if="detail">
            <template v-if="selected.state === 'pending'">
              <button class="admin-button danger-outline" :disabled="busy" @click="save('rejected')">驳回</button>
              <button class="admin-button admin-primary" :disabled="busy" @click="save('approved')">通过并发布</button>
            </template>
            <button v-else-if="selected.state === 'approved'" class="admin-button danger-outline" :disabled="busy" @click="save('blocked')">
              平台下架
            </button>
            <button v-else-if="['blocked', 'rejected'].includes(selected.state)" class="admin-button admin-primary" :disabled="busy" @click="save('pending')">
              发起复核
            </button>
          </template>
        </div>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
/* 双栏审核工作台 */
.review-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.review-layout-split {
  grid-template-columns: 204px minmax(0, 1fr);
}

/* 左侧分组频道栏 */
.channel-rail {
  position: sticky;
  top: 76px;
  overflow: hidden;
  max-height: calc(100dvh - 104px);
  display: flex;
  flex-direction: column;
}
.channel-rail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 15px 11px;
  border-bottom: 1px solid #edf2ef;
  font-size: 13px;
  font-weight: 680;
  color: #192d24;
  background: #fafcfb;
}
.rail-clear {
  border: 0;
  background: none;
  color: #1d6449;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
}
.rail-clear:hover {
  background: #eaf4ee;
}
.channel-rail-body {
  padding: 8px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.rail-group {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rail-group-title {
  padding: 4px 10px 3px;
  font-size: 11px;
  font-weight: 650;
  color: #84968b;
  letter-spacing: 0.03em;
}
.rail-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #465a4f;
  font: inherit;
  font-size: 13px;
  font-weight: 520;
  text-align: left;
  cursor: pointer;
  transition: background 0.14s, color 0.14s;
}
.rail-item:hover {
  background: #f2f7f4;
  color: #154c37;
}
.rail-item.active {
  background: #e7f4ec;
  color: #124d36;
  font-weight: 660;
}
.rail-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #1d6449;
  flex: none;
}

/* 右侧队列顶部状态栏 */
.review-main {
  min-width: 0;
  overflow: hidden;
}
.queue-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 13px 18px;
  border-bottom: 1px solid #eef2ef;
  background: #fafcfb;
}
.status-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid #e1e9e4;
  background: #ffffff;
  color: #4c6055;
  font: inherit;
  font-size: 13px;
  font-weight: 550;
  cursor: pointer;
  transition: all 0.14s ease;
}
.status-pill:hover {
  border-color: #c2d6ca;
  color: #174c37;
}
.pill-count {
  padding: 1px 6px;
  border-radius: 999px;
  background: #f0f4f1;
  color: #63756a;
  font-size: 11px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.status-pill.active {
  border-color: #1d6449;
  background: #1d6449;
  color: #ffffff;
  font-weight: 640;
  box-shadow: 0 2px 6px rgba(24, 84, 60, 0.18);
}
.status-pill.active .pill-count {
  background: rgba(255, 255, 255, 0.22);
  color: #ffffff;
}
.status-pill.tone-amber.active {
  border-color: #c67217;
  background: #c67217;
  box-shadow: 0 2px 6px rgba(198, 114, 23, 0.22);
}

.queue-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.active-channel-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #e8f4ec;
  color: #16543c;
  font-size: 12px;
  font-weight: 620;
}
.active-channel-tag button {
  border: 0;
  background: none;
  color: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
}
.history-caption {
  font-size: 13px;
  color: #687a6f;
}

.segmented-bar {
  display: inline-flex;
  padding: 3px;
  border-radius: 10px;
  background: #e9f0ec;
  gap: 3px;
}
.segmented-bar button {
  border: 0;
  padding: 6px 14px;
  border-radius: 7px;
  background: transparent;
  color: #53665b;
  font: inherit;
  font-size: 13px;
  font-weight: 560;
  cursor: pointer;
}
.segmented-bar button.active {
  background: #ffffff;
  color: #154e38;
  font-weight: 680;
  box-shadow: 0 1px 3px rgba(18, 52, 37, 0.09);
}

/* 搜索筛选栏 */
.review-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid #eef2ef;
}
.review-search {
  width: min(320px, 100%);
  flex: 1 1 220px;
  max-width: 360px;
}
.type-select,
.mobile-channel-select {
  min-height: 36px;
  padding: 0 28px 0 11px;
  border-radius: 9px;
  border: 1px solid #dae3dd;
  background: #ffffff;
  color: var(--admin-ink);
  font: inherit;
  font-size: 13px;
}
.mobile-channel-select {
  display: none;
}

/* 表格增强 */
.title-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}
.type-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 6px;
  background: #eef4f0;
  color: #395948;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.publisher-cell {
  display: flex;
  align-items: center;
  gap: 9px;
}
.publisher-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #eaf3ed;
  color: #1f5e45;
  font-size: 12px;
  font-weight: 700;
}
.publisher-name {
  display: block;
  font-weight: 560;
  color: #1f332a;
}
.time-cell {
  white-space: nowrap;
  color: #6a7c71;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.review-reason {
  overflow-wrap: anywhere;
  max-width: 210px;
  color: #55675c;
}

.review-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #eef1f3;
  color: #5a6672;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.state-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.review-state.approved {
  background: #e7f6ed;
  color: #186241;
}
.review-state.pending {
  background: #fff3dd;
  color: #9e5a12;
}
.review-state.blocked,
.review-state.rejected {
  background: #fdeeea;
  color: #b53a2b;
}

.action-pill-primary {
  padding: 5px 12px;
  border: 1px solid #c9e1d2;
  border-radius: 8px;
  background: #eef7f1;
  color: #15563d;
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  transition: all 0.14s;
}
.action-pill-primary:hover {
  border-color: #1d6449;
  background: #1d6449;
  color: #ffffff;
}

/* 空态 */
.review-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 290px;
  padding: 32px 20px;
  text-align: center;
}
.review-empty-icon {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: #ebf5ee;
  color: #1d6449;
  font-size: 24px;
  margin-bottom: 4px;
}
.review-empty strong {
  font-size: 15px;
  font-weight: 660;
  color: #1b3027;
}
.review-empty p {
  margin: 0;
  max-width: 360px;
  font-size: 13px;
  line-height: 1.55;
  color: #6e8176;
}

/* 审核规则卡片 */
.rules-panel {
  overflow: hidden;
}
.rules-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 22px;
  border-bottom: 1px solid #ebf0ec;
  background: #fafcfb;
}
.rules-header h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: #162a21;
}
.rules-header p {
  margin: 4px 0 0;
  font-size: 13px;
  color: #67796e;
}
.rule-grid {
  padding: 18px 22px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
  gap: 12px;
}
.rule-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid #e6ede8;
  background: #fcfdfc;
}
.rule-card-title {
  min-width: 0;
}
.rule-card-title strong {
  display: block;
  font-size: 14px;
  font-weight: 640;
  color: #182b22;
}
.rule-card-title small {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  color: #74877c;
  line-height: 1.4;
}
.rule-toggle {
  display: inline-flex;
  flex: none;
  padding: 3px;
  border-radius: 9px;
  background: #ebf1ed;
  gap: 2px;
}
.rule-toggle button {
  border: 0;
  padding: 6px 10px;
  border-radius: 7px;
  background: transparent;
  color: #54685d;
  font: inherit;
  font-size: 12px;
  font-weight: 560;
  cursor: pointer;
  white-space: nowrap;
}
.rule-toggle button.active {
  background: #ffffff;
  color: #145038;
  font-weight: 680;
  box-shadow: 0 1px 3px rgba(18, 52, 37, 0.1);
}

/* 抽屉详情美化 */
.review-detail {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 24px;
  font-size: 14px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.detail-head-card {
  padding: 16px 18px;
  border-radius: 12px;
  background: #f7faf8;
  border: 1px solid #e6ede8;
}
.detail-badges {
  display: flex;
  align-items: center;
  gap: 8px;
}
.detail-head-card h2 {
  margin: 10px 0 8px;
  font-size: 19px;
  font-weight: 700;
  color: #14281f;
  line-height: 1.35;
}
.detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 12px;
  color: #66796e;
}
.report-callout {
  display: flex;
  gap: 10px;
  padding: 13px 15px;
  border-radius: 11px;
  background: #fff3f0;
  border: 1px solid #f4cbc2;
  color: #9f3326;
}
.report-callout .el-icon {
  font-size: 18px;
  margin-top: 2px;
  flex: none;
}
.report-callout p {
  margin: 4px 0 0;
  font-size: 13px;
}
.report-result {
  font-weight: 600;
}
.grant-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 14px;
  border-radius: 10px;
  background: #f4f8f5;
  border: 1px solid #e2ebe5;
  font-size: 13px;
}
.grant-badge {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 620;
}
.grant-badge.ok {
  background: #e4f4eb;
  color: #196241;
}
.grant-badge.warn {
  background: #fff2dc;
  color: #9e5a12;
}
.detail-section h3,
.review-history h3 {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 680;
  color: #5b6e63;
}
.review-body {
  margin: 0;
  padding: 14px 16px;
  border-radius: 11px;
  border: 1px solid #ebf0ec;
  background: #ffffff;
  color: #21342b;
  white-space: pre-wrap;
}
.sku-list {
  display: grid;
  gap: 8px;
}
.sku-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 9px;
  background: #f8fbf9;
  border: 1px solid #e8efea;
  font-size: 13px;
}
.sku-row strong {
  margin-right: auto;
}
.sku-row span {
  font-weight: 680;
  color: #16543c;
}
.sku-row small {
  color: #6d7f74;
}
.review-detail video {
  width: 100%;
  max-height: 340px;
  background: #121815;
  border-radius: 12px;
}
.media-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.media-grid a {
  display: block;
  overflow: hidden;
  border-radius: 10px;
  border: 1px solid #e6ede8;
}
.media-grid img {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  transition: transform 0.2s;
}
.media-grid a:hover img {
  transform: scale(1.04);
}
.review-history {
  padding: 15px 16px;
  border-radius: 12px;
  background: #f7faf8;
  border: 1px solid #e8efea;
}
.timeline {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.timeline-item {
  display: flex;
  gap: 10px;
}
.timeline-dot {
  width: 8px;
  height: 8px;
  margin-top: 7px;
  border-radius: 50%;
  background: #1d6449;
  flex: none;
}
.timeline-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.timeline-head small {
  color: #77897e;
  font-size: 12px;
}
.timeline-item p {
  margin: 4px 0 0;
  font-size: 13px;
  color: #4f6257;
}
.detail-loading {
  text-align: center;
  color: #6e8176;
  padding: 24px 0;
}

/* 抽屉底部审核操作区 */
.review-controls {
  display: flex;
  flex-direction: column;
  gap: 10px;
  text-align: left;
}
.quick-reason-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.reason-chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid #dde6e0;
  background: #f6faf7;
  color: #485d51;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.14s;
}
.reason-chip:hover {
  border-color: #1d6449;
  background: #e9f5ee;
  color: #144f38;
}
.review-controls textarea {
  width: 100%;
  min-height: 68px;
  padding: 10px 12px;
  border: 1px solid #d9e3dd;
  border-radius: 10px;
  resize: vertical;
  font: inherit;
  font-size: 13px;
}
.review-controls textarea:focus {
  border-color: #1d6449;
  box-shadow: 0 0 0 3px rgba(29, 100, 73, 0.11);
  outline: none;
}
.review-control-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.auto-next-check {
  margin-right: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #54685d;
  cursor: pointer;
}
.batch-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 18px;
  background: #edf6f0;
  border-bottom: 1px solid #d2e6d9;
  font-size: 13px;
  color: #164f39;
}
.batch-actions {
  display: flex;
  gap: 8px;
}
.check-col {
  width: 38px !important;
  padding-right: 4px !important;
}
.date-pair {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #6b7d72;
}
.date-pair input {
  min-height: 36px;
  padding: 0 8px;
  border: 1px solid #dae3dd;
  border-radius: 9px;
  background: #fff;
  font: inherit;
  font-size: 12px;
}
.risk-words-section {
  padding: 18px 22px 22px;
  border-top: 1px solid #ebf0ec;
  background: #fafcfb;
}
.risk-words-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 12px;
}
.risk-words-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: #162a21;
}
.risk-words-head p {
  margin: 4px 0 0;
  font-size: 13px;
  color: #67796e;
}
.risk-word-form {
  display: flex;
  gap: 8px;
  max-width: 520px;
  margin-bottom: 12px;
}
.risk-word-form input {
  flex: 1;
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid #dae3dd;
  border-radius: 9px;
  background: #fff;
  font: inherit;
  font-size: 13px;
}
.risk-word-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.risk-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  background: #ffffff;
  border: 1px solid #dce6e0;
  color: #213a2f;
  font-size: 12px;
  font-weight: 560;
}
.risk-tag button {
  border: 0;
  background: none;
  color: #82948a;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
}
.risk-tag button:hover {
  color: #b83b2c;
}
.risk-empty {
  margin: 4px 0 0;
  font-size: 12px;
  color: #77897e;
}
.danger-outline {
  color: #b83b2c !important;
  border-color: #ebc4be !important;
  background: #fff8f7 !important;
}
.danger-outline:hover:not(:disabled) {
  background: #fdece9 !important;
  border-color: #d98c82 !important;
}

@media (max-width: 1080px) {
  .review-layout-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .channel-rail {
    display: none;
  }
  .mobile-channel-select {
    display: inline-block;
  }
}
</style>
