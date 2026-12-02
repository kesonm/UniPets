<script setup lang="ts">
import { computed } from 'vue'
import { type Listing } from '../../../src/h5/business'
import { money } from '../lib/cart'
import { go } from '../lib/client'
import { institutionImage } from '../lib/institutions'
import BrowseLocation from './BrowseLocation.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{
  items: Listing[]
  category: string
  loading: boolean
  error: string
}>()

const emit = defineEmits<{
  'update:category': [value: string]
  'location-change': []
}>()

const isPetTrack = computed(() => props.category === 'training')
const isHumanTrack = computed(() => props.category === 'online' || props.category === 'vocational')

function open(item: Listing) {
  go('directory', { module: 'education', id: item.id })
}

function cover(item: Listing) {
  return item.institutionImageCount ? institutionImage(item.id, 1) : ''
}

function startLabel(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(Date.parse(iso) + 8 * 3600_000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日开课`
}

function tagInfo(item: Listing) {
  if (item.institutionContent === 'petClass') return { text: '宠物训练课', cls: 'pet' }
  if (item.institutionContent === 'admission') return { text: '校园招生', cls: 'notice' }
  if (item.institutionContent === 'ownerClass' || item.category === 'online') return { text: '宠主课堂', cls: 'owner' }
  if (item.institutionContent === 'careerClass') return { text: '职业考证', cls: 'career' }
  if (item.institutionContent === 'classNotice') return { text: '开班公告', cls: 'notice' }
  return { text: '教育课程', cls: 'owner' }
}
</script>

<template>
  <view class="edu-wrap">
    <view class="edu-tracks">
      <button
        class="edu-track edu-track-pet"
        :class="{ active: isPetTrack }"
        @tap="emit('update:category', isPetTrack ? '' : 'training')"
      >
        <text class="edu-track-pill">宠物学校</text>
        <text class="edu-track-title">毛孩子上学</text>
        <text class="edu-track-sub">行为训练 · 社会化 · 校区招生</text>
      </button>
      <button
        class="edu-track edu-track-human"
        :class="{ active: isHumanTrack }"
        @tap="emit('update:category', isHumanTrack ? '' : 'vocational')"
      >
        <text class="edu-track-pill human">培训机构</text>
        <text class="edu-track-title">宠主与职业进阶</text>
        <text class="edu-track-sub">主人课堂 · 美容训导考证 · 开班</text>
      </button>
    </view>

    <view class="edu-bar">
      <view class="edu-chips">
        <button class="edu-chip" :class="{ active: !category }" @tap="emit('update:category', '')">全部</button>
        <button class="edu-chip" :class="{ active: category === 'training' }" @tap="emit('update:category', 'training')">宠物训练</button>
        <button class="edu-chip" :class="{ active: category === 'online' }" @tap="emit('update:category', 'online')">宠主课堂</button>
        <button class="edu-chip" :class="{ active: category === 'vocational' }" @tap="emit('update:category', 'vocational')">职业培训</button>
      </view>
      <BrowseLocation placeholder="全国" @change="emit('location-change')" />
    </view>

    <template v-if="!loading && !error">
      <view v-if="items.length" class="edu-list">
        <template v-for="item in items" :key="item.id">
          <!-- 可报名课程：课程表横卡 -->
          <button v-if="item.kind === 'enrollment'" class="course-card" @tap="open(item)">
            <image v-if="cover(item)" class="course-cover" :src="cover(item)" mode="aspectFill" lazy-load />
            <view v-else class="course-cover course-cover-empty"><UiIcon name="entry-education" :size="26" /></view>
            <view class="course-body">
              <view class="course-head">
                <text class="course-tag" :class="tagInfo(item).cls">{{ tagInfo(item).text }}</text>
                <text class="course-org">{{ item.provider }}</text>
              </view>
              <text class="course-title">{{ item.title }}</text>
              <view class="course-schedule">
                <text v-if="item.startsAt" class="schedule-date">{{ startLabel(item.startsAt) }}</text>
                <text v-if="item.stock !== null" class="schedule-seats">剩 {{ item.stock }} 席</text>
              </view>
              <view class="course-foot">
                <text v-if="item.priceCents !== null" class="course-price">{{ money(item.priceCents) }}</text>
                <text v-else class="course-free">免费公开课</text>
                <text class="course-cta">立即报名</text>
              </view>
            </view>
          </button>

          <!-- 招生简章 / 开班公告：学院公告条 -->
          <button v-else class="notice-card" @tap="open(item)">
            <view class="notice-stripe" :class="item.category === 'training' ? 'amber' : 'indigo'" />
            <view class="notice-body">
              <view class="notice-head">
                <text class="course-tag" :class="tagInfo(item).cls">{{ tagInfo(item).text }}</text>
                <text class="course-org">{{ item.provider }}</text>
              </view>
              <text class="notice-title">{{ item.title }}</text>
              <text class="notice-desc">{{ item.description }}</text>
            </view>
            <image v-if="cover(item)" class="notice-thumb" :src="cover(item)" mode="aspectFill" lazy-load />
          </button>
        </template>
      </view>
      <view v-else class="card empty-card">当前分类暂无课程或招生信息</view>
    </template>
  </view>
</template>

<style scoped>
.edu-wrap {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.edu-tracks {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}
.edu-track {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
  margin: 0;
  padding: 13px 12px;
  border-radius: 16px;
  text-align: left;
  line-height: 1.3;
}
.edu-track-pet {
  border: 1px solid var(--accent-edge);
  background: linear-gradient(145deg, var(--accent-wash) 0%, var(--accent-soft) 100%);
}
.edu-track-human {
  border: 1px solid #d4dff4;
  background: linear-gradient(145deg, #f8faff 0%, #e4edfc 100%);
}
.edu-track.active {
  box-shadow: 0 4px 12px rgba(59, 89, 152, 0.16);
}
.edu-track-pet.active {
  border-color: var(--accent-strong);
}
.edu-track-human.active {
  border-color: #3c65b8;
}
.edu-track-pill {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 700;
}
.edu-track-pill.human {
  color: #2f559e;
}
.edu-track-title {
  margin-top: 2px;
  color: #26221b;
  font-size: 15px;
  font-weight: 800;
}
.edu-track-sub {
  color: #6b6457;
  font-size: 10px;
  line-height: 1.4;
}
.edu-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.edu-chips {
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  overflow-x: auto;
}
.edu-chip {
  flex: none;
  min-height: 28px;
  margin: 0;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #fff;
  color: #615b4f;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
}
.edu-chip.active {
  border-color: #32549c;
  background: #32549c;
  color: #fff;
}
.edu-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.course-card {
  display: flex;
  align-items: stretch;
  gap: 11px;
  width: 100%;
  margin: 0;
  padding: 11px 12px;
  border: 1px solid var(--border);
  border-radius: 15px;
  background: var(--paper);
  text-align: left;
}
.course-cover {
  flex: none;
  width: 98px;
  height: 98px;
  border-radius: 12px;
  background: var(--accent-soft);
}
.course-cover-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.course-body {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.course-head, .notice-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.course-tag {
  flex: none;
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 700;
}
.course-tag.pet { background: var(--accent-soft); color: var(--accent-ink); }
.course-tag.owner { background: #e5effd; color: #2b549c; }
.course-tag.career { background: #ebe6fa; color: #543e92; }
.course-tag.notice { background: var(--accent-wash); color: #675e4c; }
.course-org {
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.course-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.35;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.course-schedule {
  display: flex;
  align-items: center;
  gap: 8px;
}
.schedule-date {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 650;
}
.schedule-seats {
  color: #6b6557;
  font-size: 11px;
}
.course-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: auto;
}
.course-price {
  color: #8c590a;
  font-size: 15px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.course-free {
  color: #2f6d50;
  font-size: 12px;
  font-weight: 700;
}
.course-cta {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 11px;
  font-weight: 750;
}
.notice-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 12px 12px 12px 10px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--paper);
  text-align: left;
}
.notice-stripe {
  flex: none;
  width: 4px;
  align-self: stretch;
  border-radius: 999px;
}
.notice-stripe.amber { background: #e6b437; }
.notice-stripe.indigo { background: #4a70ba; }
.notice-body {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.notice-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.35;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.notice-desc {
  display: -webkit-box;
  overflow: hidden;
  color: #777063;
  font-size: 12px;
  line-height: 1.45;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.notice-thumb {
  flex: none;
  width: 78px;
  height: 78px;
  border-radius: 10px;
  background: var(--accent-wash);
}
</style>
