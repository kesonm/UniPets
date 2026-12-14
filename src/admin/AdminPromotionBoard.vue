<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, Plus, Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, ApiError } from '../lib/api'
import { promotionLabels, type PromotionPlacement } from './admin'

type Item = {
  id: string; title: string; kind: 'product'|'service'; provider: string
  priceCents: number|null; placement: PromotionPlacement|null; visible: boolean|number
}

const base = '/admin/home-promotions'
const placement = ref<PromotionPlacement>('deal')
const picker = ref<{ replace?: Item }|null>(null)
const kind = ref<Item['kind']>('product')
const query = ref('')
const keyword = ref('')
const listPage = ref(1)
const candidatePage = ref(1)
const items = ref<Item[]>([])
const hasMore = ref(false)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const saveError = ref('')
const page = computed(() => picker.value ? candidatePage.value : listPage.value)
const path = computed(() => picker.value
  ? base+'/candidates?'+new URLSearchParams({kind:kind.value,q:keyword.value,page:String(candidatePage.value)})
  : base+'?'+new URLSearchParams({placement:placement.value,page:String(listPage.value)}))
let request = 0

async function load() {
  const current = ++request
  const url = path.value
  loading.value = true
  error.value = ''
  items.value = []
  hasMore.value = false
  try {
    const result = await api<{ items:Item[]; hasMore:boolean }>(url)
    if (current !== request || path.value !== url) return
    if (!result.items.length && page.value > 1) {
      changePage(-1)
      return
    }
    items.value = result.items
    hasMore.value = result.hasMore
  } catch (cause) {
    if (current === request) error.value = cause instanceof Error ? cause.message : '读取失败，请重试'
  } finally {
    if (current === request) loading.value = false
  }
}
watch(path,load,{immediate:true})

function showList(next: PromotionPlacement) {
  if (placement.value !== next) listPage.value = 1
  placement.value = next
  picker.value = null
  saveError.value = ''
}
function selectItem(replace?: Item) {
  kind.value = replace?.kind ?? 'product'
  query.value = ''
  keyword.value = ''
  candidatePage.value = 1
  saveError.value = ''
  picker.value = { replace }
}
function search() {
  keyword.value = query.value.trim()
  candidatePage.value = 1
}
function changePage(step: number) {
  if (picker.value) candidatePage.value += step
  else listPage.value += step
}

async function save(item: Item) {
  if (saving.value) return
  const choice = picker.value
  saving.value = true
  saveError.value = ''
  try {
    if (choice) {
      await api(base,{method:'POST',body:{placement:placement.value,itemId:item.id,replaceId:choice.replace?.id}})
      picker.value = null
      ElMessage.success(choice.replace ? '推荐已替换' : '已添加到'+promotionLabels[placement.value])
    } else {
      await ElMessageBox.confirm('将「'+item.title+'」从'+promotionLabels[placement.value]+'移除？','移除推荐',{
        confirmButtonText:'移除', cancelButtonText:'取消', type:'warning',
      })
      await api(base+'/'+item.id+'?placement='+placement.value,{method:'DELETE',body:{}})
      ElMessage.success('推荐已移除')
      await load()
    }
  } catch (cause) {
    if (cause === 'cancel' || cause === 'close') return
    saveError.value = cause instanceof Error ? cause.message : '保存失败，请重试'
    if (cause instanceof ApiError && cause.status === 409) {
      if (picker.value) picker.value = null
      else await load()
    }
  } finally { saving.value = false }
}
</script>

