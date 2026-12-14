<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import type { Listing } from '../../../../src/h5/business'
import type { Pet } from '../../../../src/lib/types'
import { money } from '../../lib/cart'
import { api, go, productCover, servicePostImage, user } from '../../lib/client'
import {
  classifyCatalogStage,
  educationStageMeta,
  educationTaskCover,
  formatTuition,
  listEducationTasks,
  type EducationStage,
  type EducationTask,
  type EducationTrack,
} from '../../lib/education'
import { institutionImage } from '../../lib/institutions'
import { pageLoad } from '../../lib/page'
import { listPets } from '../../lib/pets'
import { useMenuLayout } from '../../lib/tab-page'
import { useApprovedPublishers } from '../../lib/qualifications'
import ChannelPublisher from '../../components/ChannelPublisher.vue'

const layout = useMenuLayout()
const publishers = useApprovedPublishers()
const track = ref<EducationTrack>('pet')
const stage = ref<EducationStage>('kindergarten')
const activePetId = ref('')
const activeKind = ref<'all' | 'task' | 'class' | 'notice'>('all')
const activeOrg = ref('all')

const pets = ref<Pet[]>([])
const tasks = ref<EducationTask[]>([])
const catalogItems = ref<Listing[]>([])
let request = 0

onLoad(o => {
  if (o?.track === 'owner' || o?.track === 'pet') track.value = o.track
  if (o?.stage && o.stage in educationStageMeta) {
    stage.value = o.stage as EducationStage
    track.value = educationStageMeta[stage.value].track
  } else {
    stage.value = track.value === 'owner' ? 'novice' : 'kindergarten'
  }
  activePetId.value = o?.petId || ''
})

const stageInfo = computed(() => educationStageMeta[stage.value])
const activePet = computed(() => pets.value.find(p => p.id === activePetId.value) || pets.value[0] || null)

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

const { error, loading, refresh } = pageLoad(async () => {
  const current = ++request
  const loadedPets = user.value ? await listPets().catch(() => [] as Pet[]) : []
  if (current !== request) return
  pets.value = loadedPets
  if (loadedPets.length && !loadedPets.some(p => p.id === activePetId.value)) {
    activePetId.value = loadedPets[0].id
  }
  const petId = activePetId.value || undefined
  const [taskRes, catalogRes] = await Promise.all([
    listEducationTasks({ track: track.value, stage: stage.value, petId }).catch(() => ({
      tasks: [] as EducationTask[],
      earnedBadges: [],
    })),
    fetchAllEducationCatalog(),
  ])
  if (current !== request) return
  tasks.value = taskRes.tasks
  catalogItems.value = catalogRes.filter(item => classifyCatalogStage(item) === stage.value)
})

const orgList = computed(() => {
  const set = new Set<string>()
  for (const t of tasks.value) if (t.provider) set.add(t.provider)
  for (const item of catalogItems.value) if (item.provider) set.add(item.provider)
  return Array.from(set)
})

const filteredTasks = computed(() => {
  if (activeKind.value !== 'all' && activeKind.value !== 'task') return []
  return tasks.value.filter(t => activeOrg.value === 'all' || t.provider === activeOrg.value)
})

const enrollmentCourses = computed(() => {
  if (activeKind.value !== 'all' && activeKind.value !== 'class') return []
  return catalogItems.value.filter(
    item => item.kind === 'enrollment' && (activeOrg.value === 'all' || item.provider === activeOrg.value),
  )
})

const noticeItems = computed(() => {
  if (activeKind.value !== 'all' && activeKind.value !== 'notice') return []
  return catalogItems.value.filter(
    item => item.kind !== 'enrollment' && (activeOrg.value === 'all' || item.provider === activeOrg.value),
  )
})

const totalVisible = computed(
  () => filteredTasks.value.length + enrollmentCourses.value.length + noticeItems.value.length,
)

