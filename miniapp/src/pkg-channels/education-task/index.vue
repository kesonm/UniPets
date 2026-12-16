<script setup lang="ts">
import ContentReport from '../../components/ContentReport.vue'
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import type { Pet } from '../../../../src/lib/types'
import { confirm, go, message, toast, user } from '../../lib/client'
import {
  deleteEducationTask,
  educationStageMeta,
  educationTaskCover,
  enrollEducationTask,
  formatTuition,
  getEducationTask,
  toggleEducationCheckin,
  type EducationTaskDetail,
} from '../../lib/education'
import { pageLoad } from '../../lib/page'
import { listPets } from '../../lib/pets'
import { useMenuLayout } from '../../lib/tab-page'
import LoginDialog from '../../components/LoginDialog.vue'

const layout = useMenuLayout()
const taskId = ref('')
const petId = ref('')
const pets = ref<Pet[]>([])
const task = ref<EducationTaskDetail | null>(null)
const paymentUnavailable = computed(() => !!task.value?.priceCents && task.value.canPayOnline === false)
const loginDialog = ref(false)
const enrollSheet = ref(false)
const enrollNote = ref('')
const enrolling = ref(false)
const busyStep = ref<number | null>(null)
const notes = ref<Record<number, string>>({})

onLoad(o => {
  taskId.value = o?.id || ''
  petId.value = o?.petId || ''
})

const activePet = computed(() => pets.value.find(p => p.id === petId.value) || pets.value[0] || null)

const progressPct = computed(() => {
  if (!task.value?.stepCount) return 0
  return Math.min(100, Math.round((task.value.completedCount / task.value.stepCount) * 100))
})

const learnerLabel = computed(() => {
  if (!task.value) return ''
  if (task.value.track === 'pet') return activePet.value?.name || '待选参训毛孩子'
  return user.value?.displayName || '宠主学员'
})

const { error, loading, refresh } = pageLoad(async () => {
  if (!taskId.value) throw new Error('课程不存在')
  const loadedPets = user.value ? await listPets().catch(() => [] as Pet[]) : []
  pets.value = loadedPets
  if (loadedPets.length && !loadedPets.some(p => p.id === petId.value)) {
    petId.value = loadedPets[0].id
  }
  const { task: detail } = await getEducationTask(taskId.value, petId.value || undefined)
  task.value = detail
  const map: Record<number, string> = {}
  for (const [idx, rec] of Object.entries(detail.checkins || {})) {
    map[Number(idx)] = rec.note || ''
  }
  notes.value = map
}, () => {
  loginDialog.value = false
  enrollSheet.value = false
})

function back() {
  uni.navigateBack({ fail: () => go('education') })
}

function selectPet(id: string) {
  if (petId.value === id) return
  petId.value = id
  void refresh()
}

function isDone(index: number) {
  return Boolean(task.value?.completedSteps.includes(index))
}

function openEnrollModal() {
  if (!task.value) return
  if (paymentUnavailable.value) return toast('该门店暂未开通在线支付')
  if (!user.value) {
    loginDialog.value = true
    return
  }
  if (task.value.track === 'pet' && !pets.value.length) {
    toast('请先在宠物身份证创建宠物档案后再报名')
    return
  }
  enrollSheet.value = true
}

async function confirmEnroll() {
  if (!task.value || enrolling.value) return
  if (task.value.track === 'pet' && !petId.value) {
    toast('请选择参训宠物')
    return
  }
  const owner = user.value?.id
  const course = task.value
  enrolling.value = true
  try {
    const res = await enrollEducationTask(course.id, course.priceCents, {
      petId: task.value.track === 'pet' ? petId.value : null,
      note: enrollNote.value.trim(),
    })
    if (user.value?.id !== owner) return
    enrollSheet.value = false
    enrollNote.value = ''
    toast(res.paidCents > 0 ? `缴费报名成功，已解锁全部 ${course.stepCount} 项教学任务` : '报名成功，已解锁全部教学任务')
    await refresh()
  } catch (e) {
    toast(message(e))
  } finally {
    enrolling.value = false
  }
}

