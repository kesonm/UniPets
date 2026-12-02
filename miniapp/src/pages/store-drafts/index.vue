<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { StoreDraftCounts, StoreDraftKind, StoreDraftSummary } from '../../../../src/h5/types'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import UiIcon from '../../components/UiIcon.vue'
import { confirm, toast, user } from '../../lib/client'
import {
  deleteStoreDraft,
  draftKindMeta,
  draftKindOrder,
  emptyDraftCounts,
  formatDraftTime,
  listStoreDrafts,
  openDraftEditor,
} from '../../lib/drafts'
import { pageLoad, submitAction } from '../../lib/page'

type FilterKind = 'all' | StoreDraftKind

const storeId = ref('')
const activeKind = ref<FilterKind>('all')
const items = ref<StoreDraftSummary[]>([])
const counts = ref<StoreDraftCounts>(emptyDraftCounts())

const filterTabs = computed(() => [
  { id: 'all' as FilterKind, label: '全部', count: counts.value.all },
  ...draftKindOrder.map(kind => ({
    id: kind as FilterKind,
    label: draftKindMeta[kind].shortLabel,
    count: counts.value[kind],
  })),
])

onLoad(options => {
  storeId.value = options?.storeId || ''
  if (
    options?.kind === 'product' ||
    options?.kind === 'service' ||
    options?.kind === 'job' ||
    options?.kind === 'post' ||
    options?.kind === 'story'
  ) {
    activeKind.value = options.kind
  }
})

async function fetchDrafts() {
  if (!user.value || !storeId.value) return
  const result = await listStoreDrafts(storeId.value, activeKind.value === 'all' ? undefined : activeKind.value)
  items.value = result.items
  counts.value = result.counts
}

const { loading, error, refresh } = pageLoad(
  async () => {
    if (!user.value) return
    if (!storeId.value) throw new Error('请从门店主页打开草稿箱')
    await fetchDrafts()
  },
  () => {
    items.value = []
    counts.value = emptyDraftCounts()
  },
)

const { run, busy } = submitAction()

function selectKind(kind: FilterKind) {
  if (activeKind.value === kind) return
  activeKind.value = kind
  void refresh()
}

function removeDraft(draft: StoreDraftSummary) {
  void run(async () => {
    const ok = await confirm('删除草稿', `确认删除「${draft.title || '未命名草稿'}」？`)
    if (!ok) return
    await deleteStoreDraft(draft.id)
    toast('草稿已删除')
    await fetchDrafts()
  })
}
</script>

<template>
  <view class="screen drafts-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <scroll-view class="draft-filter-scroll" scroll-x :show-scrollbar="false">
        <view class="draft-filter-row" role="tablist" aria-label="草稿分类筛选">
          <button
            v-for="tab in filterTabs"
            :key="tab.id"
            :id="'draft-filter-' + tab.id"
            :class="['draft-filter-pill', { active: activeKind === tab.id }]"
            @tap="selectKind(tab.id)"
          >
            <text>{{ tab.label }}</text>
            <text v-if="tab.count > 0" class="pill-count">{{ tab.count }}</text>
          </button>
        </view>
      </scroll-view>

      <LoadState :loading="loading && !items.length" :error="error" @retry="refresh" />

      <view v-if="items.length" class="draft-list">
        <view
          v-for="draft in items"
          :key="draft.id"
          class="card draft-card"
          @tap="openDraftEditor(draft)"
        >
          <view class="draft-card-top">
            <view :class="['draft-kind-badge', draftKindMeta[draft.kind].tone]">
              <UiIcon :name="draftKindMeta[draft.kind].icon" :size="12" />
              <text>{{ draftKindMeta[draft.kind].label }}</text>
            </view>
            <text class="draft-time">{{ formatDraftTime(draft.updatedAt) }}</text>
          </view>

          <text class="draft-title">{{ draft.title || '未命名草稿' }}</text>
          <text v-if="draft.excerpt" class="draft-excerpt">{{ draft.excerpt }}</text>

          <view class="draft-card-foot">
            <view class="draft-meta-left">
              <text v-if="draft.imageCount > 0" class="draft-img-tag">含 {{ draft.imageCount }} 张配图</text>
              <text v-else class="draft-img-tag muted">纯文字草稿</text>
            </view>
            <view class="draft-card-actions">
              <button
                class="draft-delete-btn"
                :disabled="busy"
                @tap.stop="removeDraft(draft)"
              >
                删除
              </button>
              <button
                class="draft-resume-btn"
                :disabled="busy"
                @tap.stop="openDraftEditor(draft)"
              >
                继续编辑
              </button>
            </view>
          </view>
        </view>
      </view>

      <view v-else-if="!loading && !error" class="card draft-empty">
        <view class="draft-empty-icon"><UiIcon name="account-published-white" :size="26" /></view>
        <text class="draft-empty-title">
          {{ activeKind === 'all' ? '草稿箱还是空的' : `暂无${draftKindMeta[activeKind].label}` }}
        </text>
        <text class="sub">发布商品、服务帖、招聘、动态或宠物创作时，随时可先存到云端草稿箱</text>
      </view>
    </template>
  </view>
</template>

<style scoped>
.drafts-page {
  padding-top: 10px;
  padding-bottom: calc(28px + env(safe-area-inset-bottom, 0px));
}
.draft-filter-scroll {
  width: 100%;
  margin-bottom: 12px;
  white-space: nowrap;
}
.draft-filter-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
}
.draft-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 0 13px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #5c564b;
  font-size: 13px;
  font-weight: 700;
}
.draft-filter-pill.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.pill-count {
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(38, 51, 36, 0.08);
  font-size: 11px;
  font-weight: 750;
}

.draft-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.draft-card {
  margin: 0;
  padding: 13px 14px;
}
.draft-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.draft-kind-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 750;
}
.draft-kind-badge.gold { background: var(--accent-soft); color: var(--accent-ink); }
.draft-kind-badge.cyan { background: #e3f5f3; color: #1f645e; }
.draft-kind-badge.violet { background: #f0e8ff; color: #5b3a99; }
.draft-kind-badge.pink { background: #fde9f0; color: #9c385b; }
.draft-kind-badge.blue { background: #e7efff; color: #2b549c; }
.draft-time {
  color: #8c8577;
  font-size: 11px;
}
.draft-title {
  display: block;
  color: var(--ink);
  font-size: 16px;
  font-weight: 800;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.draft-excerpt {
  display: -webkit-box;
  margin-top: 5px;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.45;
}
.draft-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}
.draft-img-tag {
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
}
.draft-img-tag.muted {
  color: #9a9385;
  font-weight: 500;
}
.draft-card-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.draft-delete-btn {
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #7c7568;
  font-size: 12px;
  font-weight: 700;
}
.draft-resume-btn {
  min-height: 32px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 12px;
  font-weight: 800;
}

.draft-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 40px 20px;
  text-align: center;
}
.draft-empty-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: var(--accent-edge);
}
.draft-empty-title {
  color: var(--ink);
  font-size: 15px;
  font-weight: 800;
}
</style>