<template>
  <nav class="admin-section-tabs" aria-label="推荐栏目">
    <button v-for="(label, key) in promotionLabels" :key="key" class="admin-button" :class="{'admin-primary':placement===key}"
      type="button" :aria-pressed="placement===key" :disabled="saving" @click="showList(key)">{{ label }}</button>
  </nav>
  <section class="admin-panel promotion-panel" :aria-busy="loading">
    <header class="promotion-header">
      <div>
        <h2>{{ picker ? (picker.replace ? '替换推荐' : '添加商品或服务') : promotionLabels[placement] }}</h2>
        <p v-if="picker?.replace">选择下方一项，替换「{{ picker.replace.title }}」。</p>
        <p v-else-if="picker">选择后加入「{{ promotionLabels[placement] }}」。</p>
        <p v-else>推荐长期有效。下架后暂停展示，重新上架后恢复。</p>
      </div>
      <button v-if="picker" type="button" class="admin-button" :disabled="saving" @click="showList(placement)">返回清单</button>
      <button v-else type="button" class="admin-button admin-primary" :disabled="saving" @click="selectItem()">
        <el-icon><Plus /></el-icon>添加商品或服务
      </button>
    </header>
    <form v-if="picker" class="admin-toolbar" role="search" @submit.prevent="search">
      <select v-model="kind" aria-label="项目类型" :disabled="saving" @change="search">
        <option value="product">商品</option><option value="service">门店服务</option>
      </select>
      <div class="admin-search">
        <el-icon><Search /></el-icon>
        <input v-model="query" type="search" maxlength="120" aria-label="搜索名称或门店" placeholder="搜索名称或门店" :disabled="saving">
      </div>
      <button class="admin-button" type="submit" :disabled="saving">搜索</button>
    </form>
    <p v-if="saveError" class="promotion-error admin-error" role="alert">{{ saveError }}</p>
    <div v-if="items.length" class="admin-table-scroll" tabindex="0" :aria-label="picker ? '可选项目' : '已推荐项目'">
      <table>
        <thead><tr><th scope="col">商品 / 服务</th><th scope="col">门店 / 提供方</th><th scope="col">售价</th><th scope="col">状态</th><th scope="col">操作</th></tr></thead>
        <tbody><tr v-for="item in items" :key="item.id">
          <td><span class="admin-record-title">{{ item.title }}</span><small>{{ item.kind === 'product' ? '商品' : '门店服务' }}</small></td>
          <td>{{ item.provider || '平台' }}</td>
          <td>{{ item.priceCents === null ? '价格咨询' : '¥'+(item.priceCents/100).toFixed(2) }}</td>
          <td>{{ picker ? (item.placement ? '已加入'+promotionLabels[item.placement] : '可添加') : (item.visible ? '展示中' : '暂停展示') }}</td>
          <td class="admin-actions">
            <template v-if="picker">
              <button class="admin-text-button" type="button" :disabled="saving || !!item.placement" @click="save(item)">
                {{ picker.replace ? '替换为此项' : '添加' }}
              </button>
            </template>
            <template v-else>
              <button class="admin-text-button" type="button" :disabled="saving" @click="selectItem(item)">替换</button>
              <button class="admin-text-button admin-text-danger" type="button" :disabled="saving" @click="save(item)">移除</button>
            </template>
          </td>
        </tr></tbody>
      </table>
    </div>
    <p v-else-if="error" class="admin-empty admin-error" role="alert">{{ error }} <button class="admin-text-button" type="button" @click="load">重试</button></p>
    <p v-else class="admin-empty" role="status">{{ loading ? '正在加载…' : picker ? '没有符合条件的项目' : '此栏目暂无推荐' }}</p>
    <footer class="admin-pagination">
      <button class="admin-text-button" type="button" :disabled="loading || saving" @click="load"><el-icon><Refresh /></el-icon> 刷新</button>
      <div>
        <button class="admin-button" aria-label="上一页" :disabled="page===1 || loading || saving" @click="changePage(-1)"><el-icon><ArrowLeft /></el-icon></button>
        <span>第 {{ page }} 页</span>
        <button class="admin-button" aria-label="下一页" :disabled="!hasMore || loading || saving" @click="changePage(1)"><el-icon><ArrowRight /></el-icon></button>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.promotion-header { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:14px; padding:20px; }
.promotion-header h2 { margin:0; font-size:18px; }
.promotion-header p { margin:5px 0 0; color:var(--admin-muted); font-size:13px; }
.promotion-error { padding:0 20px 12px; }
.promotion-panel .admin-toolbar { padding-top:0; flex-wrap:wrap; }
.promotion-panel .admin-empty { margin:0; }
</style>