async function onToggleStep(index: number) {
  if (!task.value) return
  if (!user.value) {
    loginDialog.value = true
    return
  }
  if (!task.value.enrolled) {
    openEnrollModal()
    return
  }
  if (task.value.track === 'pet' && !petId.value) {
    toast('请先在宠物身份证创建宠物档案')
    return
  }
  if (busyStep.value !== null) return
  busyStep.value = index
  const nextCompleted = !isDone(index)
  try {
    const res = await toggleEducationCheckin(task.value.id, index, {
      completed: nextCompleted,
      petId: task.value.track === 'pet' ? petId.value : null,
      note: (notes.value[index] || '').trim(),
    })
    const prevGraduated = task.value.graduated
    task.value = {
      ...task.value,
      completedSteps: res.completedSteps,
      completedCount: res.completedCount,
      graduated: res.graduated,
    }
    if (!prevGraduated && res.graduated) {
      toast(`恭喜结业！已正式签发${task.value.certificateTitle}`)
    } else {
      toast(nextCompleted ? '本节教学任务已打卡' : '已取消打卡')
    }
  } catch (e) {
    toast(message(e))
  } finally {
    busyStep.value = null
  }
}

async function removeTask() {
  if (!task.value) return
  if (!(await confirm('删除课程', '确定删除这门学习课程与教学任务？删除后不可恢复。'))) return
  try {
    await deleteEducationTask(task.value.id)
    toast('课程已删除')
    back()
  } catch (e) {
    toast(message(e))
  }
}

function callOrg() {
  if (task.value?.institutionPhone) uni.makePhoneCall({ phoneNumber: task.value.institutionPhone })
}

