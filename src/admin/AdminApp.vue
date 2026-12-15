<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, Document, Menu, Plus, Refresh, Search, Shop, SwitchButton } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, ApiError } from '../lib/api'
import type { User } from '../lib/types'
import AdminEditor from './AdminEditor.vue'
import AdminRecommendationLabels from './AdminRecommendationLabels.vue'
import AdminServiceCategories from './AdminServiceCategories.vue'
import AdminStoreJobs from './AdminStoreJobs.vue'
import AdminInstitutions from './AdminInstitutions.vue'
import AdminStorePermissions from './AdminStorePermissions.vue'
import AdminQualificationHistory from './AdminQualificationHistory.vue'
import AdminPartners from './AdminPartners.vue'
import AdminPromotionBoard from './AdminPromotionBoard.vue'
import AdminSupportInbox from './AdminSupportInbox.vue'
import { canReview, detailTitle, recordAction, sections, tableCells, type AdminRecord } from './admin'
import './admin.css'

const logo = import.meta.env.BASE_URL + 'assets/brand-mark.png?v=20261126'
const storeTabs = [
  {id:'stores',label:'门店列表'},
  {id:'stores/institutions',label:'资质审核'},
  {id:'stores/permissions',label:'发布权限配置'},
  {id:'stores/history',label:'资质变更记录'},
] as const
const storeTabFromHash = () => storeTabs.find(tab => location.hash === '#'+tab.id)?.id
const fromHash = () => {
  const id = storeTabFromHash() ? 'stores' : location.hash.slice(1)
  return sections.find(section => section.id === id) ?? sections[0]
}
const active = ref(fromHash())
const supportInbox = ref(location.hash === '#support')
const user = ref<User|null>(null)
const restoring = ref(true)
const sessionBusy = ref(false)
const username = ref('')
const password = ref('')
const loginError = ref('')
const navigationOpen = ref(false)
const records = ref<AdminRecord[]>([])
const loading = ref(false)
const listError = ref('')
const search = ref('')
const keyword = ref('')
const state = ref('')
const page = ref(1)
const tableScroll = ref<HTMLElement>()
const hasMore = ref(false)
const working = ref('')
const drawer = ref<{record?:AdminRecord}|null>(null)
const categoryManager = ref(false)
const isStores = computed(() => active.value.id === 'stores')
const storeTab = ref(storeTabFromHash() ?? 'stores')
const permissionEditor = ref<InstanceType<typeof AdminStorePermissions>>()
const postTab = ref<'posts'|'labels'>('posts')
const isRecommendationLabels = computed(() => active.value.id === 'posts' && postTab.value === 'labels')
const listTitle = computed(() => isStores.value ? '门店列表' : active.value.title+'列表')
const emptyText = computed(() => {
  if (keyword.value || state.value) return isStores.value ? '没有符合条件的门店列表' : '没有符合条件的记录'
  return isStores.value ? '暂无门店列表' : '暂无记录'
})
const rows = computed(() => records.value.map(record => ({record,cells:tableCells(record),action:recordAction(record)})))
const createLabel = computed(() => 'create' in active.value ? active.value.create : '')
const drawerTitle = computed(() => {
  if (!drawer.value?.record) return createLabel.value
  if ('hidden' in drawer.value.record) return active.value.id==='posts' ? '查看动态' : '查看作品'
  return '编辑'+active.value.title.slice(0,-2)
})
const errorMessage = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback
let revision = 0

async function load() {
  if (!user.value || !active.value.columns.length || supportInbox.value || (isStores.value && storeTab.value!=='stores') || isRecommendationLabels.value) return
  const current = ++revision
  loading.value = true
  listError.value = ''
  const resource = isStores.value ? 'stores/bound' : active.value.id
  const filter = new URLSearchParams({q:keyword.value,page:String(page.value)})
  if (state.value) filter.set('state',state.value)
  try {
    const result = await api<{items:AdminRecord[];hasMore:boolean}>('/admin/'+resource+'?'+filter)
    if (current !== revision) return
    if (!result.items.length && page.value > 1) {
      page.value--
      return void load()
    }
    records.value = result.items
    hasMore.value = result.hasMore
  } catch (cause) {
    if (current === revision) {
      listError.value = errorMessage(cause,'读取失败')
      records.value = []
      hasMore.value = false
    }
  } finally {
    if (current === revision) loading.value = false
  }
}

function filterRecords() {
  keyword.value = search.value.trim()
  page.value = 1
  void load()
}

