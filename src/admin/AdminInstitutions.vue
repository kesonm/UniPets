<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import {
  activityPublisherTypes,
  institutionTypes,
  qualificationIds,
  qualifications,
  type QualificationType,
  applicationStatuses,
  institutionPermissions,
  institutionContent,
  type InstitutionApplication,
  type ApplicationStatus,
} from '../../shared/institutions.mjs'
import { api, apiUrl } from '../lib/api'

type ReviewItem = InstitutionApplication & { applicant: string; applicantPublicId: string; storePublicId: string; currentAddress: string | null }
const endpoint = '/admin/stores/institutions'
const status = ref<ApplicationStatus | ''>('pending'),
  page = ref(1),
  more = ref(false)
const typeFilter = ref<QualificationType | ''>('')
const items = ref<ReviewItem[]>([]),
  selected = ref<ReviewItem>(),
  reason = ref('')
const loading = ref(false),
  working = ref(false),
  error = ref(''),
  reviewError = ref('')
let revision = 0,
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
function open(item: ReviewItem) {
  selected.value = item
  reason.value = ''
  reviewError.value = ''
}
async function review(decision: 'approved' | 'rejected' | 'revoked') {
  const item = selected.value
  if (!item || working.value) return
  if (decision !== 'approved' && !reason.value.trim()) {
    reviewError.value = '请填写原因，申请人可以查看'
    return
  }
  working.value = true
  reviewError.value = ''
  try {
    await api(endpoint + '/' + item.id, {
      method: 'PATCH',
      body: { status: decision, reason: reason.value.trim() },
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
  <section class="admin-panel" aria-label="门店资质审核" :aria-busy="loading">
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
    <div v-else class="admin-table-scroll">
      <table class="admin-table">
        <thead>
          <tr>
            <th>门店 / 证照主体</th>
            <th>申请账号</th>
            <th>申报类型</th>
            <th>经营地点</th>
            <th>申请时间</th>
            <th>状态</th>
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
    <div class="admin-toolbar">
      <button class="admin-button" :disabled="loading || page === 1" @click="goToPage(page - 1)">
        上一页
      </button>
      <span>第 {{ page }} 页</span>
      <button class="admin-button" :disabled="loading || !more" @click="goToPage(page + 1)">下一页</button>
    </div>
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
          <dd>
            {{
              [
                '招聘',
                ...(activityPublisherTypes.has(selected.type) ? ['同城线下活动'] : []),
                ...(['petSchool','training'].includes(selected.type) ? ['学习任务'] : []),
                ...(selected.type === 'serviceAgency' ? ['门店服务'] : []),
                ...institutionPermissions[selected.type].map((id) => institutionContent[id].label),
              ].join('、')
            }}
          </dd>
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
  font-size: 16px;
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
