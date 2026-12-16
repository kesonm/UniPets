<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, Document, Lock, Menu, Plus, Refresh, Search, Shop, SwitchButton } from '@element-plus/icons-vue'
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
import {
  allowedModules,
  channelName,
  resolveRoute,
  reviewChannels,
  roleNames,
  searchEntries,
  type NavModule,
  type Role,
  type SearchEntry,
} from './navigation'
import AdminMembers from './AdminMembers.vue'
import AdminRatingsBoard from './AdminRatingsBoard.vue'
import AdminReviews from './AdminReviews.vue'
import AdminCommerce from './AdminCommerce.vue'
import AdminSystem from './AdminSystem.vue'
import AdminHomeSettings from './AdminHomeSettings.vue'
import './admin.css'
import './console.css'

const logo = import.meta.env.BASE_URL + 'assets/brand-mark.png?v=20261126'
const role = ref<Role>('admin')
const menus = computed(() => allowedModules(role.value))
const initialRoute = resolveRoute(role.value, location.hash.slice(1))
const current = ref(initialRoute.link)
const reviewChannel = ref(initialRoute.reviewChannel)

const currentModule = computed(() => menus.value.find((m) => m.links.some((l) => l.id === current.value.id)))
const active = computed(() => sections.find((s) => s.id === current.value.id) ?? sections[0])
const showSubbar = computed(() => (currentModule.value && currentModule.value.links.length > 1) || Boolean(createLabel.value))

const member = ref<{ kind: 'users' | 'stores' | 'pets'; id: string }>()
function inspect(id: string) {
  const kind = active.value.id
  if (kind === 'users' || kind === 'stores' || kind === 'pets') member.value = { id, kind }
}

const user = ref<User | null>(null)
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
const drawer = ref<{ record?: AdminRecord } | null>(null)
const isStores = computed(() => current.value.id === 'stores')
const homeEditor = ref<InstanceType<typeof AdminHomeSettings>>()
const permissionEditor = ref<InstanceType<typeof AdminStorePermissions>>()

// Live pending counts for sidebar & tab badges (sourced from /admin/dashboard)
const badgeCounts = ref<Record<string, number>>({})
let lastBadgeFetch = 0
async function refreshBadges(force = false) {
  if (!user.value) return
  const now = Date.now()
  if (!force && now - lastBadgeFetch < 25000) return
  lastBadgeFetch = now
  try {
    const data = await api<{ summary: Record<string, number> }>('/admin/dashboard')
    if (data?.summary) badgeCounts.value = data.summary
  } catch {
    // Badge refresh is best-effort and must not block navigation
  }
}
function linkBadge(badgeKey?: string): number {
  if (!badgeKey) return 0
  if (badgeKey === 'refundAlerts') {
    return Number(badgeCounts.value.refundReviews || 0) + Number(badgeCounts.value.refundExceptions || 0)
  }
  return Number(badgeCounts.value[badgeKey] || 0)
}

// 修改当前登录管理员密码
const pwdDialog = ref(false)
const pwdForm = ref({ currentPassword: '', newPassword: '', confirmPassword: '' })
const pwdBusy = ref(false)
function openPwdDialog() {
  pwdForm.value = { currentPassword: '', newPassword: '', confirmPassword: '' }
  pwdDialog.value = true
}
async function submitChangePassword() {
  if (pwdBusy.value) return
  if (pwdForm.value.newPassword.length < 8) return ElMessage.warning('新密码至少需要 8 位')
  if (pwdForm.value.newPassword !== pwdForm.value.confirmPassword) return ElMessage.warning('两次输入的新密码不一致')
  pwdBusy.value = true
  try {
    await api('/admin/me/password', {
      method: 'POST',
      body: { currentPassword: pwdForm.value.currentPassword, newPassword: pwdForm.value.newPassword },
    })
    pwdDialog.value = false
    ElMessage.success('密码已修改，其他设备会话已自动失效')
  } catch (e) {
    ElMessage.error(errorMessage(e, '修改密码失败'))
  } finally {
    pwdBusy.value = false
  }
}
function moduleBadge(mod: NavModule): number {
  return mod.links.reduce((sum, link) => sum + linkBadge(link.badgeKey), 0)
}
function formatBadge(n: number): string {
  return n > 99 ? '99+' : String(n)
}
function moduleHref(mod: NavModule): string {
  if (currentModule.value?.id === mod.id) return '#' + current.value.id
  return '#' + mod.links[0].id
}

