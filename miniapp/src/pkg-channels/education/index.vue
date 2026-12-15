<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'
import type { Listing } from '../../../../src/h5/business'
import type { StoreJob } from '../../../../shared/h5-jobs.mjs'
import type { Pet } from '../../../../src/lib/types'
import { api, go, user } from '../../lib/client'
import {
  classifyCatalogStage,
  listEducationTasks,
  stagesForTrack,
  type EarnedBadge,
  type EducationStage,
  type EducationTask,
  type EducationTrack,
} from '../../lib/education'
import { pageLoad } from '../../lib/page'
import { listPets } from '../../lib/pets'
import { useMenuLayout } from '../../lib/tab-page'
import { useStorePublisher } from '../../lib/stores'
import ChannelPublisher from '../../components/ChannelPublisher.vue'

const layout = useMenuLayout()
const publisher = useStorePublisher()
const track = ref<EducationTrack>('pet')

const pets = ref<Pet[]>([])
const activePetId = ref('')
const tasks = ref<EducationTask[]>([])
const badges = ref<EarnedBadge[]>([])
const catalogItems = ref<Listing[]>([])
const recommendedJobs = ref<StoreJob[]>([])
let request = 0

async function fetchAllEducationCatalog() {
  const all: Listing[] = []
  const seen = new Set<string>()
  let page = 1
  while (true) {
    const result = await api<{ listings: Listing[]; hasMore?: boolean }>(
      '/h5/catalog?module=education&page=' + page,
    )
    for (const item of result.listings) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        all.push(item)
      }
    }
    if (!result.hasMore || !result.listings.length) break
    page++
  }
  return all
}

const activePet = computed(() => pets.value.find(p => p.id === activePetId.value) || pets.value[0] || null)

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const loadedPets = user.value ? await listPets().catch(() => [] as Pet[]) : []
  if (current !== request) return
  pets.value = loadedPets
  if (loadedPets.length && !loadedPets.some(p => p.id === activePetId.value)) {
    activePetId.value = loadedPets[0].id
  }
  const petId = activePetId.value || undefined
  const [taskRes, catalogRes, jobsRes] = await Promise.all([
    listEducationTasks({ petId }).catch(() => ({
      tasks: [] as EducationTask[],
      earnedBadges: [] as EarnedBadge[],
    })),
    fetchAllEducationCatalog(),
    api<{ items: StoreJob[] }>('/h5/jobs?page=1').catch(() => ({ items: [] as StoreJob[] })),
  ])
  if (current !== request) return
  tasks.value = taskRes.tasks
  badges.value = taskRes.earnedBadges
  catalogItems.value = catalogRes
  recommendedJobs.value = Array.isArray(jobsRes.items) ? jobsRes.items.slice(0, 3) : []
})

const currentTrackBadges = computed(() => badges.value.filter(b => b.track === track.value))

const stageRows = computed(() => {
  const list = stagesForTrack(track.value)
  return list.map(cfg => {
    const stageTasks = tasks.value.filter(t => t.track === track.value && t.stage === cfg.id)
    const stageListings = catalogItems.value.filter(item => classifyCatalogStage(item) === cfg.id)
    const orgSet = new Set<string>()
    for (const item of [...stageTasks, ...stageListings]) {
      const provider = item.storeId || item.provider
      if (provider) orgSet.add(provider)
    }
    const enrolledCount = stageTasks.filter(t => t.enrolled).length
    const graduatedCount = stageTasks.filter(t => t.graduated).length
    return {
      ...cfg,
      taskCount: stageTasks.length,
      listingCount: stageListings.length,
      totalCount: stageTasks.length + stageListings.length,
      orgCount: orgSet.size,
      enrolledCount,
      graduatedCount,
    }
  })
})

function back() {
  uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/home/index' }) })
}

function switchPet() {
  if (pets.value.length <= 1) return
  uni.showActionSheet({
    itemList: pets.value.map(p => p.name),
    success: ({ tapIndex }) => {
      const picked = pets.value[tapIndex]
      if (picked && picked.id !== activePetId.value) {
        activePetId.value = picked.id
        void refresh()
      }
    },
  })
}

function openStage(stage: EducationStage) {
  go('education-stage', {
    track: track.value,
    stage,
    ...(track.value === 'pet' && activePetId.value ? { petId: activePetId.value } : {}),
  })
}