function movePage(offset: number) {
  page.value += offset
  void load()
}

watch([keyword,state,page],() => {
  if (isStores.value && tableScroll.value) tableScroll.value.scrollTop = 0
})

function navigate() {
  if (permissionEditor.value && !permissionEditor.value.canLeave()) {
    history.replaceState(history.state,'','#'+storeTab.value)
    return
  }
  const wasSupport = supportInbox.value
  supportInbox.value = location.hash === '#support'
  storeTab.value = storeTabFromHash() ?? 'stores'
  active.value = fromHash()
  navigationOpen.value = false
  if (wasSupport && !supportInbox.value && active.value.id === 'users') void load()
}
watch([active,storeTab],([section],[previous]) => {
  revision++
  loading.value = false
  if (section === previous) {
    if (storeTab.value === 'stores') void load()
    return
  }
  drawer.value = null
  categoryManager.value = false
  postTab.value = 'posts'
  records.value = []
  hasMore.value = false
  search.value = ''
  state.value = ''
  filterRecords()
})
watch(active,section => { document.title = section.title+' · 拼宠宠管理后台' },{immediate:true})

async function login() {
  if (sessionBusy.value) return
  sessionBusy.value = true
  loginError.value = ''
  try {
    user.value = (await api<{user:User}>('/admin/login',{method:'POST',body:{username:username.value,password:password.value}})).user
    password.value = ''
    void load()
  } catch (cause) {
    loginError.value = errorMessage(cause,'登录失败，请重试')
  } finally {
    sessionBusy.value = false
  }
}

function clearSession() {
  revision++
  user.value = null
  records.value = []
  drawer.value = null
  categoryManager.value = false
  loading.value = false
  hasMore.value = false
  password.value = ''
}

function expired() {
  if (!user.value) return
  clearSession()
  loginError.value = '登录已过期，请重新登录'
}

async function logout() {
  if (sessionBusy.value || (permissionEditor.value && !permissionEditor.value.canLeave())) return
  sessionBusy.value = true
  try {
    await api('/auth/logout',{method:'POST',body:{}})
    clearSession()
    loginError.value = ''
  } catch (cause) {
    if (!(cause instanceof ApiError && cause.status===401)) ElMessage.error(errorMessage(cause,'退出失败'))
  } finally {
    sessionBusy.value = false
  }
}

async function applyAction(record: AdminRecord) {
  const action = recordAction(record)
  if (!action || working.value) return
  const section = active.value.id
  working.value = record.id
  try {
    if (action.notice) {
      await ElMessageBox.confirm(action.notice,action.label+'「'+detailTitle(record)+'」？',{
        confirmButtonText:'确认'+action.label,cancelButtonText:'取消',type:'warning',customClass:'admin-confirm',
      })
    }
    await api('/admin/'+section+'/'+record.id,{method:'PATCH',body:action.body})
    ElMessage.success('已'+action.label)
    if (active.value.id===section) void load()
  } catch (cause) {
    if (cause!=='cancel' && cause!=='close') ElMessage.error(errorMessage(cause,'操作失败'))
  } finally {
    working.value = ''
  }
}

function saved() {
  drawer.value = null
  void load()
  ElMessage.success('已保存')
}