function formatDate(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`
}

const canShareDetail = computed(() => !loading.value && !error.value && !enrollSheet.value && !loginDialog.value && !!task.value?.id)
const share = publicShare('education-task', () => ({title:task.value?.title || '课程详情',params:{id:task.value?.id}}), { timeline: canShareDetail })
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="task-page" :class="{ 'has-footer': task && !task.enrolled }" :style="layout">
    <view class="tp-topbar">
      <button class="tp-back" aria-label="返回" @tap="back">
        <view class="tp-chevron" />
      </button>
      <text class="tp-topbar-title">{{ task?.track === 'owner' ? '主人培训课程详情' : '宠物升学课程详情' }}</text>
    </view>
    <TimelineShare v-if="canShareDetail" />


    <view v-if="loading" class="tp-state"><text class="tp-state-text">正在加载课程详情…</text></view>
    <view v-else-if="error" class="tp-state">
      <text class="tp-state-error">{{ error }}</text>
      <button class="tp-retry" @tap="refresh">重试</button>
    </view>

    <view v-else-if="task" class="tp-body">
      <!-- 1. 顶部课程画报与核心参数 -->
      <view class="tp-hero">
        <view class="tp-cover-wrap">
          <image v-if="task.hasCover" class="tp-cover" :src="educationTaskCover(task.id)" mode="aspectFill" />
          <view class="tp-price-ribbon" :class="{ free: !task.priceCents }">
            {{ formatTuition(task.priceCents) }}
          </view>
        </view>
        <view class="tp-hero-copy">
          <view class="tp-tags">
            <text class="tp-stage" :class="task.track">{{ educationStageMeta[task.stage]?.label }}</text>
            <button class="tp-org-btn" @tap="task.storeId ? go('storefront', { id: task.storeId }) : task.qualificationId && go('qualification', { id: task.qualificationId })">
              授课机构：{{ task.provider }} ›
            </button>
          </view>
          <text class="tp-title">{{ task.title }}</text>
          <text v-if="task.summary" class="tp-summary">{{ task.summary }}</text>
          <ContentReport v-if="!task.isOwner" kind="task" :source-id="task.id" />

          <!-- 课程时长 / 教学任务 / 报名人数 三联参数 -->
          <view class="tp-specs">
            <view class="tp-spec-cell">
              <text class="tp-spec-k">课程时长</text>
              <text class="tp-spec-v">{{ task.durationLabel }}</text>
            </view>
            <view class="tp-spec-divider" />
            <view class="tp-spec-cell">
              <text class="tp-spec-k">教学任务</text>
              <text class="tp-spec-v">共 {{ task.stepCount }} 项</text>
            </view>
            <view class="tp-spec-divider" />
            <view class="tp-spec-cell">
              <text class="tp-spec-k">报名状态</text>
              <text class="tp-spec-v" :class="{ ok: task.enrolled }">
                {{ task.graduated ? '已结业' : task.enrolled ? '已报名学习中' : `${task.learnerCount}人已报名` }}
              </text>
            </view>
          </view>
        </view>
      </view>

      <!-- 2. 宠物课：选择参训毛孩子（报名与打卡按宠物独立记录） -->
      <view v-if="task.track === 'pet' && user" class="tp-pet-box">
        <text class="tp-pet-label">参训宠物</text>
        <view v-if="pets.length" class="tp-pet-pills">
          <button
            v-for="p in pets"
            :key="p.id"
            class="tp-pet-pill"
            :class="{ active: p.id === petId }"
            @tap="selectPet(p.id)"
          >
            {{ p.name }}
          </button>
        </view>
        <text v-else class="tp-pet-empty" @tap="go('pet-edit')">尚未创建宠物档案，点此去创建 ›</text>
      </view>

      <!-- 3. 结业证书样张预览 / 正式结业证书 -->
      <view class="cert-card" :class="{ issued: task.graduated }">
        <view class="cert-inner">
          <view class="cert-head">
            <text class="cert-kicker">CERTIFICATE OF COMPLETION</text>
            <text class="cert-status-pill" :class="{ issued: task.graduated }">
              {{ task.graduated ? '✦ 已正式签发' : '结业证书样张' }}
            </text>
          </view>
          <text class="cert-title">{{ task.certificateTitle }}</text>
          <text class="cert-desc">
            {{
              task.graduated
                ? `兹证明学员「${learnerLabel}」已修完本课程全部 ${task.stepCount} 项教学任务，考核合格，特颁此证。`
                : `报名前可提前预览证书样式；交费报名并完成全部 ${task.stepCount} 项课程教学任务后，系统将自动签发正式电子结业证书并点亮「${task.badgeName}」徽章。`
            }}
          </text>
          <view class="cert-foot">
            <view class="cert-meta-col">
              <text class="cert-meta-line">颁发机构：{{ task.provider }}</text>
              <text class="cert-meta-line">
                {{
                  task.graduated && task.certificateNo
                    ? `证书编号：${task.certificateNo}`
                    : `结业徽章：${task.badgeName}`
                }}
              </text>
            </view>
            <view class="cert-seal" :class="{ issued: task.graduated }">
              <text class="cert-seal-top">{{ task.graduated ? '已认证' : '样张' }}</text>
              <text class="cert-seal-sub">{{ task.graduated ? formatDate(task.enrolledAt) || '结业' : '签章处' }}</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 4. 学习进度条（仅报名后展示） -->
      <view v-if="task.enrolled" class="tp-progress-card">
        <view class="tp-prog-top">
          <view class="tp-prog-copy">
            <text class="tp-prog-kicker">{{ task.graduated ? '全部教学任务已通关' : '已报名 · 学习打卡中' }}</text>
            <text class="tp-prog-title">当前完成 {{ task.completedCount }} / {{ task.stepCount }} 项教学任务</text>
          </view>
          <text class="tp-prog-pct">{{ progressPct }}%</text>
        </view>
        <view class="tp-prog-bar">
          <view class="tp-prog-fill" :class="{ done: task.graduated }" :style="{ width: progressPct + '%' }" />
        </view>
      </view>

      <!-- 5. 课程教学任务大纲（未报名可预览全部内容，报名后解锁打卡） -->
      <view class="tp-steps-sec">
        <view class="tp-steps-head">
          <text class="tp-steps-title">课程教学任务（共 {{ task.stepCount }} 项）</text>
          <text class="tp-steps-hint">
            {{ task.enrolled ? '点击右侧勾选打卡' : '报名前可预览全部任务内容' }}
          </text>
        </view>

        <view v-if="!task.enrolled" class="tp-lock-banner" @tap="openEnrollModal">
          <text class="tp-lock-icon">🔒</text>
          <text class="tp-lock-text">{{ paymentUnavailable ? '该门店暂未开通在线支付，当前可预览课程大纲' : '报名后即可解锁学习打卡与结业证书' }}</text>
        </view>

        <view
          v-for="(step, idx) in task.steps"
          :key="idx"
          class="step-card"
          :class="{ done: isDone(idx), locked: !task.enrolled }"
        >
          <view class="step-head">
            <view class="step-num" :class="{ done: isDone(idx) }">
              {{ isDone(idx) ? '✓' : `0${idx + 1}`.slice(-2) }}
            </view>
            <view class="step-copy">
              <text class="step-title">{{ step.title }}</text>
              <text v-if="step.tip" class="step-tip">{{ step.tip }}</text>
            </view>
            <button
              v-if="task.enrolled"
              class="step-check-btn"
              :class="{ done: isDone(idx) }"
              :disabled="busyStep === idx"
              @tap="onToggleStep(idx)"
            >
              {{ busyStep === idx ? '…' : isDone(idx) ? '已打卡' : '完成打卡' }}
            </button>
            <button v-else-if="!paymentUnavailable" class="step-lock-btn" @tap="openEnrollModal">
              报名解锁
            </button>
          </view>

          <view v-if="task.enrolled" class="step-note-row">
            <input
              v-model="notes[idx]"
              class="step-note-input"
              maxlength="160"
              :placeholder="isDone(idx) ? '打卡笔记（修改后重新点击可更新）' : '写一句今日训练/学习笔记（选填）'"
              placeholder-style="color: #9ba5b4;"
            />
          </view>
        </view>
      </view>

      <!-- 6. 机构咨询与发布者管理 -->
      <view class="tp-actions">
        <button v-if="task.institutionPhone" class="tp-act-btn" @tap="callOrg">电话咨询 {{ task.provider }}</button>
        <button class="tp-act-btn" @tap="task.storeId ? go('storefront', { id: task.storeId }) : task.qualificationId && go('qualification', { id: task.qualificationId })">查看门店主页 ›</button>
        <button v-if="task.isOwner" class="tp-act-btn danger" @tap="removeTask">删除这门课程</button>
      </view>
    </view>

    <!-- 底部吸底交费报名栏（未报名时显示） -->
    <view v-if="task && !task.enrolled" class="enroll-bar">
      <view class="enroll-bar-price">
        <view class="enroll-price-row">
          <text class="enroll-price-val" :class="{ free: !task.priceCents }">{{ formatTuition(task.priceCents) }}</text>
          <text class="enroll-price-unit">{{ task.durationLabel }}</text>
        </view>
        <text class="enroll-price-sub">报名即解锁 {{ task.stepCount }} 项教学任务 · 结业颁证</text>
      </view>
      <button class="enroll-bar-btn" :disabled="paymentUnavailable" @tap="openEnrollModal">
        {{ paymentUnavailable ? '暂未开通支付' : task.priceCents > 0 ? '立即交费报名' : '免费报名学习' }}
      </button>
    </view>

    <!-- 交费报名确认弹窗 -->
    <view v-if="enrollSheet && task" class="sheet-mask" @tap="enrollSheet = false">
      <view class="sheet-panel" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">{{ task.priceCents > 0 ? '确认交费报名' : '确认报名课程' }}</text>
          <button class="sheet-close" @tap="enrollSheet = false">✕</button>
        </view>

        <view class="sheet-summary">
          <text class="sheet-course">{{ task.title }}</text>
          <view class="sheet-row">
            <text class="sheet-k">授课机构</text>
            <text class="sheet-v">{{ task.provider }}</text>
          </view>
          <view class="sheet-row">
            <text class="sheet-k">课程时长</text>
            <text class="sheet-v">{{ task.durationLabel }}（{{ task.stepCount }} 项教学任务）</text>
          </view>
          <view class="sheet-row">
            <text class="sheet-k">结业证书</text>
            <text class="sheet-v">{{ task.certificateTitle }}</text>
          </view>
          <view class="sheet-row">
            <text class="sheet-k">{{ task.track === 'pet' ? '参训宠物' : '学习学员' }}</text>
            <text class="sheet-v">{{ learnerLabel }}</text>
          </view>
        </view>

        <view v-if="task.track === 'pet' && pets.length > 1" class="sheet-pet-pick">
          <text class="sheet-label">切换参训宠物</text>
          <view class="tp-pet-pills">
            <button
              v-for="p in pets"
              :key="p.id"
              class="tp-pet-pill"
              :class="{ active: p.id === petId }"
              @tap="petId = p.id"
            >
              {{ p.name }}
            </button>
          </view>
        </view>

        <view class="sheet-note-box">
          <text class="sheet-label">报名备注（选填，如宠物年龄/学习诉求）</text>
          <input
            v-model="enrollNote"
            class="sheet-input"
            maxlength="200"
            placeholder="例如：6月龄柴犬，想重点改善出门暴冲"
            placeholder-style="color: #9ba5b4;"
          />
        </view>

        <view class="sheet-foot">
          <view class="sheet-total">
            <text class="sheet-total-label">应付学费</text>
            <text class="sheet-total-val">{{ formatTuition(task.priceCents) }}</text>
          </view>
          <button class="sheet-pay-btn" :disabled="enrolling" @tap="confirmEnroll">
            {{ enrolling ? '处理中…' : task.priceCents > 0 ? `确认支付 ${formatTuition(task.priceCents)}` : '确认免费报名' }}
          </button>
        </view>
      </view>
    </view>

    <LoginDialog v-if="loginDialog && !user" @close="loginDialog = false" />
  </view>
</template>

<style scoped>
.task-page {
  min-height: 100vh;
  padding-bottom: 40px;
  background: #f6f4ee;
  color: #1c2a3e;
}
.task-page.has-footer {
  padding-bottom: 104px;
}

.tp-topbar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 12px) 12px 14px;
  background: linear-gradient(155deg, #1b3154 0%, #243f69 100%);
  color: #f8f5ee;
}
.tp-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
}
.tp-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #f9f5ec;
  border-left: 1.8px solid #f9f5ec;
  transform: rotate(45deg);
}
.tp-topbar-title {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.3px;
}

.tp-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 64px 20px;
}
.tp-state-text {
  color: #7c8798;
  font-size: 13px;
}
.tp-state-error {
  color: #b44332;
  font-size: 13px;
}
.tp-retry {
  padding: 7px 18px;
  border: 0;
  border-radius: 999px;
  background: #1c3252;
  color: #f8f5ee;
  font-size: 12px;
}

.tp-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px 0;
}

/* 顶部画报卡 */
.tp-hero {
  overflow: hidden;
  border: 1px solid #e9e4d7;
  border-radius: 18px;
  background: #fff;
  box-shadow: 0 8px 22px -16px rgba(24, 39, 64, 0.24);
}
.tp-cover-wrap {
  position: relative;
}
.tp-cover {
  display: block;
  width: 100%;
  height: 180px;
  background: #e5dfd0;
}
.tp-price-ribbon {
  position: absolute;
  right: 12px;
  bottom: 12px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(20, 36, 62, 0.86);
  color: #f8dc96;
  font-size: 15px;
  font-weight: 800;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.22);
}
.tp-price-ribbon.free {
  background: rgba(24, 117, 74, 0.9);
  color: #fff;
  font-size: 12px;
}
.tp-hero-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
}
.tp-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.tp-stage {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
}
.tp-stage.pet {
  background: #eaf0f8;
  color: #1f3c66;
}
.tp-stage.owner {
  background: #fbf1d8;
  color: #8f6012;
}
.tp-org-btn {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: #5b697c;
  font-size: 12px;
  font-weight: 600;
}
.tp-title {
  color: #1b283a;
  font-size: 18px;
  font-weight: 750;
  line-height: 1.35;
}
.tp-summary {
  color: #637082;
  font-size: 13px;
  line-height: 1.55;
}

/* 三联核心参数 */
.tp-specs {
  display: flex;
  align-items: center;
  margin-top: 4px;
  padding: 10px 8px;
  border-radius: 12px;
  background: #f8f6f0;
}
.tp-spec-cell {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.tp-spec-divider {
  width: 1px;
  height: 24px;
  background: #e4decb;
}
.tp-spec-k {
  color: #8792a1;
  font-size: 10px;
}
.tp-spec-v {
  color: #1c2c42;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
}
.tp-spec-v.ok {
  color: #1d7a4c;
}

/* 参训宠物选择 */
.tp-pet-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 14px;
  border: 1px solid #e9e4d7;
  border-radius: 14px;
  background: #fff;
}
.tp-pet-label {
  flex: none;
  color: #637082;
  font-size: 12px;
  font-weight: 650;
}
.tp-pet-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.tp-pet-pill {
  margin: 0;
  padding: 4px 12px;
  border: 1px solid #dde2ea;
  border-radius: 999px;
  background: #f8f7f3;
  color: #4b5a6e;
  font-size: 12px;
  font-weight: 600;
}
.tp-pet-pill.active {
  border-color: #1c3252;
  background: #1c3252;
  color: #f8f5ee;
}
.tp-pet-empty {
  color: #9e6b14;
  font-size: 12px;
  font-weight: 600;
}

/* 结业证书样张 / 正式证书卡 */
.cert-card {
  padding: 5px;
  border: 1px solid #e5d5ad;
  border-radius: 18px;
  background: linear-gradient(145deg, #fffdf7 0%, #faf2df 100%);
  box-shadow: 0 10px 24px -18px rgba(145, 102, 22, 0.35);
}
.cert-card.issued {
  border-color: #d8a336;
  background: linear-gradient(145deg, #1b3154 0%, #274470 100%);
}
.cert-inner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px dashed rgba(182, 134, 42, 0.55);
  border-radius: 13px;
}
.cert-card.issued .cert-inner {
  border-color: rgba(242, 206, 122, 0.52);
}
.cert-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cert-kicker {
  color: #a67c2c;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 1.2px;
}
.cert-card.issued .cert-kicker {
  color: #f1cf7f;
}
.cert-status-pill {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(182, 134, 42, 0.14);
  color: #986512;
  font-size: 10px;
  font-weight: 700;
}
.cert-status-pill.issued {
  background: #e2b145;
  color: #1c2a3e;
}
.cert-title {
  color: #1d2c42;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.3px;
}
.cert-card.issued .cert-title {
  color: #fffaf0;
}
.cert-desc {
  color: #6b6352;
  font-size: 12px;
  line-height: 1.55;
}
.cert-card.issued .cert-desc {
  color: rgba(235, 241, 250, 0.86);
}
.cert-foot {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(182, 134, 42, 0.2);
}
.cert-card.issued .cert-foot {
  border-top-color: rgba(242, 206, 122, 0.24);
}
.cert-meta-col {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cert-meta-line {
  color: #7d6d50;
  font-size: 11px;
  font-weight: 600;
}
.cert-card.issued .cert-meta-line {
  color: #f3d796;
}
.cert-seal {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border: 1.5px solid rgba(186, 122, 32, 0.45);
  border-radius: 50%;
  background: rgba(226, 177, 69, 0.12);
  color: #9e6a15;
  transform: rotate(-10deg);
}
.cert-seal.issued {
  border-color: #f2c86b;
  background: rgba(226, 177, 69, 0.25);
  color: #fae1a5;
}
.cert-seal-top {
  font-size: 10px;
  font-weight: 800;
}
.cert-seal-sub {
  font-size: 8px;
  font-weight: 600;
}

/* 已报名进度卡 */
.tp-progress-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid #e5e0d2;
  border-radius: 16px;
  background: #fff;
}
.tp-prog-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.tp-prog-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tp-prog-kicker {
  color: #1d7a4c;
  font-size: 11px;
  font-weight: 700;
}
.tp-prog-title {
  color: #1c2c42;
  font-size: 14px;
  font-weight: 750;
}
.tp-prog-pct {
  color: #1c3252;
  font-size: 20px;
  font-weight: 800;
}
.tp-prog-bar {
  height: 7px;
  overflow: hidden;
  border-radius: 999px;
  background: #ece8dc;
}
.tp-prog-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #274a7a, #d8a336);
  transition: width 0.25s ease;
}
.tp-prog-fill.done {
  background: linear-gradient(90deg, #1d7a4c, #2ea86c);
}

/* 教学任务列表 */
.tp-steps-sec {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tp-steps-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 0 2px;
}
.tp-steps-title {
  color: #1c2a3e;
  font-size: 15px;
  font-weight: 750;
}
.tp-steps-hint {
  color: #8490a1;
  font-size: 11px;
}

.tp-lock-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid #eadcc0;
  border-radius: 12px;
  background: #fdf8eb;
}
.tp-lock-icon {
  flex: none;
  font-size: 14px;
}
.tp-lock-text {
  color: #8b6018;
  font-size: 12px;
  line-height: 1.45;
  font-weight: 550;
}

.step-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px;
  border: 1px solid #e9e4d7;
  border-radius: 15px;
  background: #fff;
}
.step-card.done {
  border-color: #d7c38d;
  background: #fffdf7;
}
.step-card.locked {
  background: #fcfbf8;
}
.step-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.step-num {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  margin-top: 1px;
  border-radius: 8px;
  background: #eef1f6;
  color: #465872;
  font-size: 12px;
  font-weight: 750;
}
.step-num.done {
  background: #1d7a4c;
  color: #fff;
}
.step-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.step-title {
  color: #1b283a;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.4;
}
.step-tip {
  color: #6c7788;
  font-size: 12px;
  line-height: 1.5;
}
.step-check-btn {
  flex: none;
  margin: 0;
  padding: 5px 11px;
  border: 1px solid #1c3252;
  border-radius: 999px;
  background: #fff;
  color: #1c3252;
  font-size: 11px;
  font-weight: 700;
}
.step-check-btn.done {
  border-color: #1d7a4c;
  background: #1d7a4c;
  color: #fff;
}
.step-lock-btn {
  flex: none;
  margin: 0;
  padding: 5px 10px;
  border: 1px solid #dfd3b5;
  border-radius: 999px;
  background: #faf4e4;
  color: #936415;
  font-size: 11px;
  font-weight: 650;
}
.step-note-row {
  padding-left: 36px;
}
.step-note-input {
  height: 32px;
  padding: 0 10px;
  border: 1px solid #e9e4d7;
  border-radius: 9px;
  background: #faf9f5;
  color: #314054;
  font-size: 12px;
}

.tp-actions {
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 4px;
}
.tp-act-btn {
  margin: 0;
  padding: 11px 14px;
  border: 1px solid #e2dccd;
  border-radius: 13px;
  background: #fff;
  color: #2c3c52;
  font-size: 13px;
  font-weight: 650;
}
.tp-act-btn.danger {
  border-color: #f0d0ca;
  color: #b84232;
}

/* 吸底报名栏 */
.enroll-bar {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  border-top: 1px solid #e6dfd0;
  background: rgba(255, 253, 249, 0.96);
  box-shadow: 0 -8px 24px -12px rgba(20, 36, 62, 0.16);
}
.enroll-bar-price {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.enroll-price-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.enroll-price-val {
  color: #b3521e;
  font-size: 20px;
  font-weight: 850;
  line-height: 1.1;
}
.enroll-price-val.free {
  color: #1d7a4c;
  font-size: 16px;
}
.enroll-price-unit {
  color: #7d8796;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.enroll-price-sub {
  color: #7a8595;
  font-size: 11px;
}
.enroll-bar-btn[disabled] { opacity: 0.6; }
.enroll-bar-btn {
  flex: none;
  margin: 0;
  padding: 11px 20px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #1c3252 0%, #2a4a7a 100%);
  color: #fbe3a8;
  font-size: 14px;
  font-weight: 750;
  box-shadow: 0 8px 18px -10px rgba(20, 38, 68, 0.65);
}

/* 交费报名确认弹窗 */
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-end;
  background: rgba(15, 25, 42, 0.56);
}
.sheet-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  padding: 18px 18px calc(18px + env(safe-area-inset-bottom));
  border-radius: 22px 22px 0 0;
  background: #fffdf9;
}
.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sheet-title {
  color: #1b283a;
  font-size: 17px;
  font-weight: 800;
}
.sheet-close {
  margin: 0;
  padding: 4px 8px;
  border: 0;
  background: transparent;
  color: #8490a1;
  font-size: 16px;
}
.sheet-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 13px 14px;
  border: 1px solid #ebe4d5;
  border-radius: 14px;
  background: #faf7f0;
}
.sheet-course {
  color: #1b283a;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.4;
}
.sheet-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.sheet-k {
  flex: none;
  color: #85909f;
  font-size: 12px;
}
.sheet-v {
  color: #2e3d52;
  font-size: 12px;
  font-weight: 600;
  text-align: right;
}
.sheet-pet-pick,
.sheet-note-box {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.sheet-label {
  color: #647182;
  font-size: 12px;
  font-weight: 650;
}
.sheet-input {
  height: 38px;
  padding: 0 12px;
  border: 1px solid #e4decb;
  border-radius: 10px;
  background: #fff;
  color: #1b283a;
  font-size: 13px;
}
.sheet-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 6px;
}
.sheet-total {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sheet-total-label {
  color: #85909f;
  font-size: 11px;
}
.sheet-total-val {
  color: #b3521e;
  font-size: 20px;
  font-weight: 850;
}
.sheet-pay-btn {
  flex: 1;
  margin: 0;
  padding: 12px 18px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #1c3252 0%, #2a4a7a 100%);
  color: #fbe3a8;
  font-size: 14px;
  font-weight: 750;
}
</style>
