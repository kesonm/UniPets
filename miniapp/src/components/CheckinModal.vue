<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { dailyPoints } from '../../../shared/partners.mjs'
import { setCheckedInToday } from '../lib/companion'
import { api, go, message, productCover, toast, user } from '../lib/client'
import { submitAction } from '../lib/page'
import LoginDialog from './LoginDialog.vue'

interface RewardPreview {
  id: string
  title: string
  provider: string
  points: number
  skuId: string | null
  skuName: string | null
  unitCents: number
}
interface Summary {
  balance: number
  checkedIn: boolean
  checkedDays?: string[]
  items: RewardPreview[]
}

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

const summary = ref<Summary | null>(null)
const checkedSet = ref<Set<string>>(new Set())
const loading = ref(false)
const loadError = ref('')
const loginOpen = ref(false)
const failedThumbs = ref<Record<string, boolean>>({})
const { busy, error: submitError, run } = submitAction()
let seq = 0

function shanghaiNow() {
  return new Date(Date.now() + 8 * 3600_000)
}

function formatDay(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function todayStr() {
  const d = shanghaiNow()
  return formatDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

function localDaysKey(uid: string) {
  return 'petcloud.checkin.days.v1.' + uid
}

function readLocalDays(uid: string): string[] {
  try {
    const raw = uni.getStorageSync(localDaysKey(uid))
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function saveLocalDays(uid: string, days: Set<string>) {
  try {
    uni.setStorageSync(localDaysKey(uid), Array.from(days).slice(-62))
  } catch {}
}

const calendarInfo = computed(() => {
  const d = shanghaiNow()
  const year = d.getUTCFullYear()
  const month = d.getUTCMonth() + 1
  const today = formatDay(year, month, d.getUTCDate())
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: Array<{ key: string; day: number | null; date: string; checked: boolean; isToday: boolean; isFuture: boolean }> = []
  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ key: 'pad-' + i, day: null, date: '', checked: false, isToday: false, isFuture: false })
  }
  let monthCheckedCount = 0
  for (let day = 1; day <= daysInMonth; day++) {
    const date = formatDay(year, month, day)
    const checked = checkedSet.value.has(date)
    if (checked) monthCheckedCount++
    cells.push({
      key: date,
      day,
      date,
      checked,
      isToday: date === today,
      isFuture: date > today,
    })
  }
  return {
    title: `${year}年${month}月`,
    monthCheckedCount,
    cells,
  }
})

async function load() {
  if (!user.value) {
    summary.value = null
    checkedSet.value = new Set()
    loadError.value = ''
    loading.value = false
    return
  }
  const uid = user.value.id
  const current = ++seq
  loading.value = true
  loadError.value = ''
  try {
    const result = await api<Summary>('/h5/catalog/partners/rewards')
    if (current === seq) {
      summary.value = result
      const merged = new Set<string>(readLocalDays(uid))
      if (Array.isArray(result.checkedDays)) {
        for (const day of result.checkedDays) merged.add(day)
      }
      if (result.checkedIn) merged.add(todayStr())
      checkedSet.value = merged
      saveLocalDays(uid, merged)
      setCheckedInToday(Boolean(result.checkedIn))
      failedThumbs.value = {}
    }
  } catch (cause) {
    if (current === seq) loadError.value = message(cause)
  } finally {
    if (current === seq) loading.value = false
  }
}

watch(
  [() => props.open, () => user.value?.id],
  ([visible]) => {
    if (visible) void load()
  },
  { immediate: true },
)

function checkin() {
  if (!user.value) {
    loginOpen.value = true
    return
  }
  return run(async () => {
    await api('/h5/catalog/partners/checkin', 'POST')
    const next = new Set(checkedSet.value)
    next.add(todayStr())
    checkedSet.value = next
    if (user.value?.id) saveLocalDays(user.value.id, next)
    setCheckedInToday(true)
    await load()
    toast('签到成功 +' + dailyPoints + ' 积分')
  })
}

function goRewards() {
  emit('close')
  go('rewards')
}
</script>

<template>
  <view v-if="open" class="checkin-mask" @tap="emit('close')" @touchmove.stop.prevent>
    <view class="checkin-dialog" @tap.stop>
      <view class="dialog-hero">
        <view class="hero-orb orb-a" aria-hidden="true" />
        <view class="hero-orb orb-b" aria-hidden="true" />
        <button class="dialog-close" aria-label="关闭签到弹窗" @tap="emit('close')">✕</button>
        <view class="hero-title-row">
          <text class="hero-title">每日签到领积分</text>
          <text class="hero-kicker">DAILY</text>
        </view>

        <view v-if="user && summary" class="hero-balance-row">
          <view class="hero-balance">
            <text class="balance-label">当前积分</text>
            <text class="balance-num">{{ summary.balance }}</text>
          </view>
          <view :class="['hero-status-pill', { done: summary.checkedIn }]">
            <text class="status-dot" aria-hidden="true">{{ summary.checkedIn ? '✓' : '+' }}</text>
            <text>{{ summary.checkedIn ? '今日已领 ' + dailyPoints + ' 分' : '今日可领 +' + dailyPoints }}</text>
          </view>
        </view>
        <text v-else class="hero-sub">坚持签到攒积分，精选好物免费兑</text>
      </view>

      <view class="dialog-body">
        <template v-if="!user">
          <view class="guest-box">
            <text class="guest-icon" aria-hidden="true">🐾</text>
            <text class="guest-title">登录后开启每日签到</text>
            <text class="guest-sub">每天签到可领 {{ dailyPoints }} 积分，可用于兑换商城精选好物</text>
          </view>
          <button class="checkin-cta" hover-class="cta-pressed" @tap="loginOpen = true">立即登录签到</button>
        </template>

        <template v-else-if="loading && !summary">
          <view class="state-box">
            <text class="state-text">正在读取签到状态…</text>
          </view>
        </template>

        <template v-else-if="loadError && !summary">
          <view class="state-box">
            <text class="state-error">{{ loadError }}</text>
            <button class="retry-pill" @tap="load">重新加载</button>
          </view>
        </template>

        <template v-else-if="summary">
          <text v-if="submitError" class="submit-error">{{ submitError }}</text>

          <!-- 本月签到日历 -->
          <view class="cal-box">
            <view class="cal-head">
              <text class="cal-month">{{ calendarInfo.title }}</text>
              <text class="cal-stat">本月已签 {{ calendarInfo.monthCheckedCount }} 天</text>
            </view>
            <view class="cal-weekdays">
              <text v-for="w in WEEKDAYS" :key="w" class="cal-weekday">{{ w }}</text>
            </view>
            <view class="cal-grid">
              <view
                v-for="cell in calendarInfo.cells"
                :key="cell.key"
                :class="[
                  'cal-day',
                  {
                    empty: cell.day === null,
                    checked: cell.checked,
                    today: cell.isToday && !cell.checked,
                    future: cell.isFuture && !cell.checked,
                  },
                ]"
              >
                <template v-if="cell.day !== null">
                  <text class="cal-num">{{ cell.day }}</text>
                  <text v-if="cell.checked" class="cal-check" aria-hidden="true">✓</text>
                </template>
              </view>
            </view>
          </view>

          <button
            v-if="!summary.checkedIn"
            class="checkin-cta"
            hover-class="cta-pressed"
            :loading="busy"
            :disabled="busy"
            @tap="checkin"
          >
            立即签到 · 领 +{{ dailyPoints }} 积分
          </button>

          <view v-if="summary.items.length" class="preview-block">
            <view class="preview-head">
              <text class="preview-title">积分热门可兑</text>
              <text class="preview-count">共 {{ summary.items.length }} 款</text>
            </view>
            <view class="preview-list">
              <view
                v-for="item in summary.items.slice(0, 2)"
                :key="item.id + ':' + (item.skuId || '')"
                class="preview-item"
                @tap="goRewards"
              >
                <image
                  v-if="!failedThumbs[item.id]"
                  class="preview-thumb"
                  :src="productCover(item.id)"
                  mode="aspectFill"
                  @error="failedThumbs[item.id] = true"
                />
                <view v-else class="preview-thumb preview-fallback">🎁</view>
                <view class="preview-info">
                  <text class="preview-name">{{ item.title }}</text>
                  <text class="preview-pts">{{ item.points }} 积分</text>
                </view>
                <text class="preview-go">兑换 ›</text>
              </view>
            </view>
          </view>

          <button
            :class="summary.checkedIn ? 'mall-primary' : 'mall-text-link'"
            hover-class="cta-pressed"
            @tap="goRewards"
          >
            <text>{{ summary.checkedIn ? '去积分商城兑换好礼' : '进入积分商城查看好礼' }}</text>
            <text class="mall-arrow" aria-hidden="true">›</text>
          </button>
        </template>
      </view>
    </view>

    <LoginDialog v-if="loginOpen" @close="loginOpen = false" />
  </view>
