<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowLeft, ArrowRight } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import {
  institutionTypes,
  qualificationIds,
  qualifications,
  type QualificationType,
  applicationStatuses,
  type InstitutionApplication,
  type ApplicationStatus,
} from '../../shared/institutions.mjs'
import { api, apiUrl } from '../lib/api'
import { enabledLabels, permissionsEndpoint, type StorePermissions } from './store-permissions'

type ReviewItem = InstitutionApplication & {
  applicant: string; applicantPublicId: string; storePublicId: string
  currentAddress: string | null; expiresAt: string | null
}
const endpoint = '/admin/stores/institutions'
const beijingDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Shanghai',
})
const expiryDay = ref('')
const expiryInput = ref<HTMLInputElement>()
function expiryLabel(item: ReviewItem) {
  return item.expiresAt ? beijingDate.format(new Date(item.expiresAt)) + ' 到期' : '长期有效'
}
const status = ref<ApplicationStatus | ''>('pending'),
  page = ref(1),
  more = ref(false)
const typeFilter = ref<QualificationType | ''>('')
const permissionSummary = ref('')
const scroll = ref<HTMLElement>()
const items = ref<ReviewItem[]>([]),
  selected = ref<ReviewItem>(),
  reason = ref('')
const loading = ref(false),
  working = ref(false),
  error = ref(''),
  reviewError = ref('')
let permissionRequest = 0,
  revision = 0,
  active = true
