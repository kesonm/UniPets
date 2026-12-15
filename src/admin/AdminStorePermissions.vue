<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { api, ApiError } from '../lib/api'
import {
  changedRules, hasChange, permissionRows, permissionsEndpoint, validPriority,
  type PermissionCell, type StorePermissions,
} from './store-permissions'

const config = shallowRef<StorePermissions>()
const rows = ref<ReturnType<typeof permissionRows>>([])
const changes = computed(() => changedRules(rows.value))
const invalid = computed(() => changes.value.some(rule => !validPriority(rule.priority)))
const loading = ref(false)
const saving = ref(false)
const conflict = ref(false)
const error = ref('')
const locked = computed(() => loading.value || saving.value || conflict.value)
let active = true

function apply(next: StorePermissions) {
  rows.value = permissionRows(next)
  config.value = next
  error.value = ''
  conflict.value = false
}

function canLeave() {
  if (saving.value) {
    ElMessage.info('正在保存，请稍后再离开')
    return false
  }
  return !changes.value.length || window.confirm('发布权限有未保存的修改，确定放弃修改吗？')
}
defineExpose({ canLeave })

async function load() {
  if (loading.value || !canLeave()) return
  loading.value = true
  error.value = ''
  try {
    apply(await api<StorePermissions>(permissionsEndpoint))
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取发布权限失败'
  } finally {
    loading.value = false
  }
}

function reset() {
  if (config.value && canLeave()) apply(config.value)
}

function toggle({ draft, original }: PermissionCell) {
  if (!draft || !original) return
  draft.enabled = !draft.enabled
  if (!draft.enabled && !validPriority(draft.priority)) draft.priority = original.priority
}

async function save() {
  if (locked.value || !config.value || !changes.value.length || invalid.value) return
  saving.value = true
  error.value = ''
  try {
    const next = await api<StorePermissions>(permissionsEndpoint, {
      method: 'PUT',
      body: { version: config.value.version, rules: changes.value },
    })
    if (!active) return
    apply(next)
    ElMessage.success('发布权限已保存')
  } catch (cause) {
    conflict.value = cause instanceof ApiError && cause.status === 409
    error.value = conflict.value
      ? '其他管理员已更新配置，本次修改未保存。请核对高亮项，重新加载后再修改。'
      : cause instanceof Error ? cause.message : '保存失败，请重试'
  } finally {
    saving.value = false
  }
}

function beforeUnload(event: BeforeUnloadEvent) {
  if (!changes.value.length) return
  event.preventDefault()
  event.returnValue = true
}
onMounted(() => {
  window.addEventListener('beforeunload', beforeUnload)
  void load()
})
onBeforeUnmount(() => {
  active = false
  window.removeEventListener('beforeunload', beforeUnload)
})
</script>