// Global Quick Search (⌘K / Ctrl+K)
const quickQuery = ref('')
const quickOpen = ref(false)
const quickIndex = ref(0)
const quickInput = ref<HTMLInputElement>()
const quickContainer = ref<HTMLElement>()
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
const quickResults = computed(() => searchEntries(role.value, quickQuery.value))

watch(quickResults, () => {
  quickIndex.value = 0
})

function openQuickSearch() {
  quickOpen.value = true
  quickIndex.value = 0
}
function closeQuickSearch() {
  quickOpen.value = false
}
function jumpToEntry(entry: SearchEntry) {
  closeQuickSearch()
  quickQuery.value = ''
  quickInput.value?.blur()
  const targetHash = '#' + entry.hash
  if (location.hash === targetHash) {
    navigate()
  } else {
    location.hash = targetHash
  }
}
function onQuickKeydown(e: KeyboardEvent) {
  const list = quickResults.value
  if (e.key === 'Escape') {
    closeQuickSearch()
    quickInput.value?.blur()
    return
  }
  if (!quickOpen.value) openQuickSearch()
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (list.length) quickIndex.value = (quickIndex.value + 1) % list.length
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (list.length) quickIndex.value = (quickIndex.value - 1 + list.length) % list.length
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const chosen = list[quickIndex.value] ?? list[0]
    if (chosen) jumpToEntry(chosen)
  }
}
function onGlobalKeydown(e: KeyboardEvent) {
  if (!user.value) return
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    quickInput.value?.focus()
    openQuickSearch()
  }
}
function onDocumentPointerDown(e: PointerEvent) {
  if (!quickOpen.value) return
  if (quickContainer.value && !quickContainer.value.contains(e.target as Node)) {
    closeQuickSearch()
  }
}

const listTitle = computed(() => (isStores.value ? '门店列表' : active.value.title + '列表'))
const emptyText = computed(() => {
  if (keyword.value || state.value) return isStores.value ? '没有符合条件的门店列表' : '没有符合条件的记录'
  return isStores.value ? '暂无门店列表' : '暂无记录'
})
const rows = computed(() => records.value.map((record) => ({ record, cells: tableCells(record), action: recordAction(record) })))
const createLabel = computed(() => (current.value.id === active.value.id && 'create' in active.value ? active.value.create : ''))
const drawerTitle = computed(() => {
  if (!drawer.value?.record) return createLabel.value
  if ('hidden' in drawer.value.record) return active.value.id === 'posts' ? '查看动态' : '查看作品'
  return '编辑' + active.value.title.slice(0, -2)
})
const errorMessage = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback)
let revision = 0