onMounted(async () => {
  window.addEventListener('hashchange',navigate)
  window.addEventListener('petcloud:unauthorized',expired)
  try {
    user.value = (await api<{user:User}>('/admin/me')).user
    void load()
  } catch (cause) {
    if (!(cause instanceof ApiError && cause.status===401)) loginError.value = errorMessage(cause,'读取登录状态失败')
  } finally {
    restoring.value = false
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange',navigate)
  window.removeEventListener('petcloud:unauthorized',expired)
})
</script>

<template>
  <div v-if="restoring" class="admin-login"><p role="status">正在读取登录状态…</p></div>
  <main v-else-if="!user" class="admin-login">
    <form class="admin-login-card" @submit.prevent="login">
      <span class="admin-logo admin-login-logo"><img :src="logo" alt=""></span>
      <h1>拼宠宠管理后台</h1>
      <label for="admin-username">管理员账号</label>
      <input id="admin-username" v-model.trim="username" autocomplete="username" maxlength="32" required>
      <label for="admin-password">密码</label>
      <input id="admin-password" v-model="password" type="password" autocomplete="current-password" maxlength="128" required>
      <p v-if="loginError" class="admin-error" role="alert">{{ loginError }}</p>
      <button class="admin-button admin-primary" type="submit" :disabled="sessionBusy">{{ sessionBusy ? '正在登录…' : '登录' }}</button>
    </form>
  </main>
  <div v-else class="admin-shell">
    <aside class="admin-sidebar" :class="{'admin-nav-open':navigationOpen}">
      <div class="admin-brand">
        <span class="admin-logo"><img :src="logo" alt=""></span>
        <span><strong>拼宠宠</strong><small>管理后台</small></span>
      </div>
      <nav id="admin-navigation" aria-label="管理模块">
        <a v-for="section in sections" :key="section.id" :href="'#'+section.id"
          :aria-current="active.id===section.id ? 'page' : undefined" @click="navigationOpen=false">
          <el-icon><component :is="section.icon" /></el-icon>
          <span>{{ section.title }}</span>
          <el-icon v-if="active.id===section.id" class="admin-nav-chevron"><ArrowRight /></el-icon>
        </a>
      </nav>
    </aside>

    <div class="admin-workspace" :class="{'admin-workspace-stores':isStores}">
      <header class="admin-topbar">
        <button class="admin-button admin-nav-toggle admin-icon-button" type="button" aria-label="管理菜单"
          aria-controls="admin-navigation" :aria-expanded="navigationOpen" @click="navigationOpen=!navigationOpen"><el-icon><Menu /></el-icon></button>
        <div class="admin-session">
          <span class="admin-session-avatar" aria-hidden="true">{{ user.displayName.slice(0,1).toUpperCase() }}</span>
          <span class="admin-session-name">{{ user.displayName }}</span>
          <button class="admin-button admin-logout" type="button" :disabled="sessionBusy" @click="logout"><el-icon><SwitchButton /></el-icon>退出</button>
        </div>
      </header>

      <main class="admin-main">
        <header class="admin-page-title">
          <h1>{{ active.title }}</h1>
          <div v-if="createLabel" class="admin-title-actions">
            <button v-if="active.id==='services'" class="admin-button" type="button" @click="categoryManager=true">管理分类</button>
            <button class="admin-button admin-primary" type="button" @click="drawer={}"><el-icon><Plus /></el-icon>{{ createLabel }}</button>
          </div>
        </header>
        <nav v-if="active.id==='users'" class="admin-section-tabs" aria-label="用户管理栏目">
          <a href="#users" class="admin-button" :class="{'admin-primary':!supportInbox}" :aria-current="!supportInbox ? 'page' : undefined">用户列表</a>
          <a href="#support" class="admin-button" :class="{'admin-primary':supportInbox}" :aria-current="supportInbox ? 'page' : undefined">客服消息</a>
        </nav>
        <nav v-else-if="isStores" class="admin-section-tabs admin-store-tabs" aria-label="门店管理栏目">
          <a v-for="tab in storeTabs" :key="tab.id" :href="'#'+tab.id" class="admin-button"
            :class="{'admin-primary':storeTab===tab.id}" :aria-current="storeTab===tab.id ? 'page' : undefined">{{ tab.label }}</a>
        </nav>
        <div v-else-if="active.id==='posts'" class="admin-section-tabs" role="group" aria-label="动态管理栏目">
          <button class="admin-button" :class="{'admin-primary':postTab==='posts'}" type="button" :aria-pressed="postTab==='posts'"
            @click="postTab='posts'; load()">动态列表</button>
          <button class="admin-button" :class="{'admin-primary':isRecommendationLabels}" type="button" :aria-pressed="isRecommendationLabels"
            @click="postTab='labels'">推荐标签</button>
        </div>
        <AdminSupportInbox v-if="supportInbox" />
        <AdminPromotionBoard v-else-if="active.id==='home-promotions'" />
        <AdminStoreJobs v-else-if="active.id==='jobs'" />
        <AdminPartners v-else-if="active.id==='partners'" />
        <AdminInstitutions v-else-if="isStores && storeTab==='stores/institutions'" />
        <AdminStorePermissions v-else-if="isStores && storeTab==='stores/permissions'" ref="permissionEditor" />
        <AdminQualificationHistory v-else-if="isStores && storeTab==='stores/history'" />
        <AdminRecommendationLabels v-else-if="isRecommendationLabels" />
        <div v-else :class="{'admin-store-workspace':isStores}">
          <section class="admin-panel" :class="{'admin-bound-stores':isStores}" :aria-label="listTitle" :aria-busy="loading">
            <header v-if="isStores" class="admin-bound-stores-header">
              <h2>{{ listTitle }}</h2>
              <button class="admin-button admin-icon-button" type="button" title="刷新门店" aria-label="刷新门店" :disabled="loading"
                @click="load"><el-icon><Refresh /></el-icon></button>
            </header>
            <form class="admin-toolbar" role="search" @submit.prevent="filterRecords">
              <div class="admin-search">
                <el-icon aria-hidden="true"><Search /></el-icon>
                <input v-model="search" type="search" maxlength="120" :aria-label="active.search" :placeholder="active.search" @search="!search && keyword && filterRecords()">
              </div>
              <select v-model="state" :aria-label="isStores ? '营业状态' : active.id==='pets' ? '宠物种类' : '状态'" @change="filterRecords">
                <option value="">{{ isStores ? '全部营业状态' : active.id==='pets' ? '全部种类' : '全部状态' }}</option>
                <option v-for="choice in active.filters" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
              </select>
              <button class="admin-button admin-search-submit" type="submit">搜索</button>
              <button v-if="!isStores" class="admin-button admin-icon-button admin-reload" type="button" title="刷新" aria-label="刷新" :disabled="loading"
                @click="load"><el-icon><Refresh /></el-icon></button>
            </form>
            <div v-if="!isStores || rows.length" ref="tableScroll" class="admin-table-scroll" tabindex="0" :aria-label="listTitle">
              <table>
                <thead><tr><th v-for="column in active.columns" :key="column" scope="col">{{ column }}</th><th scope="col">操作</th></tr></thead>
                <tbody v-if="rows.length">
                  <tr v-for="{record,cells,action} in rows" :key="record.id">
                    <td v-for="(value,index) in cells" :key="index">
                      <span v-if="value.tone" :class="['admin-status','admin-status-'+value.tone]">{{ value.title }}</span>
                      <template v-else>
                        <span :class="{'admin-record-title':index===0}" :title="value.title">{{ value.title }}</span>
                        <small v-if="value.detail" :title="value.detail">{{ value.detail }}</small>
                      </template>
                    </td>
                    <td class="admin-actions">
                      <button v-if="!('bound' in record) && (!('hidden' in record) || canReview(record))" class="admin-text-button" type="button"
                        @click="drawer={record}">{{ 'hidden' in record ? '查看' : '编辑' }}</button>
                      <button v-if="action" class="admin-text-button" :class="{'admin-text-danger':action.notice}" type="button"
                        :disabled="Boolean(working) || loading" @click="applyAction(record)">{{ working===record.id ? '处理中…' : action.label }}</button>
                      <span v-if="'hidden' in record && !canReview(record)" class="admin-muted">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="loading && !rows.length" class="admin-empty" role="status">正在读取…</div>
            <div v-else-if="listError" class="admin-empty" role="alert">
              <p>{{ listError }}</p><button class="admin-button" type="button" @click="load">重试</button>
            </div>
            <div v-else-if="!rows.length" class="admin-empty">
              <span class="admin-empty-icon"><el-icon><component :is="isStores ? Shop : Document" /></el-icon></span>
              <p>{{ emptyText }}</p>
              <small v-if="isStores && !keyword && !state">宠物门店和服务机构通过审核后，门店列表会显示在这里。</small>
            </div>
            <footer v-if="!isStores || rows.length" class="admin-pagination">
              <span>本页 {{ rows.length }} {{ isStores ? '家' : '条' }}</span>
              <div v-if="!isStores || page>1 || hasMore">
                <button class="admin-button admin-icon-button" type="button" :disabled="page===1 || loading" title="上一页" aria-label="上一页" @click="movePage(-1)"><el-icon><ArrowLeft /></el-icon></button>
                <span>第 {{ page }} 页</span>
                <button class="admin-button admin-icon-button" type="button" :disabled="!hasMore || loading" title="下一页" aria-label="下一页" @click="movePage(1)"><el-icon><ArrowRight /></el-icon></button>
              </div>
            </footer>
          </section>
        </div>
      </main>
    </div>
    <el-drawer :model-value="Boolean(drawer)" :title="drawerTitle" class="admin-drawer" size="min(500px, 100%)" :close-on-click-modal="false"
      @update:model-value="(open: boolean) => { if (!open) drawer=null }">
      <AdminEditor v-if="drawer" :section="active.id" :record="drawer.record"
        @saved="saved" @close="drawer=null" @stale="load" />
    </el-drawer>
    <el-dialog v-model="categoryManager" title="服务分类" width="min(460px, 94vw)" destroy-on-close>
      <AdminServiceCategories @saved="load" />
    </el-dialog>
  </div>
</template>