</template>

<style scoped>
.checkin-mask {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(18, 28, 22, 0.56);
  backdrop-filter: blur(4px);
  box-sizing: border-box;
}

.checkin-dialog {
  width: 100%;
  max-width: 332px;
  overflow: hidden;
  border-radius: 24px;
  background: #f6f3eb;
  box-shadow: 0 24px 48px -18px rgba(12, 24, 17, 0.52);
  animation: modalPop 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes modalPop {
  0% {
    opacity: 0;
    transform: translateY(14px) scale(0.94);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.dialog-hero {
  position: relative;
  overflow: hidden;
  padding: 16px 18px 15px;
  background: linear-gradient(135deg, #1b382c 0%, #2a5341 60%, #1d3c2f 100%);
  color: #fffaf0;
}
.hero-orb {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
}
.orb-a {
  top: -36px;
  right: -24px;
  width: 120px;
  height: 120px;
  background: radial-gradient(circle, rgba(246, 212, 138, 0.28) 0%, rgba(246, 212, 138, 0) 70%);
}
.orb-b {
  bottom: -44px;
  left: -28px;
  width: 110px;
  height: 110px;
  background: radial-gradient(circle, rgba(140, 206, 152, 0.22) 0%, rgba(140, 206, 152, 0) 70%);
}

.dialog-close {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.14);
  color: rgba(255, 250, 240, 0.88);
  font-size: 13px;
  line-height: 1;
}
.dialog-close::after { border: 0; }

.hero-title-row {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 30px;
}
.hero-kicker {
  display: inline-block;
  padding: 1px 7px;
  border: 1px solid rgba(247, 217, 152, 0.42);
  border-radius: 999px;
  background: rgba(247, 217, 152, 0.14);
  color: #f8dfa0;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.6px;
}
.hero-title {
  font-size: 18px;
  font-weight: 850;
  letter-spacing: -0.2px;
  line-height: 1.25;
}
.hero-sub {
  position: relative;
  z-index: 2;
  display: block;
  margin-top: 5px;
  color: rgba(235, 243, 228, 0.8);
  font-size: 11.5px;
}

.hero-balance-row {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 11px;
  padding: 9px 12px;
  border: 1px solid rgba(247, 217, 152, 0.22);
  border-radius: 14px;
  background: rgba(14, 30, 22, 0.34);
}
.hero-balance {
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.balance-label {
  color: rgba(235, 243, 228, 0.78);
  font-size: 11.5px;
}
.balance-num {
  color: #fae0a2;
  font-size: 24px;
  font-weight: 850;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}
.hero-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(248, 223, 156, 0.18);
  border: 1px solid rgba(248, 223, 156, 0.34);
  color: #fae0a2;
  font-size: 11px;
  font-weight: 750;
}
.hero-status-pill.done {
  background: rgba(132, 218, 162, 0.18);
  border-color: rgba(132, 218, 162, 0.36);
  color: #b4f2c8;
}
.status-dot {
  font-size: 10px;
  font-weight: 900;
}

.dialog-body {
  display: flex;
  flex-direction: column;
  gap: 11px;
  max-height: 62vh;
  overflow-y: auto;
  padding: 13px 14px 15px;
}

/* 本月签到日历 */
.cal-box {
  padding: 11px 10px 12px;
  border: 1px solid #ece7da;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 8px 20px -16px rgba(32, 54, 38, 0.22);
}
.cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  padding: 0 3px;
}
.cal-month {
  color: #1f3226;
  font-size: 13.5px;
  font-weight: 800;
}
.cal-stat {
  padding: 2px 9px;
  border-radius: 999px;
  background: #e6f4ea;
  color: #1f6b45;
  font-size: 10.5px;
  font-weight: 750;
}
.cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  margin-bottom: 5px;
}
.cal-weekday {
  color: #8b9386;
  font-size: 10px;
  font-weight: 650;
  text-align: center;
}
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
}
.cal-day {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  border-radius: 10px;
  color: #3a463d;
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.cal-day.empty {
  visibility: hidden;
}
.cal-day.future {
  color: #adb5a9;
  font-weight: 500;
}
.cal-day.today {
  border: 1.5px solid #d99b26;
  background: #fff6df;
  color: #8e540d;
  font-weight: 800;
}
.cal-day.checked {
  background: linear-gradient(145deg, #2f8559 0%, #226644 100%);
  color: #ffffff;
  font-weight: 800;
  box-shadow: 0 4px 10px -5px rgba(24, 96, 58, 0.58);
}
.cal-num {
  line-height: 1;
}
.cal-check {
  position: absolute;
  top: 2px;
  right: 3px;
  font-size: 8.5px;
  font-weight: 900;
  line-height: 1;
  color: #c8ffe0;
}

.guest-box, .state-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 8px;
  text-align: center;
}
.guest-icon { font-size: 30px; line-height: 1; }
.guest-title { color: #223227; font-size: 15px; font-weight: 750; }
.guest-sub, .state-text { color: #757d70; font-size: 12px; line-height: 1.5; }
.state-error, .submit-error {
  padding: 8px 10px;
  border-radius: 10px;
  background: #fdf0ec;
  color: #a63d28;
  font-size: 12px;
  text-align: center;
}
.retry-pill {
  margin-top: 4px;
  padding: 5px 16px;
  border: 0;
  border-radius: 999px;
  background: #274e3c;
  color: #fffdf6;
  font-size: 12px;
}
.retry-pill::after { border: 0; }

.checkin-cta {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 44px;
  margin: 0;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #f8e0a2 0%, #e1b55d 100%);
  color: #2c2411;
  font-size: 14.5px;
  font-weight: 800;
  box-shadow: 0 10px 20px -12px rgba(176, 122, 24, 0.65);
}
.checkin-cta::after { border: 0; }
.checkin-cta.done {
  background: #e9f1e5;
  color: #3f6347;
  box-shadow: none;
}

.preview-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 2px;
}
.preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.preview-title { color: #28372c; font-size: 12.5px; font-weight: 750; }
.preview-count { color: #848b7e; font-size: 11px; }

.preview-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.preview-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border: 1px solid #ede8dc;
  border-radius: 13px;
  background: #faf8f2;
}
.preview-thumb {
  width: 38px;
  height: 38px;
  flex: none;
  border-radius: 9px;
  background: #eeeae0;
}
.preview-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
}
.preview-info {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.preview-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #233228;
  font-size: 12px;
  font-weight: 700;
}
.preview-pts {
  color: #b4531b;
  font-size: 11.5px;
  font-weight: 800;
}
.preview-go {
  flex: none;
  padding: 3px 8px;
  border-radius: 999px;
  background: #edf4e9;
  color: #2c543e;
  font-size: 10.5px;
  font-weight: 700;
}

.mall-primary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  height: 42px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #2b5842 0%, #1d4030 100%);
  color: #fffdf6;
  font-size: 13.5px;
  font-weight: 750;
  box-shadow: 0 10px 20px -12px rgba(22, 54, 38, 0.65);
}
.mall-primary::after { border: 0; }
.mall-text-link {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 100%;
  height: 30px;
  margin: -2px 0 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: #4f6c58;
  font-size: 12px;
  font-weight: 650;
}
.mall-text-link::after { border: 0; }
.mall-arrow { font-size: 14px; line-height: 1; }

.cta-pressed {
  opacity: 0.82;
  transform: scale(0.98);
}
</style>