async function load() {
  if (!user.value || active.value.id !== current.value.id || !active.value.columns.length) return
  const version = ++revision
  loading.value = true
  listError.value = ''
  const resource = isStores.value ? 'stores/bound' : active.value.id
  const filter = new URLSearchParams({ q: keyword.value, page: String(page.value) })
  if (state.value) filter.set('state', state.value)
  try {
    const result = await api<{ items: AdminRecord[]; hasMore: boolean }>('/admin/' + resource + '?' + filter)
    if (version !== revision) return
    if (!result.items.length && page.value > 1) {
      page.value--
      return void load()
    }
    records.value = result.items
    hasMore.value = result.hasMore
  } catch (cause) {
    if (version === revision) {
      listError.value = errorMessage(cause, '读取失败')
      records.value = []
      hasMore.value = false
    }
  } finally {
    if (version === revision) loading.value = false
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

watch([keyword, state, page], () => {
  if (isStores.value && tableScroll.value) tableScroll.value.scrollTop = 0
})

function syncRouteFromHash() {
  const resolved = resolveRoute(role.value, location.hash.slice(1))
  current.value = resolved.link
  reviewChannel.value = resolved.reviewChannel
}

function navigate() {
  if (permissionEditor.value?.canLeave() === false || homeEditor.value?.canLeave() === false) {
    history.replaceState(history.state, '', '#' + current.value.id)
    return
  }
  syncRouteFromHash()
  navigationOpen.value = false
  void refreshBadges(false)
}

function onReviewChannelChange(ch: string) {
  reviewChannel.value = ch
  const found = reviewChannels.find((c) => c.id === ch)
  const targetHash = '#' + (found ? found.hashId : 'reviews')
  if (location.hash !== targetHash) {
    history.replaceState(history.state, '', targetHash)
  }
}

watch(
  current,
  (link) => {
    document.title = link.title + ' · 拼宠宠管理后台'
    revision++
    member.value = undefined
    drawer.value = null
    loading.value = false
    hasMore.value = false
    records.value = []
    search.value = keyword.value = state.value = listError.value = ''
    page.value = 1
    void load()
  },
  { flush: 'sync' },
)

async function session() {
  const data = await api<{ user: User; role: Role }>('/admin/me')
  role.value = data.role
  syncRouteFromHash()
  document.title = current.value.title + ' · 拼宠宠管理后台'
  user.value = data.user
  void load()
  void refreshBadges(true)
}

async function login() {
  if (sessionBusy.value) return
  sessionBusy.value = true
  loginError.value = ''
  try {
    await api('/admin/login', { method: 'POST', body: { username: username.value, password: password.value } })
    password.value = ''
    await session()
  } catch (cause) {
    loginError.value = errorMessage(cause, '登录失败，请重试')
  } finally {
    sessionBusy.value = false
  }
}

function clearSession() {
  revision++
  user.value = null
  member.value = undefined
  records.value = []
  drawer.value = null
  badgeCounts.value = {}
  lastBadgeFetch = 0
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
  if (sessionBusy.value || permissionEditor.value?.canLeave() === false || homeEditor.value?.canLeave() === false) return
  sessionBusy.value = true
  try {
    await api('/auth/logout', { method: 'POST', body: {} })
    clearSession()
    loginError.value = ''
  } catch (cause) {
    if (!(cause instanceof ApiError && cause.status === 401)) ElMessage.error(errorMessage(cause, '退出失败'))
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
    let reason: string | undefined
    if ('storeId' in record && record.storeId) {
      const input = await ElMessageBox.prompt(
        record.published ? '请填写平台下架原因' : '将商品或服务送回复核，审核通过后才会公开',
        '处理内容',
        { inputPattern: /\S/, inputErrorMessage: '请填写原因' },
      )
      reason = input.value
    } else if (action.notice) {
      await ElMessageBox.confirm(action.notice, action.label + '「' + detailTitle(record) + '」？', {
        confirmButtonText: '确认' + action.label,
        cancelButtonText: '取消',
        type: 'warning',
        customClass: 'admin-confirm',
      })
    }
    await api('/admin/' + section + '/' + record.id, { method: 'PATCH', body: { ...action.body, reason } })
    ElMessage.success(reason && action.label === '上架' ? '已提交复核' : '已' + action.label)
    if (active.value.id === section) void load()
  } catch (cause) {
    if (cause !== 'cancel' && cause !== 'close') ElMessage.error(errorMessage(cause, '操作失败'))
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
  window.addEventListener('hashchange', navigate)
  window.addEventListener('petcloud:unauthorized', expired)
  window.addEventListener('keydown', onGlobalKeydown)
  document.addEventListener('pointerdown', onDocumentPointerDown)
  try {
    await session()
  } catch (cause) {
    if (!(cause instanceof ApiError && cause.status === 401)) loginError.value = errorMessage(cause, '读取登录状态失败')
  } finally {
    restoring.value = false
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', navigate)
  window.removeEventListener('petcloud:unauthorized', expired)
  window.removeEventListener('keydown', onGlobalKeydown)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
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
    <aside class="admin-sidebar" :class="{ 'admin-nav-open': navigationOpen }">
      <div class="admin-brand">
        <span class="admin-logo"><img :src="logo" alt=""></span>
        <span><strong>拼宠宠</strong><small>运营管理后台</small></span>
      </div>
      <nav id="admin-navigation" aria-label="管理模块">
        <a
          v-for="mod in menus"
          :key="mod.id"
          class="flat-nav-item"
          :href="moduleHref(mod)"
          :aria-current="currentModule?.id === mod.id ? 'page' : undefined"
          @click="navigationOpen = false"
        >
          <el-icon><component :is="mod.icon" /></el-icon>
          <span class="flat-nav-label">{{ mod.title }}</span>
          <span v-if="moduleBadge(mod) > 0" class="nav-badge" :title="'待处理 ' + moduleBadge(mod) + ' 项'">
            {{ formatBadge(moduleBadge(mod)) }}
          </span>
        </a>
      </nav>
      <div class="sidebar-foot">
        <small>当前岗位：{{ roleNames[role] }}</small>
        <small>按 {{ isMac ? '⌘K' : 'Ctrl+K' }} 快速搜功能</small>
      </div>
    </aside>

    <div class="admin-workspace" :class="{ 'admin-workspace-stores': isStores }">
      <header class="admin-topbar">
        <button
          class="admin-button admin-nav-toggle admin-icon-button"
          type="button"
          aria-label="管理菜单"
          aria-controls="admin-navigation"
          :aria-expanded="navigationOpen"
          @click="navigationOpen = !navigationOpen"
        >
          <el-icon><Menu /></el-icon>
        </button>

        <div class="admin-crumb">
          <span>{{ currentModule?.title || '运营中心' }}</span>
          <template v-if="currentModule && currentModule.links.length > 1">
            <i>/</i>
            <strong>{{ current.title }}</strong>
          </template>
        </div>

        <div ref="quickContainer" class="quick-search" :class="{ open: quickOpen }">
          <el-icon class="quick-search-icon" aria-hidden="true"><Search /></el-icon>
          <input
            ref="quickInput"
            v-model="quickQuery"
            type="search"
            maxlength="60"
            placeholder="快速查找功能，如：特惠、退款、领养、托运…"
            aria-label="全局功能搜索"
            @focus="openQuickSearch"
            @keydown="onQuickKeydown"
          >
          <kbd class="quick-kbd">{{ isMac ? '⌘K' : 'Ctrl K' }}</kbd>

          <div v-if="quickOpen" class="quick-search-menu" role="listbox" aria-label="功能搜索结果">
            <div v-if="!quickResults.length" class="quick-search-empty">未找到匹配的功能入口，试试换个关键词</div>
            <button
              v-for="(entry, idx) in quickResults"
              :key="entry.key"
              type="button"
              role="option"
              class="quick-search-item"
              :class="{ active: idx === quickIndex }"
              :aria-selected="idx === quickIndex"
              @mouseenter="quickIndex = idx"
              @mousedown.prevent="jumpToEntry(entry)"
            >
              <div class="quick-search-item-main">
                <strong>{{ entry.title }}</strong>
                <span class="quick-search-module">{{ entry.moduleTitle }}</span>
                <span v-if="linkBadge(entry.badgeKey) > 0" class="nav-badge nav-badge-inline">
                  {{ formatBadge(linkBadge(entry.badgeKey)) }}
                </span>
              </div>
              <small>{{ entry.description }}</small>
            </button>
          </div>
        </div>

        <div class="admin-session">
          <small class="admin-role-pill">{{ roleNames[role] }}</small>
          <span class="admin-session-avatar" aria-hidden="true">{{ user.displayName.slice(0, 1).toUpperCase() }}</span>
          <span class="admin-session-name">{{ user.displayName }}</span>
          <button class="admin-button admin-logout" type="button" title="修改密码" @click="openPwdDialog">
            <el-icon><Lock /></el-icon>改密
          </button>
          <button class="admin-button admin-logout" type="button" :disabled="sessionBusy" @click="logout">
            <el-icon><SwitchButton /></el-icon>退出
          </button>
        </div>
      </header>

      <main class="admin-main">
        <div v-if="showSubbar" class="admin-subbar">
          <nav v-if="currentModule && currentModule.links.length > 1" class="admin-module-tabs" aria-label="子功能切换">
            <a
              v-for="tabLink in currentModule.links"
              :key="tabLink.id"
              :href="'#' + tabLink.id"
              class="admin-module-tab"
              :class="{ active: current.id === tabLink.id }"
              :aria-current="current.id === tabLink.id ? 'page' : undefined"
            >
              <span>{{ tabLink.title }}</span>
              <span v-if="linkBadge(tabLink.badgeKey) > 0" class="tab-badge">
                {{ formatBadge(linkBadge(tabLink.badgeKey)) }}
              </span>
            </a>
          </nav>
          <div v-if="createLabel" class="admin-title-actions">
            <button class="admin-button admin-primary" type="button" @click="drawer = {}">
              <el-icon><Plus /></el-icon>{{ createLabel }}
            </button>
          </div>
        </div>

        <AdminSystem
          v-if="current.screen === 'system'"
          :key="current.id"
          :tab="current.id"
          :role="role"
          @summary-loaded="(s) => (badgeCounts = s)"
        />
        <AdminReviews
          v-else-if="current.screen === 'review'"
          :key="current.id"
          :tab="current.id"
          :channel="reviewChannel"
          @reviewed="refreshBadges(true)"
          @update:channel="onReviewChannelChange"
        />
        <AdminCommerce v-else-if="current.screen === 'commerce'" :key="current.id" :tab="channelName(current.id)" />
        <AdminPartners v-else-if="current.screen === 'partner'" :key="current.id" :tab="current.id" />
        <AdminHomeSettings v-else-if="current.screen === 'home'" ref="homeEditor" />
        <AdminSupportInbox v-else-if="current.id === 'support'" />
        <AdminPromotionBoard v-else-if="current.id === 'home-promotions'" />
        <AdminStoreJobs v-else-if="current.id === 'jobs'" />
        <AdminInstitutions v-else-if="current.id === 'stores/institutions'" />
        <AdminStorePermissions v-else-if="current.id === 'stores/permissions'" ref="permissionEditor" />
        <AdminQualificationHistory v-else-if="current.id === 'stores/history'" />
        <AdminRecommendationLabels v-else-if="current.id === 'labels'" />
        <AdminRatingsBoard v-else-if="current.id === 'ratings-board'" />
        <section v-else-if="current.id === 'service-categories'" class="admin-panel admin-category-panel">
          <AdminServiceCategories @saved="ElMessage.success('服务分类已更新')" />
        </section>
        <div v-else :class="{ 'admin-store-workspace': isStores }">
          <section class="admin-panel" :class="{ 'admin-bound-stores': isStores }" :aria-label="listTitle" :aria-busy="loading">
            <header v-if="isStores" class="admin-bound-stores-header">
              <h2>{{ listTitle }}</h2>
              <button
                class="admin-button admin-icon-button"
                type="button"
                title="刷新门店"
                aria-label="刷新门店"
                :disabled="loading"
                @click="load"
              >
                <el-icon><Refresh /></el-icon>
              </button>
            </header>
            <form class="admin-toolbar" role="search" @submit.prevent="filterRecords">
              <div class="admin-search">
                <el-icon aria-hidden="true"><Search /></el-icon>
                <input
                  v-model="search"
                  type="search"
                  maxlength="120"
                  :aria-label="active.search"
                  :placeholder="active.search"
                  @search="!search && keyword && filterRecords()"
                >
              </div>
              <select
                v-model="state"
                :aria-label="isStores ? '营业状态' : active.id === 'pets' ? '宠物种类' : '状态'"
                @change="filterRecords"
              >
                <option value="">{{ isStores ? '全部营业状态' : active.id === 'pets' ? '全部种类' : '全部状态' }}</option>
                <option v-for="choice in active.filters" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
              </select>
              <button class="admin-button admin-search-submit" type="submit">搜索</button>
              <button
                v-if="!isStores"
                class="admin-button admin-icon-button admin-reload"
                type="button"
                title="刷新"
                aria-label="刷新"
                :disabled="loading"
                @click="load"
              >
                <el-icon><Refresh /></el-icon>
              </button>
            </form>
            <div v-if="!isStores || rows.length" ref="tableScroll" class="admin-table-scroll" tabindex="0" :aria-label="listTitle">
              <table>
                <thead>
                  <tr>
                    <th v-for="column in active.columns" :key="column" scope="col">{{ column }}</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody v-if="rows.length">
                  <tr v-for="{ record, cells, action } in rows" :key="record.id">
                    <td v-for="(value, index) in cells" :key="index">
                      <span v-if="value.tone" :class="['admin-status', 'admin-status-' + value.tone]">{{ value.title }}</span>
                      <template v-else>
                        <span :class="{ 'admin-record-title': index === 0 }" :title="value.title">{{ value.title }}</span>
                        <small v-if="value.detail" :title="value.detail">{{ value.detail }}</small>
                      </template>
                    </td>
                    <td class="admin-actions">
                      <button v-if="['users', 'stores', 'pets'].includes(current.id)" class="admin-text-button" @click="inspect(record.id)">
                        详情
                      </button>
                      <button
                        v-if="!('bound' in record) && (!('hidden' in record) || canReview(record))"
                        class="admin-text-button"
                        type="button"
                        @click="drawer = { record }"
                      >
                        {{ 'hidden' in record ? '查看' : '编辑' }}
                      </button>
                      <button
                        v-if="action"
                        class="admin-text-button"
                        :class="{ 'admin-text-danger': action.notice }"
                        type="button"
                        :disabled="Boolean(working) || loading"
                        @click="applyAction(record)"
                      >
                        {{ working === record.id ? '处理中…' : 'storeId' in record && record.storeId && !record.published ? '提交复核' : action.label }}
                      </button>
                      <span v-if="'hidden' in record && !canReview(record)" class="admin-muted">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="loading && !rows.length" class="admin-empty" role="status">正在读取…</div>
            <div v-else-if="listError" class="admin-empty" role="alert">
              <p>{{ listError }}</p>
              <button class="admin-button" type="button" @click="load">重试</button>
            </div>
            <div v-else-if="!rows.length" class="admin-empty">
              <span class="admin-empty-icon"><el-icon><component :is="isStores ? Shop : Document" /></el-icon></span>
              <p>{{ emptyText }}</p>
              <small v-if="isStores && !keyword && !state">用户登记门店后会在这里显示。</small>
            </div>
            <footer v-if="!isStores || rows.length" class="admin-pagination">
              <span>本页 {{ rows.length }} {{ isStores ? '家' : '条' }}</span>
              <div v-if="!isStores || page > 1 || hasMore">
                <button
                  class="admin-button admin-icon-button"
                  type="button"
                  :disabled="page === 1 || loading"
                  title="上一页"
                  aria-label="上一页"
                  @click="movePage(-1)"
                >
                  <el-icon><ArrowLeft /></el-icon>
                </button>
                <span>第 {{ page }} 页</span>
                <button
                  class="admin-button admin-icon-button"
                  type="button"
                  :disabled="!hasMore || loading"
                  title="下一页"
                  aria-label="下一页"
                  @click="movePage(1)"
                >
                  <el-icon><ArrowRight /></el-icon>
                </button>
              </div>
            </footer>
          </section>
        </div>
      </main>
    </div>

    <AdminMembers v-if="member" v-bind="member" @close="member = undefined" />
    <el-drawer
      :model-value="Boolean(drawer)"
      :title="drawerTitle"
      class="admin-drawer"
      size="min(500px, 100%)"
      :close-on-click-modal="false"
      @update:model-value="(open: boolean) => { if (!open) drawer = null }"
    >
      <AdminEditor v-if="drawer" :section="active.id" :record="drawer.record" @saved="saved" @close="drawer = null" @stale="load" />
    </el-drawer>
    <el-dialog v-model="pwdDialog" title="修改管理员密码" width="min(420px, 94vw)" destroy-on-close>
      <form class="admin-editor" @submit.prevent="submitChangePassword">
        <label>当前密码<input v-model="pwdForm.currentPassword" type="password" autocomplete="current-password" required></label>
        <label>新密码（至少 8 位）<input v-model="pwdForm.newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
        <label>确认新密码<input v-model="pwdForm.confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
          <button class="admin-button" type="button" :disabled="pwdBusy" @click="pwdDialog = false">取消</button>
          <button class="admin-button admin-primary" type="submit" :disabled="pwdBusy">{{ pwdBusy ? '提交中…' : '确认修改' }}</button>
        </div>
      </form>
    </el-dialog>
  </div>
</template>