function back() {
  uni.navigateBack({ fail: () => go('education') })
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

function openTask(task: EducationTask) {
  go('education-task', {
    id: task.id,
    ...(task.track === 'pet' && activePetId.value ? { petId: activePetId.value } : {}),
  })
}

function openCourse(item: Listing) {
  go('directory', { module: 'education', id: item.id })
}

function coverUrl(item: Listing) {
  if (item.institutionImageCount) return institutionImage(item.id, 1)
  if (item.hasServiceCover) return servicePostImage(item.id)
  if (item.hasCover) return productCover(item.id)
  return ''
}

function startLabel(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日开课`
}

function courseTag(item: Listing) {
  if (item.institutionContent === 'petClass') return { text: '训练面授课', cls: 'pet' }
  if (item.institutionContent === 'admission') return { text: '招生简章', cls: 'notice' }
  if (item.institutionContent === 'ownerClass' || item.category === 'online') return { text: '宠主课堂', cls: 'owner' }
  if (item.institutionContent === 'careerClass') return { text: '职业考证班', cls: 'career' }
  if (item.institutionContent === 'classNotice') return { text: '开班公告', cls: 'notice' }
  return { text: '机构课程', cls: 'owner' }
}

function progressPercent(task: EducationTask) {
  if (!task.stepCount) return 0
  return Math.min(100, Math.round((task.completedCount / task.stepCount) * 100))
}

const share = publicShare('education-stage', () => ({title:stageInfo.value.label,params:{stage:stage.value,track:track.value}}))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="stage-page" :style="layout">
    <!-- 顶部深墨蓝阶段抬头 -->
    <view class="st-header">
      <view class="st-nav">
        <button class="st-back" aria-label="返回" @tap="back">
          <view class="st-chevron" />
        </button>
        <text class="st-nav-title">{{ stageInfo.label }}</text>
        <TimelineShare inline tone="glass" />
        <button v-if="track === 'pet' && activePet" class="st-pet-pill" @tap="switchPet">
          <text>{{ activePet.name }}</text>
          <text v-if="pets.length > 1" class="st-caret">▾</text>
        </button>
      </view>

      <view class="st-hero">
        <view class="st-step-row">
          <text class="st-step-tag">STAGE {{ stageInfo.stepNo }} · {{ track === 'pet' ? '宠物升学' : '主人培训' }}</text>
          <text class="st-audience">{{ stageInfo.audience }}</text>
        </view>
        <text class="st-desc">{{ stageInfo.summary }}</text>
      </view>
    </view>


    <!-- 分类筛选条 -->
    <view class="st-filters">
      <scroll-view scroll-x class="st-scroll" :show-scrollbar="false">
        <view class="st-chips">
          <button class="st-chip" :class="{ active: activeKind === 'all' }" @tap="activeKind = 'all'">
            全部课程 ({{ tasks.length + catalogItems.length }})
          </button>
          <button class="st-chip" :class="{ active: activeKind === 'task' }" @tap="activeKind = 'task'">
            系统教学课 ({{ tasks.length }})
          </button>
          <button class="st-chip" :class="{ active: activeKind === 'class' }" @tap="activeKind = 'class'">
            机构面授课 ({{ catalogItems.filter(i => i.kind === 'enrollment').length }})
          </button>
          <button class="st-chip" :class="{ active: activeKind === 'notice' }" @tap="activeKind = 'notice'">
            招生与开班 ({{ catalogItems.filter(i => i.kind !== 'enrollment').length }})
          </button>
        </view>
      </scroll-view>

      <!-- 多机构筛选（当有机构时展示，清晰标明不同机构发布的课程） -->
      <scroll-view v-if="orgList.length > 1" scroll-x class="st-scroll org-scroll" :show-scrollbar="false">
        <view class="st-chips">
          <button class="org-chip" :class="{ active: activeOrg === 'all' }" @tap="activeOrg = 'all'">全部机构</button>
          <button
            v-for="org in orgList"
            :key="org"
            class="org-chip"
            :class="{ active: activeOrg === org }"
            @tap="activeOrg = org"
          >
            {{ org }}
          </button>
        </view>
      </scroll-view>
    </view>

    <!-- 加载 / 错误态 -->
    <view v-if="loading" class="st-state">
      <text class="st-state-text">正在加载本阶段课程…</text>
    </view>
    <view v-else-if="error" class="st-state">
      <text class="st-state-error">{{ error }}</text>
      <button class="st-retry" @tap="refresh">重新加载</button>
    </view>

    <view v-else class="st-body">
      <!-- 分类 1：系统教学课（含时长、教学任务大纲、结业证书样张，先交费报名后解锁学习） -->
      <view v-if="filteredTasks.length" class="st-section">
        <view class="st-sec-head">
          <view class="st-sec-left">
            <view class="st-bar navy" />
            <text class="st-sec-title">系统教学课（含任务与结业证书）</text>
          </view>
          <text class="st-sec-hint">{{ filteredTasks.length }} 门</text>
        </view>

        <view class="task-list">
          <button v-for="task in filteredTasks" :key="task.id" class="task-card" @tap="openTask(task)">
            <view class="task-media">
              <image v-if="task.hasCover" class="task-img" :src="educationTaskCover(task.id)" mode="aspectFill" lazy-load />
              <view v-else class="task-img task-img-empty">📘</view>
              <text class="task-dur">{{ task.durationLabel }}</text>
              <text v-if="task.graduated" class="task-badge done">✦ 已结业</text>
              <text v-else-if="task.enrolled" class="task-badge ok">已报名</text>
            </view>

            <view class="task-copy">
              <view class="org-row">
                <text class="org-tag">机构</text>
                <text class="org-name">{{ task.provider }}</text>
              </view>
              <text class="task-title">{{ task.title }}</text>
              <text class="task-cert">结业证书：{{ task.certificateTitle }}</text>
              <text class="task-steps-line">共 {{ task.stepCount }} 项教学任务 · {{ task.learnerCount }} 人已报名</text>

              <view v-if="task.enrolled" class="task-prog">
                <view class="task-prog-bar">
                  <view class="task-prog-fill" :class="{ done: task.graduated }" :style="{ width: progressPercent(task) + '%' }" />
                </view>
                <text class="task-prog-txt">{{ task.completedCount }}/{{ task.stepCount }}</text>
              </view>

              <view class="task-foot">
                <text class="task-price" :class="{ free: !task.priceCents }">{{ formatTuition(task.priceCents) }}</text>
                <text class="task-cta">
                  {{ task.graduated ? '查看证书 ›' : task.enrolled ? '继续打卡学习 ›' : '看大纲并报名 ›' }}
                </text>
              </view>
            </view>
          </button>
        </view>
      </view>

      <!-- 分类 2：机构面授 / 排期课程 -->
      <view v-if="enrollmentCourses.length" class="st-section">
        <view class="st-sec-head">
          <view class="st-sec-left">
            <view class="st-bar gold" />
            <text class="st-sec-title">机构面授与专题课程</text>
          </view>
          <text class="st-sec-hint">{{ enrollmentCourses.length }} 门</text>
        </view>

        <view class="course-list">
          <button v-for="item in enrollmentCourses" :key="item.id" class="course-card" @tap="openCourse(item)">
            <image v-if="coverUrl(item)" class="course-thumb" :src="coverUrl(item)" mode="aspectFill" lazy-load />
            <view v-else class="course-thumb course-thumb-empty">🎓</view>
            <view class="course-copy">
              <view class="course-top">
                <text class="course-tag" :class="courseTag(item).cls">{{ courseTag(item).text }}</text>
                <text class="course-org">{{ item.provider }}</text>
              </view>
              <text class="course-title">{{ item.title }}</text>
              <view class="course-meta">
                <text v-if="item.startsAt" class="course-date">{{ startLabel(item.startsAt) }}</text>
                <text v-if="item.stock !== null" class="course-seats">余 {{ item.stock }} 席</text>
              </view>
              <view class="course-foot">
                <text v-if="item.priceCents !== null" class="course-price">{{ money(item.priceCents).replace(/\.00$/, '') }}</text>
                <text v-else class="course-free">免费公开课</text>
                <text class="course-cta">立即报名</text>
              </view>
            </view>
          </button>
        </view>
      </view>

      <!-- 分类 3：招生简章与开班公告 -->
      <view v-if="noticeItems.length" class="st-section">
        <view class="st-sec-head">
          <view class="st-sec-left">
            <view class="st-bar teal" />
            <text class="st-sec-title">招生简章与开班公告</text>
          </view>
          <text class="st-sec-hint">{{ noticeItems.length }} 条</text>
        </view>

        <view class="course-list">
          <button v-for="item in noticeItems" :key="item.id" class="notice-card" @tap="openCourse(item)">
            <view class="notice-copy">
              <view class="course-top">
                <text class="course-tag notice">{{ courseTag(item).text }}</text>
                <text class="course-org">{{ item.provider }}</text>
              </view>
              <text class="notice-title">{{ item.title }}</text>
              <text class="notice-desc">{{ item.description }}</text>
            </view>
            <image v-if="coverUrl(item)" class="notice-thumb" :src="coverUrl(item)" mode="aspectFill" lazy-load />
          </button>
        </view>
      </view>

      <view v-if="!totalVisible" class="st-empty">
        <text class="st-empty-title">当前分类暂无课程</text>
        <text class="st-empty-sub">切换其他分类或机构筛选试试</text>
      </view>
    </view>
    <ChannelPublisher id="education-publisher" channel="education" :publishers="publishers" :stage="stage" />
  </view>
</template>

<style scoped>
.stage-page {
  min-height: 100vh;
  padding-bottom: 36px;
  background: #f6f4ee;
  color: #1c2a3e;
}

.st-header {
  padding-bottom: 16px;
  border-radius: 0 0 22px 22px;
  background: linear-gradient(155deg, #1b3154 0%, #243f69 100%);
  color: #f8f5ee;
  box-shadow: 0 10px 24px -14px rgba(20, 38, 68, 0.42);
}
.st-nav {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 12px) 0 14px;
}
.st-back {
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
.st-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #f9f5ec;
  border-left: 1.8px solid #f9f5ec;
  transform: rotate(45deg);
}
.st-nav-title {
  color: #fffdf8;
  font-size: 17px;
  font-weight: 750;
}
.st-pet-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 24px;
  margin: 0 0 0 auto;
  padding: 2px 10px;
  border: 1px solid rgba(246, 217, 146, 0.45);
  border-radius: 999px;
  background: rgba(246, 217, 146, 0.16);
  color: #fae3aa;
  font-size: 11px;
  font-weight: 650;
}
.st-caret {
  font-size: 10px;
}

.st-hero {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 12px 16px 0;
}
.st-step-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.st-step-tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(235, 196, 108, 0.2);
  color: #f7dfa3;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.4px;
}
.st-audience {
  color: rgba(226, 234, 246, 0.86);
  font-size: 11.5px;
}
.st-desc {
  color: rgba(239, 243, 249, 0.92);
  font-size: 12.5px;
  line-height: 1.45;
}

/* 筛选条 */
.st-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 12px;
}
.st-scroll {
  width: 100%;
  white-space: nowrap;
}
.st-chips {
  display: inline-flex;
  gap: 8px;
  padding: 0 16px;
}
.st-chip {
  flex: none;
  margin: 0;
  padding: 6px 13px;
  border: 1px solid #e4decb;
  border-radius: 999px;
  background: #fff;
  color: #546275;
  font-size: 12px;
  font-weight: 650;
}
.st-chip.active {
  border-color: #1c3252;
  background: #1c3252;
  color: #f8f5ee;
}
.org-chip {
  flex: none;
  margin: 0;
  padding: 4px 11px;
  border: 1px solid #e7e2d5;
  border-radius: 8px;
  background: #fbf9f4;
  color: #6b7688;
  font-size: 11px;
  font-weight: 600;
}
.org-chip.active {
  border-color: #b7801f;
  background: #fdf4df;
  color: #93610f;
}

.st-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 60px 20px;
}
.st-state-text {
  color: #7c8798;
  font-size: 13px;
}
.st-state-error {
  color: #b44332;
  font-size: 13px;
}
.st-retry {
  padding: 7px 18px;
  border: 0;
  border-radius: 999px;
  background: #1c3252;
  color: #f8f5ee;
  font-size: 12px;
}

.st-body {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 14px 16px 0;
}
.st-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.st-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
}
.st-sec-left {
  display: flex;
  align-items: center;
  gap: 7px;
}
.st-bar {
  width: 4px;
  height: 15px;
  border-radius: 999px;
}
.st-bar.navy { background: #1c3252; }
.st-bar.gold { background: #d69324; }
.st-bar.teal { background: #1e7a56; }
.st-sec-title {
  color: #1b283a;
  font-size: 15px;
  font-weight: 750;
}
.st-sec-hint {
  color: #8490a1;
  font-size: 11.5px;
}

/* 系统教学课卡片 */
.task-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.task-card {
  display: flex;
  flex-direction: column;
  width: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid #e7e1d2;
  border-radius: 17px;
  background: #fff;
  text-align: left;
  box-shadow: 0 8px 22px -16px rgba(24, 39, 64, 0.24);
}
.task-media {
  position: relative;
  width: 100%;
  height: 140px;
  background: #e9e4d7;
}
.task-img {
  display: block;
  width: 100%;
  height: 100%;
}
.task-img-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32px;
}
.task-dur {
  position: absolute;
  bottom: 10px;
  left: 10px;
  padding: 3px 9px;
  border-radius: 7px;
  background: rgba(18, 32, 54, 0.78);
  color: #f8f5ee;
  font-size: 11px;
  font-weight: 650;
}
.task-badge {
  position: absolute;
  top: 10px;
  right: 10px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 750;
}
.task-badge.ok {
  background: rgba(28, 50, 82, 0.9);
  color: #f8dfa2;
}
.task-badge.done {
  background: rgba(29, 122, 76, 0.92);
  color: #fff;
}
.task-copy {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 13px 14px 14px;
}
.org-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.org-tag {
  padding: 1px 6px;
  border-radius: 4px;
  background: #eef2f8;
  color: #244472;
  font-size: 10px;
  font-weight: 700;
}
.org-name {
  color: #556377;
  font-size: 11.5px;
  font-weight: 650;
}
.task-title {
  color: #1b283a;
  font-size: 15.5px;
  font-weight: 800;
  line-height: 1.38;
}
.task-cert {
  color: #996715;
  font-size: 12px;
  font-weight: 650;
}
.task-steps-line {
  color: #7d8796;
  font-size: 11.5px;
}
.task-prog {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
.task-prog-bar {
  flex: 1;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: #ece8dc;
}
.task-prog-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #274a7a, #d8a336);
}
.task-prog-fill.done {
  background: linear-gradient(90deg, #1d7a4c, #2ea86c);
}
.task-prog-txt {
  color: #1c3252;
  font-size: 11px;
  font-weight: 700;
}
.task-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4px;
  padding-top: 9px;
  border-top: 1px dashed #ece8dd;
}
.task-price {
  color: #b3521e;
  font-size: 18px;
  font-weight: 850;
}
.task-price.free {
  color: #1d7a4c;
  font-size: 13px;
}
.task-cta {
  padding: 5px 12px;
  border-radius: 999px;
  background: #1c3252;
  color: #f8dfa2;
  font-size: 11.5px;
  font-weight: 700;
}

/* 机构面授课 & 招生简章 */
.course-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.course-card {
  display: flex;
  align-items: stretch;
  gap: 12px;
  width: 100%;
  margin: 0;
  padding: 11px;
  border: 1px solid #ece8dc;
  border-radius: 16px;
  background: #fff;
  text-align: left;
}
.course-thumb {
  flex: none;
  width: 96px;
  height: 96px;
  border-radius: 11px;
  background: #e9e4d7;
}
.course-thumb-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
}
.course-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.course-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.course-tag {
  flex: none;
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 700;
}
.course-tag.pet { background: #eaf0f8; color: #1f3c66; }
.course-tag.owner { background: #fbf1d8; color: #8f6012; }
.course-tag.career { background: #e6f4ee; color: #1d6b47; }
.course-tag.notice { background: #f2efe7; color: #6c6454; }
.course-org {
  overflow: hidden;
  color: #7d8796;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.course-title {
  display: -webkit-box;
  overflow: hidden;
  color: #1b283a;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.course-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #8490a1;
  font-size: 11px;
}
.course-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
}
.course-price {
  color: #b3521e;
  font-size: 16px;
  font-weight: 800;
}
.course-free {
  color: #1d7a4c;
  font-size: 12px;
  font-weight: 700;
}
.course-cta {
  padding: 4px 11px;
  border-radius: 999px;
  background: #eaf0f8;
  color: #1c3252;
  font-size: 11px;
  font-weight: 700;
}

.notice-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin: 0;
  padding: 13px;
  border: 1px solid #ece8dc;
  border-radius: 15px;
  background: #fff;
  text-align: left;
}
.notice-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.notice-title {
  color: #1b283a;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.4;
}
.notice-desc {
  display: -webkit-box;
  overflow: hidden;
  color: #6d7889;
  font-size: 12px;
  line-height: 1.48;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.notice-thumb {
  flex: none;
  width: 72px;
  height: 72px;
  border-radius: 10px;
  background: #e9e4d7;
}

.st-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 40px 16px;
  border: 1px dashed #dcd6c7;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.72);
}
.st-empty-title {
  color: #344357;
  font-size: 14px;
  font-weight: 700;
}
.st-empty-sub {
  color: #8892a1;
  font-size: 12px;
}
</style>