async function load() {
  const request = ++revision
  loading.value = true
  error.value = ''
  try {
    const result = await api<{ items: ReviewItem[]; hasMore: boolean }>(
      endpoint +
        '?page=' +
        page.value +
        (status.value ? '&status=' + status.value : '') +
        (typeFilter.value ? '&type=' + typeFilter.value : '')
    )
    if (request !== revision) return
    if (page.value > 1 && !result.items.length) {
      page.value--
      await load()
      return
    }
    items.value = result.items
    more.value = result.hasMore
    if (scroll.value) scroll.value.scrollTop = 0
  } catch (cause) {
    if (request === revision) {
      items.value = []
      more.value = false
      error.value = cause instanceof Error ? cause.message : '读取申请失败'
    }
  } finally {
    if (request === revision) loading.value = false
  }
}
function goToPage(number: number) {
  page.value = number
  return load()
}
async function open(item: ReviewItem) {
  const current = ++permissionRequest
  selected.value = item
  expiryDay.value = ''
  reason.value = ''
  reviewError.value = ''
  permissionSummary.value = '正在读取…'
  try {
    const config = await api<StorePermissions>(permissionsEndpoint)
    if (current === permissionRequest) permissionSummary.value = enabledLabels(config, item.type).join('、') || '暂无发布权限'
  } catch {
    if (current === permissionRequest) permissionSummary.value = '读取失败，请重新打开详情或查看发布权限配置'
  }
}
async function review(decision: 'approved' | 'rejected' | 'revoked') {
  const item = selected.value
  if (!item || working.value) return
  if (decision !== 'approved' && !reason.value.trim()) {
    reviewError.value = '请填写原因，申请人可以查看'
    return
  }
  let expiresAt: string | null = null
  if (decision === 'approved') {
    if (expiryInput.value && !expiryInput.value.reportValidity()) return
    if (expiryDay.value) {
      const end = Date.parse(expiryDay.value + 'T23:59:59+08:00')
      if (!Number.isFinite(end) || end <= Date.now()) {
        reviewError.value = '请选择尚未过期的有效期'
        return
      }
      expiresAt = new Date(end).toISOString()
    }
  }
  working.value = true
  reviewError.value = ''
  try {
    await api(endpoint + '/' + item.id, {
      method: 'PATCH',
      body: { status: decision, reason: reason.value.trim(), expiresAt: decision === 'approved' ? expiresAt : undefined },
    })
    if (!active) return
    selected.value = undefined
    ElMessage.success(applicationStatuses[decision])
    await load()
  } catch (cause) {
    if (active) {
      reviewError.value = cause instanceof Error ? cause.message : '审核失败'
      await load()
    }
  } finally {
    working.value = false
  }
}
onMounted(load)
onBeforeUnmount(() => {
  active = false
  revision++
})
</script>
<template>
  <section class="admin-panel admin-store-panel" aria-label="门店资质审核" :aria-busy="loading">
    <div class="admin-toolbar">
      <h2>门店资质审核</h2>
      <select v-model="typeFilter" aria-label="资质类型" @change="goToPage(1)">
        <option value="">全部资质</option>
        <option v-for="q in qualificationIds" :key="q" :value="q">{{ qualifications[q].label }}</option>
      </select>
      <select v-model="status" aria-label="申请状态" @change="goToPage(1)">
        <option value="">全部状态</option>
        <option v-for="(label, id) in applicationStatuses" :key="id" :value="id">{{ label }}</option>
      </select>
      <button class="admin-button" :disabled="loading" @click="load">刷新</button>
    </div>
    <p v-if="error" class="admin-error" role="alert">{{ error }}</p>
    <div v-else ref="scroll" class="admin-table-scroll" tabindex="0" aria-label="资质申请列表">
      <table class="admin-table">
        <thead>
          <tr>
            <th>门店 / 证照主体</th>
            <th>申请账号</th>
            <th>申报类型</th>
            <th>经营地点</th>
            <th>申请时间</th>
            <th>状态 / 有效期</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in items" :key="item.id">
            <td><strong>{{ item.storeName }}</strong><small class="applicant-id">{{ item.storePublicId }} · {{ item.name }}</small></td>
            <td><strong>{{ item.applicant }}</strong><small class="applicant-id">ID {{ item.applicantPublicId }}</small></td>
            <td>{{ institutionTypes[item.type] }}</td>
            <td>{{ item.siteAddress || item.storeName || '未填写' }}</td>
            <td>
              {{
                new Date(item.submittedAt).toLocaleString('zh-CN', {
                  timeZone: 'Asia/Shanghai',
                  hour12: false,
                })
              }}
            </td>
            <td>
              {{ applicationStatuses[item.status] }}
              <small v-if="item.status === 'approved'" class="expiry-label">{{ expiryLabel(item) }}</small>
            </td>
            <td>
              <button class="admin-text-button" @click="open(item)">
                {{ item.status === 'pending' ? '查看并审核' : '查看详情' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="!items.length" class="admin-empty">
        {{ loading ? '正在加载…' : '暂无符合条件的入驻申请' }}
      </div>
    </div>
    <footer v-if="items.length" class="admin-pagination">
      <span>本页 {{ items.length }} 条</span>
      <div v-if="page > 1 || more">
        <button class="admin-button admin-icon-button" type="button" aria-label="上一页" :disabled="loading || page === 1"
          @click="goToPage(page - 1)"><el-icon><ArrowLeft /></el-icon></button>
        <span>第 {{ page }} 页</span>
        <button class="admin-button admin-icon-button" type="button" aria-label="下一页" :disabled="loading || !more"
          @click="goToPage(page + 1)"><el-icon><ArrowRight /></el-icon></button>
      </div>
    </footer>
    <el-dialog
      :model-value="!!selected"
      title="入驻资料"
      width="min(620px,94vw)"
      :close-on-click-modal="!working"
      :close-on-press-escape="!working"
      :show-close="!working"
      @update:model-value="!$event && !working && (selected = undefined)"
    >
      <template v-if="selected">
        <h3>{{ selected.name }}</h3>
        <dl class="review-fields">
          <dt>所属门店</dt><dd>{{ selected.storeName }} · {{ selected.storePublicId }}</dd>
          <dt>申请账号</dt>
          <dd>{{ selected.applicant }} <span class="applicant-id">ID {{ selected.applicantPublicId }}</span></dd>
          <dt>门店 / 证照主体名称</dt>
          <dd>{{ selected.name }}</dd>
          <dt>申请资质</dt>
          <dd>{{ institutionTypes[selected.type] }} · {{ applicationStatuses[selected.status] }}</dd>
          <template v-if="selected.status === 'approved'">
            <dt>资质有效期</dt>
            <dd>{{ expiryLabel(selected) }}</dd>
          </template>
          <dt>申报地址</dt>
          <dd>{{ selected.siteAddress || '未填写' }}</dd>
          <template v-if="selected.subjectName !== selected.name">
            <dt>主页名称</dt><dd>{{ selected.subjectName }}</dd>
          </template>
          <template v-if="selected.currentAddress && selected.currentAddress !== selected.siteAddress">
            <dt>主页地址</dt><dd>{{ selected.currentAddress }}</dd>
          </template>
          <dt>对外联系电话</dt>
          <dd>{{ selected.phone }}</dd>
          <dt>证照编号</dt>
          <dd>{{ selected.reference || '未填' }}</dd>
          <dt>申请说明</dt>
          <dd>{{ selected.notes || '未填' }}</dd>
          <dt>审核后可发布</dt>
          <dd>{{ permissionSummary }}</dd>
          <template v-if="selected.reason">
            <dt>审核意见</dt>
            <dd>{{ selected.reason }}</dd>
          </template>
        </dl>
        <div class="review-proofs">
          <a
            v-for="n in Number(selected.proofCount)"
            :key="n"
            :href="apiUrl(endpoint + '/' + selected.id + '/proofs/' + n)"
            target="_blank"
            rel="noopener"
          >
            <img :src="apiUrl(endpoint + '/' + selected.id + '/proofs/' + n)" :alt="'查看证明材料 ' + n" />
          </a>
        </div>
        <p v-if="!selected.available" class="admin-error">该地点已停用或地址已变更，请重新核对。</p>
        <div v-if="selected.status === 'pending'" class="review-expiry">
          <label for="institution-expiry">有效期至（选填）</label>
          <input id="institution-expiry" ref="expiryInput" v-model="expiryDay" type="date" :disabled="working"
            :min="beijingDate.format(new Date())" max="9999-12-31" aria-describedby="expiry-note">
          <small id="expiry-note">留空表示长期有效。指定日期后，资质于当天北京时间 23:59:59 到期。</small>
        </div>
        <template
          v-if="
            selected.status === 'pending' ||
            selected.status === 'approved'
          "
        >
          <label for="institution-review-note">审核意见（驳回或撤销时必填）</label>
          <el-input id="institution-review-note" v-model="reason" type="textarea" maxlength="400" :rows="3" />
        </template>
        <p v-if="reviewError" role="alert" class="admin-error">{{ reviewError }}</p>
      </template>
      <template #footer>
        <button class="admin-button" :disabled="working" @click="selected = undefined">关闭</button>
        <template v-if="selected?.status === 'pending'">
          <button class="admin-button" :disabled="working" @click="review('rejected')">驳回申请</button>
          <button
            class="admin-button admin-primary"
            :disabled="working || !selected.available"
            @click="review('approved')"
          >
            审核通过
          </button>
        </template>
        <button
          v-if="selected?.status === 'approved'"
          class="admin-button"
          :disabled="working"
          @click="review('revoked')"
        >
          撤销认证
        </button>
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.admin-toolbar h2 {
  margin: 0 auto 0 0;
}
.admin-store-panel > .admin-error { padding: 16px 18px; }
.expiry-label { white-space: nowrap; }
.review-expiry {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; margin: 16px 0;
}
.review-expiry input {
  padding: 5px 8px; border-radius: 6px; border: 1px solid #dce1d7; color: var(--admin-ink); font: inherit;
}
.review-expiry small { flex-basis: 100%; color: var(--admin-muted); }
@media (max-width: 560px) {
  .admin-toolbar h2 { flex-basis: 100%; }
  .admin-toolbar select { flex: 1; min-width: 0; }
}
.review-fields {
  display: grid;
  grid-template-columns: 7em 1fr;
  gap: 10px 14px;
}
.review-fields dt {
  color: #66705f;
}
.applicant-id { color: #596257; font-variant-numeric: tabular-nums; white-space: nowrap; }
.review-fields dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.review-proofs {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin: 16px 0;
}
.review-proofs img {
  width: 100px;
  height: 84px;
  object-fit: contain;
  background: #f5f5ef;
  border-radius: 6px;
}
.admin-button + .admin-button {
  margin-left: 6px;
}
</style>