const share = publicShare('education', () => ({title:'宠物升学教育'}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="edu-page" :style="layout">
    <!-- 顶部深墨蓝导航 + 双轨主切换 -->
    <view class="edu-header">
      <view class="edu-nav">
        <button class="edu-back" aria-label="返回" @tap="back">
          <view class="edu-chevron" />
        </button>

        <text class="edu-page-title">宠物升学教育</text>
        <view class="edu-nav-right">
          <button class="edu-pill-btn gold" @tap="go('activity', { panel: 'learning' })">
            <text>我的课表 ›</text>
          </button>
        </view>
      </view>

      <view class="actions">
        <button class="edu-pill-btn gold" @tap="go('education-stage', { track: 'owner', stage: 'career' })">职业考证</button>
        <button class="edu-pill-btn gold" @tap="go('jobs')">就业岗位</button>
      </view>
      <!-- 双轨切换：宠物升学 | 主人培训 -->
      <view class="track-switch" role="tablist">
        <button
          class="track-btn"
          :class="{ active: track === 'pet' }"
          role="tab"
          :aria-selected="track === 'pet'"
          @tap="track = 'pet'"
        >
          <text class="track-btn-title">宠物升学</text>
          <text class="track-btn-sub">启蒙幼教 → 行为小学 → 技能进阶</text>
        </button>
        <button
          class="track-btn"
          :class="{ active: track === 'owner' }"
          role="tab"
          :aria-selected="track === 'owner'"
          @tap="track = 'owner'"
        >
          <text class="track-btn-title">主人培训</text>
          <text class="track-btn-sub">新手必修 → 居家精修 → 职业考证</text>
        </button>
      </view>
    </view>


    <!-- 加载 / 错误态 -->
    <view v-if="loading" class="edu-state">
      <text class="edu-state-text">正在加载学习阶段…</text>
    </view>
    <view v-else-if="error" class="edu-state">
      <text class="edu-state-error">{{ error }}</text>
      <button class="edu-retry" @tap="refresh">重新加载</button>
    </view>

    <!-- 三行阶梯阶段卡片 -->
    <view v-else class="edu-body">
      <view class="ladder-head">
        <view class="ladder-head-left">
          <text class="ladder-title">{{ track === 'pet' ? '宠物三阶段升学路径' : '主人三阶段成长路径' }}</text>
          <button v-if="track === 'pet' && activePet" class="pet-chip" @tap="switchPet">
            <text>{{ activePet.name }}</text>
            <text v-if="pets.length > 1" class="pet-caret">▾</text>
          </button>
        </view>
        <text class="ladder-hint">
          {{
            currentTrackBadges.length
              ? `已获 ${currentTrackBadges.length} 份结业证书`
              : '点击阶段查看各机构课程'
          }}
        </text>
      </view>

      <view class="ladder-list">
        <view v-for="(stage, idx) in stageRows" :key="stage.id" class="ladder-item">
          <button class="stage-card" :class="stage.tone" @tap="openStage(stage.id)">
            <view class="stage-top">
              <view class="stage-step-badge" :class="stage.tone">
                <text class="stage-step-k">STAGE</text>
                <text class="stage-step-n">{{ stage.stepNo }}</text>
              </view>
              <view class="stage-head-copy">
                <view class="stage-title-row">
                  <text class="stage-name">{{ stage.label }}</text>
                  <text v-if="stage.graduatedCount" class="stage-status done">已结业 {{ stage.graduatedCount }} 门</text>
                  <text v-else-if="stage.enrolledCount" class="stage-status active">在学 {{ stage.enrolledCount }} 门</text>
                </view>
                <text class="stage-audience">{{ stage.audience }}</text>
              </view>
              <text class="stage-arrow">›</text>
            </view>

            <text class="stage-summary">{{ stage.summary }}</text>

            <view class="stage-tags">
              <text v-for="tag in stage.tags" :key="tag" class="stage-tag">{{ tag }}</text>
            </view>

            <view class="stage-foot">
              <text class="stage-count">
                {{ stage.totalCount ? stage.totalCount + ' 门课程' : '暂无课程' }}{{ stage.orgCount ? ' · ' + stage.orgCount + ' 家授课机构' : '' }}
              </text>
              <text class="stage-enter">进入本阶段选课 ›</text>
            </view>
          </button>

          <!-- 阶段之间的阶梯连接箭头 -->
          <view v-if="idx < stageRows.length - 1" class="ladder-connector">
            <view class="connector-line" />
            <text class="connector-text">进阶下一阶段 ↓</text>
            <view class="connector-line" />
          </view>
        </view>
      </view>

      <!-- 考证 → 就业直通车板块（升学、培训、考证、就业四步闭环） -->
      <view class="career-bridge-card">
        <view class="bridge-head">
          <view>
            <text class="bridge-kicker">CERTIFICATION · CAREER</text>
            <text class="bridge-title">考证 · 就业直通车</text>
          </view>
          <button class="bridge-more" @tap="go('jobs')">全部岗位 ›</button>
        </view>
        <text class="bridge-sub">
          {{
            badges.length
              ? `你已获得 ${badges.length} 份电子结业认证，持证投递宠物行业岗位更受认可`
              : '完成职业考证班学习解锁认证证书，一键对接美容师、训导师、门店运营等热门岗位'
          }}
        </text>
        <view v-if="recommendedJobs.length" class="bridge-jobs">
          <button
            v-for="job in recommendedJobs"
            :key="job.id"
            class="bridge-job-row"
            @tap="go('jobs', { id: job.id })"
          >
            <view class="bridge-job-main">
              <text class="bridge-job-title">{{ job.title }}</text>
              <text class="bridge-job-org">{{ job.storeName }}</text>
            </view>
            <text class="bridge-job-salary">{{ job.salary }}</text>
          </button>
        </view>
        <view class="bridge-actions">
          <button class="bridge-btn outline" @tap="go('education-stage', { track: 'owner', stage: 'career' })">
            去职业考证班
          </button>
          <button class="bridge-btn solid" @tap="go('jobs')">
            去求职招聘投递
          </button>
        </view>
      </view>

      <view class="edu-guide-card">
        <text class="guide-title">报名与学习流程说明</text>
        <view class="guide-steps">
          <text class="guide-step">1. 选择阶段与机构课程，课前可先预览课程时长、教学任务大纲与结业证书样张</text>
          <text class="guide-step">2. 确认交费报名后，立即解锁全部教学任务与逐步学习打卡</text>
          <text class="guide-step">3. 完成全部教学任务后，系统自动签发对应机构认证电子结业证书</text>
        </view>
      </view>
    </view>
    <ChannelPublisher id="education-publisher" channel="education" :publisher="publisher" />
  </view>
</template>

<style scoped>
.edu-page {
  min-height: 100vh;
  padding-bottom: 36px;
  background: #f6f4ee;
  color: #1c2a3e;
}

.edu-header {
  padding-bottom: 16px;
  border-radius: 0 0 24px 24px;
  background: linear-gradient(155deg, #1b3154 0%, #243f69 58%, #1d3559 100%);
  color: #f8f5ee;
  box-shadow: 0 12px 28px -14px rgba(20, 38, 68, 0.45);
}

.edu-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 10px) 0 14px;
}
.edu-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
}
.edu-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #f9f5ec;
  border-left: 1.8px solid #f9f5ec;
  transform: rotate(45deg);
}
.edu-page-title {
  color: #fffdf8;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.4px;
  white-space: nowrap;
}
.edu-nav-right {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  min-width: 0;
}
.edu-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 31px;
  margin: 0;
  padding: 0 11px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.09);
  color: #f4efe3;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.edu-pill-btn.gold {
  border-color: rgba(235, 196, 108, 0.48);
  background: rgba(235, 196, 108, 0.16);
  color: #f7dfa3;
}
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 16px 0;
}

