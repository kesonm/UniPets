<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ArrowLeft, ArrowRight, Refresh } from '@element-plus/icons-vue'
import { api } from '../lib/api'

interface HistoryItem {
  id: string
  storeName: string | null
  storeNumber: string | null
  operator: string | null
  action: string
  type: string
  reason: string | null
  createdAt: string
}
const pageSize = 20
const page = ref(1)
const total = ref(0)
const items = ref<HistoryItem[]>([])
const loading = ref(false)
const error = ref('')
const scroll = ref<HTMLElement>()
const timestamp = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23', timeZone: 'Asia/Shanghai',
})

async function load(target = page.value) {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const data = await api<{ items: HistoryItem[]; total: number }>(
      '/admin/qualification-history?page=' + target + '&pageSize=' + pageSize,
    )
    items.value = data.items
    total.value = data.total
    page.value = target
    if (scroll.value) scroll.value.scrollTop = 0
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取资质变更记录失败'
  } finally {
    loading.value = false
  }
}
onMounted(() => load())
</script>

<template>
  <section class="admin-panel admin-store-panel" aria-label="资质变更记录" :aria-busy="loading">
    <header class="admin-bound-stores-header">
      <h2>资质变更记录</h2>
      <button class="admin-button admin-icon-button" type="button" title="刷新记录" aria-label="刷新记录"
        :disabled="loading" @click="load()"><el-icon><Refresh /></el-icon></button>
    </header>
    <p v-if="error" class="admin-error" role="alert">{{ error }}</p>
    <div v-if="items.length" ref="scroll" class="admin-table-scroll" tabindex="0" aria-label="资质变更记录列表">
      <table>
        <thead>
          <tr>
            <th scope="col">门店 / 门店号</th>
            <th scope="col">资质类型</th>
            <th scope="col">变更操作</th>
            <th scope="col">操作人</th>
            <th scope="col">原因 / 备注</th>
            <th scope="col">变更时间</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in items" :key="item.id">
            <td><strong>{{ item.storeName || '—' }}</strong><small v-if="item.storeNumber">{{ item.storeNumber }}</small></td>
            <td>{{ item.type || '—' }}</td>
            <td><span class="admin-status admin-status-muted">{{ item.action }}</span></td>
            <td>{{ item.operator || '—' }}</td>
            <td class="history-reason">{{ item.reason || '—' }}</td>
            <td><time :datetime="item.createdAt">{{ timestamp.format(new Date(item.createdAt)) }}</time></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else-if="!error" class="admin-empty" role="status">{{ loading ? '正在读取…' : '暂无资质变更记录' }}</div>
    <footer v-if="items.length" class="admin-pagination">
      <span>共 {{ total }} 条</span>
      <div v-if="page > 1 || total > pageSize">
        <button class="admin-button admin-icon-button" type="button" aria-label="上一页" :disabled="loading || page === 1"
          @click="load(page - 1)"><el-icon><ArrowLeft /></el-icon></button>
        <span>第 {{ page }} 页</span>
        <button class="admin-button admin-icon-button" type="button" aria-label="下一页" :disabled="loading || page * pageSize >= total"
          @click="load(page + 1)"><el-icon><ArrowRight /></el-icon></button>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.admin-error { padding: 6px 18px 16px; }
.admin-table-scroll table { min-width: 840px; }
td { overflow-wrap: anywhere; }
td:nth-child(2) { min-width: 82px; }
td:nth-child(4) { min-width: 98px; }
.history-reason { width: 25%; white-space: pre-wrap; }
time { font-variant-numeric: tabular-nums; }
</style>
