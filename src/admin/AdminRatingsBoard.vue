<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Download, Refresh, Search, Warning } from '@element-plus/icons-vue'
import { api } from '../lib/api'
import { downloadCsv } from './csv'

interface RatingSummary {
  id: string
  title: string
  subtitle: string
  reviewCount: number
  avgScore: number
  dim1: number
  dim2: number
  dim3: number
  dim4: number
  dim5: number
  lowCount: number
  latestAt: string
}

interface RecentReview {
  targetId: string
  targetTitle: string
  author: string
  publicId: string
  rating?: 'good' | 'bad'
  skuName?: string | null
  score: number
  content: string
  createdAt: string
}

interface BoardResponse {
  kind: 'stores' | 'products'
  dimensions: string[]
  items: RatingSummary[]
  recent: RecentReview[]
}

const kind = ref<'stores' | 'products'>('stores')
const q = ref('')
const alertOnly = ref(false)
const loading = ref(false)
const error = ref('')
const board = ref<BoardResponse>()

const date = (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—')

const stats = computed(() => {
  const items = board.value?.items || []
  const totalReviews = items.reduce((sum, i) => sum + Number(i.reviewCount || 0), 0)
  const alertCount = items.filter((i) => Number(i.avgScore) < 4 || Number(i.lowCount) > 0).length
  const overall = items.length ? (items.reduce((sum, i) => sum + Number(i.avgScore || 0), 0) / items.length).toFixed(2) : '—'
  return { targets: items.length, totalReviews, alertCount, overall }
})

let seq = 0
async function load() {
  const version = ++seq
  loading.value = true
  error.value = ''
  try {
    const params = new URLSearchParams({ kind: kind.value, alertOnly: alertOnly.value ? '1' : '0' })
    if (q.value.trim()) params.set('q', q.value.trim())
    const data = await api<BoardResponse>('/admin/commerce/ratings-board?' + params)
    if (version === seq) board.value = data
  } catch (e) {
    if (version === seq) error.value = e instanceof Error ? e.message : '读取评分看板失败'
  } finally {
    if (version === seq) loading.value = false
  }
}

function switchKind(next: 'stores' | 'products') {
  if (kind.value === next) return
  kind.value = next
  void load()
}

function exportBoard() {
  if (!board.value) return
  const dims = board.value.dimensions
  downloadCsv(
    (kind.value === 'stores' ? '门店5维评分看板_' : '商品5维评分看板_') + new Date().toISOString().slice(0, 10),
    [kind.value === 'stores' ? '门店名称' : '商品名称', '所属信息', '综合均分', ...dims, '评价总数', '低分/差评数', '最近评价时间'],
    board.value.items.map((r) => [
      r.title,
      r.subtitle || '',
      r.avgScore,
      r.dim1,
      r.dim2,
      r.dim3,
      r.dim4,
      r.dim5,
      r.reviewCount,
      r.lowCount,
      date(r.latestAt),
    ]),
  )
}

onMounted(load)
</script>

<template>
  <div class="ratings-board">
    <div class="board-stats">
      <div class="board-stat">
        <small>{{ kind === 'stores' ? '有评门店数' : '有评商品数' }}</small>
        <strong>{{ stats.targets }}</strong>
      </div>
      <div class="board-stat">
        <small>评价总条数</small>
        <strong>{{ stats.totalReviews }}</strong>
      </div>
      <div class="board-stat">
        <small>综合平均分</small>
        <strong class="score-good">{{ stats.overall }}</strong>
      </div>
      <div class="board-stat" :class="{ warn: stats.alertCount > 0 }">
        <small>低分/差评预警</small>
        <strong>{{ stats.alertCount }}</strong>
      </div>
    </div>

    <section class="admin-panel" :aria-busy="loading">
      <form class="admin-toolbar board-toolbar" @submit.prevent="load">
        <div class="admin-section-tabs board-switch">
          <button type="button" class="admin-button" :class="{ 'admin-primary': kind === 'stores' }" @click="switchKind('stores')">
            门店 5 维评分
          </button>
          <button type="button" class="admin-button" :class="{ 'admin-primary': kind === 'products' }" @click="switchKind('products')">
            商品 5 维评分
          </button>
        </div>

        <div class="admin-search">
          <el-icon><Search /></el-icon>
          <input v-model="q" type="search" maxlength="120" :placeholder="kind === 'stores' ? '搜索门店名称或地址' : '搜索商品名称或提供方'">
        </div>

        <button
          type="button"
          class="admin-button alert-toggle"
          :class="{ active: alertOnly }"
          @click="alertOnly = !alertOnly; load()"
        >
          <el-icon><Warning /></el-icon>仅看低分预警
        </button>

        <button class="admin-button admin-primary" type="submit" :disabled="loading">查询</button>
        <button class="admin-button" type="button" :disabled="!board?.items.length" @click="exportBoard">
          <el-icon><Download /></el-icon>导出 CSV
        </button>
        <button class="admin-button admin-icon-button admin-reload" type="button" title="刷新" :disabled="loading" @click="load">
          <el-icon><Refresh /></el-icon>
        </button>
      </form>

      <div v-if="error" class="admin-empty" role="alert">
        {{ error }} <button class="admin-button" @click="load">重试</button>
      </div>
      <div v-else-if="loading && !board" class="admin-empty">正在统计 5 维评分…</div>
      <div v-else-if="!board?.items.length" class="admin-empty">
        {{ alertOnly ? '当前暂无低于 4.0 分或含差评的预警项' : '暂无用户评价数据' }}
      </div>
      <div v-else class="admin-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ kind === 'stores' ? '门店' : '商品' }}</th>
              <th>综合均分</th>
              <th v-for="dim in board.dimensions" :key="dim">{{ dim }}</th>
              <th>评价数</th>
              <th>低分/差评</th>
              <th>最近评价</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in board.items" :key="row.id">
              <td>
                <strong class="admin-record-title">{{ row.title }}</strong>
                <small>{{ row.subtitle || '—' }}</small>
              </td>
              <td>
                <span class="score-pill" :class="Number(row.avgScore) < 3.8 ? 'low' : Number(row.avgScore) < 4.5 ? 'mid' : 'high'">
                  {{ Number(row.avgScore).toFixed(2) }}
                </span>
              </td>
              <td>{{ Number(row.dim1).toFixed(1) }}</td>
              <td>{{ Number(row.dim2).toFixed(1) }}</td>
              <td>{{ Number(row.dim3).toFixed(1) }}</td>
              <td>{{ Number(row.dim4).toFixed(1) }}</td>
              <td>{{ Number(row.dim5).toFixed(1) }}</td>
              <td>{{ row.reviewCount }}</td>
              <td>
                <span v-if="Number(row.lowCount) > 0" class="low-pill">{{ row.lowCount }} 条</span>
                <span v-else class="admin-muted">0</span>
              </td>
              <td class="time-col">{{ date(row.latestAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="board?.recent.length" class="admin-panel recent-panel">
      <header class="recent-head">
        <h2>{{ alertOnly ? '低分与差评明细' : '最新评价明细' }}</h2>
        <a href="#ratings" class="admin-text-button">前往评价审核 ›</a>
      </header>
      <div class="recent-grid">
        <article v-for="(r, idx) in board.recent" :key="idx" class="recent-card" :class="{ bad: r.rating === 'bad' || Number(r.score) < 3.5 }">
          <div class="recent-card-top">
            <strong>{{ r.targetTitle }}</strong>
            <span class="score-pill" :class="Number(r.score) < 3.5 ? 'low' : 'high'">{{ Number(r.score).toFixed(1) }} 分</span>
          </div>
          <p class="recent-content">{{ r.content || '（用户未填写文字评价）' }}</p>
          <small>{{ r.author || '用户' }} {{ r.publicId }}<template v-if="r.skuName"> · {{ r.skuName }}</template> · {{ date(r.createdAt) }}</small>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.ratings-board { display: grid; gap: 16px; }
.board-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.board-stat {
  padding: 16px 18px; border-radius: 13px; background: #ffffff; border: 1px solid #e4ece7;
  box-shadow: 0 1px 2px rgba(16, 40, 29, 0.03);
}
.board-stat small { display: block; font-size: 12px; color: #64776c; }
.board-stat strong { display: block; margin-top: 6px; font-size: 26px; font-weight: 760; color: #162820; font-variant-numeric: tabular-nums; }
.board-stat .score-good { color: #196241; }
.board-stat.warn { background: #fff9f7; border-color: #f3cdc5; }
.board-stat.warn strong { color: #c43c27; }

.board-toolbar { flex-wrap: wrap; }
.board-switch { margin-bottom: 0 !important; }
.alert-toggle.active { background: #fff1ee; border-color: #e8b4aa; color: #b83b2c; }

.score-pill {
  display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px;
  font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums;
}
.score-pill.high { background: #e6f5ed; color: #176240; }
.score-pill.mid { background: #fff3de; color: #9c5913; }
.score-pill.low { background: #fdece9; color: #b83b2c; }
.low-pill {
  display: inline-flex; padding: 2px 8px; border-radius: 999px;
  background: #fdece9; color: #b83b2c; font-size: 12px; font-weight: 650;
}
.time-col { white-space: nowrap; font-size: 12px; color: #6c7e73; }

.recent-panel { padding: 18px 20px; }
.recent-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.recent-head h2 { margin: 0; font-size: 15px; font-weight: 700; color: #162820; }
.recent-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 12px; }
.recent-card {
  display: flex; flex-direction: column; gap: 8px; padding: 14px 15px; border-radius: 11px;
  border: 1px solid #e6ede8; background: #fafcfb;
}
.recent-card.bad { background: #fff8f6; border-color: #f3ccc4; }
.recent-card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.recent-card-top strong { font-size: 13px; color: #182b22; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.recent-content { margin: 0; font-size: 13px; line-height: 1.55; color: #36493f; }
.recent-card small { color: #75877c; font-size: 12px; }

@media (max-width: 900px) { .board-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