/* 双轨主切换 */
.track-switch {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 14px 16px 0;
  padding: 4px;
  border-radius: 15px;
  background: rgba(11, 22, 40, 0.45);
}
.track-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  margin: 0;
  padding: 10px 6px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: rgba(216, 226, 242, 0.78);
  line-height: 1.25;
}
.track-btn.active {
  background: #fdfbf6;
  color: #1b3154;
  box-shadow: 0 6px 14px -8px rgba(0, 0, 0, 0.42);
}
.track-btn-title {
  font-size: 14px;
  font-weight: 750;
}
.track-btn-sub {
  font-size: 9.5px;
  opacity: 0.78;
  white-space: nowrap;
}

.edu-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 64px 20px;
}
.edu-state-text {
  color: #7c8798;
  font-size: 13px;
}
.edu-state-error {
  color: #b44332;
  font-size: 13px;
}
.edu-retry {
  padding: 7px 18px;
  border: 0;
  border-radius: 999px;
  background: #1c3252;
  color: #f8f5ee;
  font-size: 12px;
}

.edu-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 16px 0;
}

.ladder-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}
.ladder-head-left {
  display: flex;
  align-items: center;
  gap: 7px;
}
.ladder-title {
  color: #1b2a3f;
  font-size: 15px;
  font-weight: 800;
}
.pet-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-height: 22px;
  margin: 0;
  padding: 1px 8px;
  border: 1px solid rgba(28, 50, 82, 0.16);
  border-radius: 999px;
  background: rgba(28, 50, 82, 0.07);
  color: #1c3252;
  font-size: 11px;
  font-weight: 650;
}
.pet-caret {
  font-size: 10px;
}
.ladder-hint {
  color: #8490a1;
  font-size: 11px;
}

/* 三行阶梯阶段卡片 */
.ladder-list {
  display: flex;
  flex-direction: column;
}
.ladder-item {
  display: flex;
  flex-direction: column;
}
.stage-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
  width: 100%;
  margin: 0;
  padding: 16px;
  border: 1px solid #e9e4d7;
  border-radius: 18px;
  background: #fff;
  text-align: left;
  box-shadow: 0 10px 24px -18px rgba(24, 39, 64, 0.25);
}
.stage-card.amber {
  border-left: 4px solid #d69324;
}
.stage-card.navy {
  border-left: 4px solid #224477;
}
.stage-card.teal {
  border-left: 4px solid #1e7a56;
}