<template>
  <section class="admin-panel admin-store-panel" aria-label="发布权限配置" :aria-busy="loading || saving">
    <header class="admin-bound-stores-header">
      <div>
        <h2>发布权限配置</h2>
        <p>勾选允许发布的功能，横线表示不适用。同一功能有多项资质时，数字越小越优先（1–99，可并列）。</p>
      </div>
      <button class="admin-button admin-icon-button" type="button" title="刷新配置" aria-label="刷新配置"
        :disabled="loading || saving" @click="load"><el-icon><Refresh /></el-icon></button>
    </header>
    <div v-if="!config && loading" class="admin-empty" role="status">正在读取发布权限…</div>
    <div v-else-if="!config" class="admin-empty" role="alert">
      <p>{{ error }}</p>
      <button class="admin-button" type="button" @click="load">重试</button>
    </div>
    <template v-else>
      <div class="admin-table-scroll permission-scroll" tabindex="0" aria-label="各资质发布权限及优先级">
        <table class="permission-matrix">
          <thead>
            <tr>
              <th scope="col">发布功能</th>
              <th v-for="type in config.types" :key="type.id" scope="col">{{ type.label }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <th scope="row"><small v-if="row.section !== row.label">{{ row.section }}</small>{{ row.label }}</th>
              <td v-for="cell in row.cells" :key="cell.type" :class="{ changed: hasChange(cell) }">
                <div v-if="cell.draft" class="permission-inputs">
                  <input type="checkbox" :checked="cell.draft.enabled" :disabled="locked"
                    :aria-label="cell.label + ' · 允许发布'" @change="toggle(cell)">
                  <input v-model.number="cell.draft.priority" type="number" min="1" max="99" step="1" inputmode="numeric"
                    :disabled="locked || !cell.draft.enabled" :aria-label="cell.label + ' · 优先级'"
                    :aria-invalid="!validPriority(cell.draft.priority)">
                </div>
                <span v-else class="not-applicable" aria-label="不适用">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="permission-footer">
        <p v-if="error" class="admin-error" role="alert">{{ error }}</p>
        <p v-else-if="invalid" class="admin-error" role="alert">优先级须为 1 至 99 的整数。</p>
        <p v-else role="status">
          {{ changes.length ? changes.length + ' 项修改待保存' : rows.length + ' 项发布功能 · ' + config.types.length + ' 类资质' }}
        </p>
        <div>
          <button v-if="conflict" class="admin-button admin-primary" type="button" :disabled="loading" @click="load">重新加载</button>
          <template v-else>
            <button class="admin-button" type="button" :disabled="locked || !changes.length" @click="reset">放弃修改</button>
            <button class="admin-button admin-primary" type="button" :disabled="locked || !changes.length || invalid" @click="save">
              {{ saving ? '正在保存…' : '保存配置' }}
            </button>
          </template>
        </div>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.admin-bound-stores-header p, .permission-footer p {
  margin: 5px 0 0; color: var(--admin-muted); font-size: 13px; line-height: 1.6;
}
.permission-scroll { scroll-padding: 50px 0 0 145px; }
.permission-scroll .permission-matrix { min-width: 890px; table-layout: fixed; }
.permission-matrix :is(th,td):not(:first-child) {
  width: auto; text-align: center; padding: 8px 4px; border-left: 1px solid #edf0e9;
}
.permission-matrix th:first-child {
  position: sticky; left: 0; width: 140px; padding: 8px 14px; white-space: normal;
  box-shadow: 1px 0 var(--admin-line);
}
.permission-matrix thead th:first-child { z-index: 3; }
.permission-matrix tbody th {
  z-index: 1; background: white; color: var(--admin-ink); border: 0; border-bottom: 1px solid #edf0e9;
  font-size: 13px; line-height: 1.5;
}
.permission-matrix th small { display: block; color: var(--admin-muted); font-size: 11px; font-weight: 400; }
.permission-matrix tbody tr:is(:hover,:focus-within) > :is(th,td) { background: #f9faf6; }
.permission-matrix tbody tr td.changed { background: #fff5cf; box-shadow: inset 0 0 0 1px #edcf66; }
.permission-inputs { display: flex; align-items: center; justify-content: center; gap: 7px; }
.permission-inputs input[type=checkbox] {
  flex: none; margin: 0; width: 17px; height: 17px; accent-color: #84631c; cursor: pointer;
}
.permission-inputs input[type=number] {
  width: 48px; height: 30px; padding: 2px 3px; border: 1px solid #d0d8cc; border-radius: 6px;
  color: var(--admin-ink); background: white; text-align: center; font-size: 13px; font-variant-numeric: tabular-nums;
}
.permission-inputs input:disabled { color: #879081; background: #f5f6f3; cursor: default; }
.permission-inputs input[aria-invalid=true] { border-color: #b83126; background: #fff3f2; }
.not-applicable { color: #a8b0a4; }
.permission-footer {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
  border-top: 1px solid var(--admin-line); padding: 12px 18px;
}
.permission-footer > div { display: flex; gap: 8px; margin-left: auto; }
.permission-footer p { margin: 0; flex: 1 1 145px; }
.permission-footer .admin-error { color: #9b352b; }
@media (max-width: 510px) {
  .permission-matrix th:first-child { width: 104px; padding: 8px; }
  .permission-scroll { scroll-padding-left: 108px; }
  .permission-footer { padding: 10px 12px; }
  .permission-footer button { padding: 0 9px; }
}
</style>