.stage-top {
  display: flex;
  align-items: center;
  gap: 12px;
}
.stage-step-badge {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 14px;
}
.stage-step-badge.amber {
  background: linear-gradient(145deg, #fdf3dc, #f8e2b2);
  color: #935b0d;
}
.stage-step-badge.navy {
  background: linear-gradient(145deg, #e9f0fa, #d4e1f4);
  color: #1c3966;
}
.stage-step-badge.teal {
  background: linear-gradient(145deg, #e5f5ee, #cdeada);
  color: #156244;
}
.stage-step-k {
  font-size: 8px;
  font-weight: 800;
  letter-spacing: 0.8px;
  opacity: 0.78;
}
.stage-step-n {
  font-size: 18px;
  font-weight: 850;
  line-height: 1.05;
}
.stage-head-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}
.stage-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.stage-name {
  color: #1b283a;
  font-size: 17px;
  font-weight: 800;
}
.stage-status {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
}
.stage-status.active {
  background: #eaf0f8;
  color: #1f3c66;
}
.stage-status.done {
  background: #e5f5ee;
  color: #1b744b;
}
.stage-audience {
  color: #6b7688;
  font-size: 12px;
}
.stage-arrow {
  flex: none;
  color: #a6afbd;
  font-size: 20px;
  font-weight: 600;
}
.stage-summary {
  color: #4b586a;
  font-size: 12.5px;
  line-height: 1.5;
}
.stage-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.stage-tag {
  padding: 3px 9px;
  border-radius: 999px;
  background: #f6f4ee;
  color: #5c687a;
  font-size: 11px;
  font-weight: 600;
}
.stage-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 9px;
  border-top: 1px dashed #ece8dd;
}
.stage-count {
  color: #7d8796;
  font-size: 11.5px;
}
.stage-enter {
  color: #1c3252;
  font-size: 12px;
  font-weight: 750;
}

.ladder-connector {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 24px;
}
.connector-line {
  flex: 1;
  height: 1px;
  background: #e4decb;
}
.connector-text {
  color: #9e937c;
  font-size: 10.5px;
  font-weight: 650;
}

/* 考证 · 就业直通车 */
.career-bridge-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 15px;
  border: 1px solid #d9e3f0;
  border-radius: 18px;
  background: linear-gradient(155deg, #ffffff 0%, #f4f8fd 100%);
  box-shadow: 0 10px 24px -18px rgba(24, 44, 78, 0.22);
}
.bridge-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bridge-kicker {
  display: block;
  color: #3a6094;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 1.2px;
}
.bridge-title {
  display: block;
  margin-top: 2px;
  color: #1b2a40;
  font-size: 16px;
  font-weight: 850;
}
.bridge-more {
  margin: 0;
  padding: 4px 10px;
  border: 1px solid #d5e0ee;
  border-radius: 999px;
  background: #ffffff;
  color: #21406c;
  font-size: 11.5px;
  font-weight: 700;
}
.bridge-more::after { border: 0; }
.bridge-sub {
  color: #5b697c;
  font-size: 12px;
  line-height: 1.5;
}
.bridge-jobs {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.bridge-job-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid #e4ebf4;
  border-radius: 12px;
  background: #ffffff;
  text-align: left;
}
.bridge-job-row::after { border: 0; }
.bridge-job-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.bridge-job-title {
  overflow: hidden;
  color: #1d2b40;
  font-size: 13.5px;
  font-weight: 750;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bridge-job-org {
  overflow: hidden;
  color: #778394;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bridge-job-salary {
  flex: none;
  color: #b8561e;
  font-size: 13px;
  font-weight: 800;
}
.bridge-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.bridge-btn {
  min-height: 36px;
  margin: 0;
  padding: 6px 10px;
  border-radius: 11px;
  font-size: 12.5px;
  font-weight: 750;
}
.bridge-btn::after { border: 0; }
.bridge-btn.outline {
  border: 1px solid #c9d7e8;
  background: #ffffff;
  color: #1f3c66;
}
.bridge-btn.solid {
  border: 0;
  background: #1d365c;
  color: #f8f5ee;
}

/* 流程说明卡片 */
.edu-guide-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 4px;
  padding: 14px 15px;
  border: 1px solid #eae3d2;
  border-radius: 16px;
  background: #fbf8f0;
}
.guide-title {
  color: #1c3252;
  font-size: 13px;
  font-weight: 750;
}
.guide-steps {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.guide-step {
  color: #6b7280;
  font-size: 11.5px;
  line-height: 1.5;
}
</style>
