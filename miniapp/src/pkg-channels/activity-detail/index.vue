<script setup lang="ts">
import ContentReport from '../../components/ContentReport.vue'
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref, watch } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import type { Pet } from '../../../../src/lib/types'
import {
  activityImage,
  activityStatusLabels,
  allowedSpeciesLabels,
  cancelActivitySignup,
  deleteActivity,
  formatActivityDeadline,
  formatActivityFee,
  formatActivityRange,
  getActivity,
  listActivitySignups,
  performanceLabels,
  petPolicyLabels,
  signupActivity,
  type ActivityRosterItem,
  type OfflineActivity,
} from '../../lib/activities'
import { confirm, go, message, toast, user } from '../../lib/client'
import { pageLoad } from '../../lib/page'
import { listPets } from '../../lib/pets'
import { useMenuLayout } from '../../lib/tab-page'
import LoginDialog from '../../components/LoginDialog.vue'

const phoneKey = (id: string) => 'petcloud.activity.contactPhone.' + id
const layout = useMenuLayout()
const activityId = ref('')
const activity = ref<OfflineActivity | null>(null)
const paymentUnavailable = computed(() => !!activity.value?.priceCents && activity.value.canPayOnline === false)
const pets = ref<Pet[]>([])
const roster = ref<ActivityRosterItem[]>([])
const showRoster = ref(false)
const loadingRoster = ref(false)

const loginDialog = ref(false)
const signupSheet = ref(false)
const selectedPetId = ref('')
const contactPhone = ref('')
const attendeeCount = ref(1)
const note = ref('')
const role = ref<'contestant'|'spectator'>('spectator')
const effectivePetPolicy = computed(() => activity.value?.performanceType
  ? (role.value === 'contestant' ? 'required' : 'none')
  : activity.value?.petPolicy)
const submitting = ref(false)

onLoad(o => {
  activityId.value = o?.id || ''
})
watch(() => user.value?.id, id => {
  contactPhone.value = ''
  note.value = ''
  role.value = 'spectator'
  attendeeCount.value = 1
  selectedPetId.value = ''
  pets.value = []
  roster.value = []
  showRoster.value = false
  activity.value = null
  try {
    uni.removeStorageSync('petcloud.activity.contactPhone')
    const cached = id && uni.getStorageSync(phoneKey(id))
    if (typeof cached === 'string') contactPhone.value = cached
  } catch {}
}, {immediate: true})

const photos = computed(() =>
  Array.from({ length: activity.value?.imageCount || 0 }, (_, i) => activityImage(activity.value!.id, i + 1)),
)

function petAllowed(pet: Pet) {
  const sp = activity.value?.allowedSpecies || 'all'
  if (sp === 'all') return true
  return pet.species === sp
}

const eligiblePets = computed(() => pets.value.filter(petAllowed))

const { loading, error, refresh } = pageLoad(async () => {
  if (!activityId.value) throw new Error('活动不存在')
  const owner = user.value?.id
  const [actRes, loadedPets] = await Promise.all([
    getActivity(activityId.value),
    user.value ? listPets().catch(() => [] as Pet[]) : Promise.resolve([] as Pet[]),
  ])
  if (owner !== user.value?.id) return
  activity.value = actRes.activity
  pets.value = loadedPets
  if (actRes.activity.mySignup?.contactPhone) {
    contactPhone.value = actRes.activity.mySignup.contactPhone
  }
  const firstEligible = loadedPets.find(petAllowed)
  if (firstEligible && (!selectedPetId.value || !loadedPets.some(p => p.id === selectedPetId.value && petAllowed(p)))) {
    selectedPetId.value = firstEligible.id
  } else if (!firstEligible) {
    selectedPetId.value = ''
  }
  if (actRes.activity.isPublisher && showRoster.value) {
    void fetchRoster()
  }
}, () => {
  loginDialog.value = false
  signupSheet.value = false
})

async function fetchRoster() {
  if (!activity.value?.isPublisher || loadingRoster.value) return
  loadingRoster.value = true
  try {
    const res = await listActivitySignups(activity.value.id)
    roster.value = res.signups
  } catch (e) {
    toast(message(e))
  } finally {
    loadingRoster.value = false
  }
}

function toggleRoster() {
  showRoster.value = !showRoster.value
  if (showRoster.value) void fetchRoster()
}

function back() {
  uni.navigateBack({ fail: () => go('activities') })
}

function previewPhoto(current: string) {
  if (photos.value.length) uni.previewImage({ current, urls: photos.value })
}

function openMap() {
  const c = activity.value?.coordinates
  if (!c) return
  uni.openLocation({
    latitude: c.latitude,
    longitude: c.longitude,
    name: activity.value?.title || '活动场地',
    address: activity.value?.venue || '',
  })
}

function callPhone(phone?: string) {
  if (phone) uni.makePhoneCall({ phoneNumber: phone })
}

function copyCode(code: string) {
  uni.setClipboardData({ data: code })
}

function openSignupSheet() {
  if (!activity.value || paymentUnavailable.value) return
  if (!user.value) {
    loginDialog.value = true
    return
  }
  if (activity.value.status !== 'open') {
    toast(activityStatusLabels[activity.value.status])
    return
  }
  signupSheet.value = true
}

function adjustAttendees(delta: number) {
  const next = attendeeCount.value + delta
  if (next >= 1 && next <= 10) attendeeCount.value = next
}

async function submitSignup() {
  if (!activity.value || submitting.value) return
  const phone = contactPhone.value.trim()
  if (phone.length < 6) {
    toast('请填写有效的到场联系电话')
    return
  }
  if (effectivePetPolicy.value === 'required' && !selectedPetId.value) {
    toast('本场活动需携宠参加，请先选择宠物档案')
    return
  }
  const owner = user.value?.id
  if (!owner) return openSignupSheet()
  submitting.value = true
  try {
    const res = await signupActivity(activity.value.id, activity.value.priceCents, {
      participantRole: activity.value.performanceType ? role.value : undefined,
      petId: effectivePetPolicy.value === 'none' ? null : selectedPetId.value || null,
      contactPhone: phone,
      attendeeCount: attendeeCount.value,
      note: note.value.trim(),
    })
    if (user.value?.id !== owner) return
    try {
      uni.setStorageSync(phoneKey(owner), phone)
    } catch {}
    signupSheet.value = false
    note.value = ''
    toast(`报名成功！入场码 ${res.checkinCode}`)
    await refresh()
  } catch (e) {
    toast(message(e))
  } finally {
    submitting.value = false
  }
}

async function onCancelSignup() {
  if (!activity.value) return
  if (!(await confirm('取消报名', '确认取消这场线下活动的报名？名额将释放给其他宠友。'))) return
  try {
    const { refund } = await cancelActivitySignup(activity.value.id)
    toast(refund ? '已取消，已申请原路退款' : '已取消报名')
    await refresh()
  } catch (e) {
    toast(message(e))
  }
}

async function onDeleteActivity() {
  if (!activity.value) return
  if (!(await confirm('删除活动', '确定删除这场线下活动？删除后不可恢复。'))) return
  try {
    await deleteActivity(activity.value.id)
    toast('活动已删除')
    back()
  } catch (e) {
    toast(message(e))
  }
}

function speciesText(sp: string) {
  if (sp === 'dog') return '狗狗'
  if (sp === 'cat') return '猫咪'
  return '宠物'
}

const canShareDetail = computed(() => !loading.value && !error.value && !signupSheet.value && !loginDialog.value && !!activity.value?.id)
const share = publicShare(
  'activity-detail',
  () => ({
    title: activity.value?.title || '线下活动',
    params: { id: activity.value?.id },
    imageUrl: photos.value[0],
  }),
  { timeline: canShareDetail },
)
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="ad-page" :class="{ 'has-footer': activity && !activity.mySignup }" :style="layout">
    <view class="ad-topbar">
      <button class="ad-back" aria-label="返回" @tap="back">
        <view class="ad-chevron" />
      </button>
      <text class="ad-topbar-title">{{ activity?.performanceType ? performanceLabels[activity.performanceType] + '详情' : '线下活动详情' }}</text>
    </view>
    <TimelineShare v-if="canShareDetail" />


    <view v-if="loading" class="ad-state"><text class="ad-state-text">正在加载活动详情…</text></view>
    <view v-else-if="error" class="ad-state">
      <text class="ad-state-error">{{ error }}</text>
      <button class="ad-retry" @tap="refresh">重试</button>
    </view>

    <view v-else-if="activity" class="ad-body">
      <!-- 1. 封面轮播 + 基本信息 -->
      <view class="ad-hero">
        <swiper v-if="photos.length" class="ad-swiper" :indicator-dots="photos.length > 1" circular>
          <swiper-item v-for="url in photos" :key="url">
            <image class="ad-cover" :src="url" mode="aspectFill" @tap="previewPhoto(url)" />
          </swiper-item>
        </swiper>

        <view class="ad-hero-copy">
          <view class="ad-badges">
            <text v-if="activity.performanceType" class="ad-perf">{{ performanceLabels[activity.performanceType] }}</text>
            <text class="ad-status" :class="activity.status">{{ activityStatusLabels[activity.status] }}</text>
            <text class="ad-policy">{{ activity.performanceType ? '参赛须携宠，观众不携宠' : petPolicyLabels[activity.petPolicy] }}</text>
            <text v-if="activity.petPolicy !== 'none'" class="ad-species">{{ allowedSpeciesLabels[activity.allowedSpecies] }}</text>
          </view>

          <text class="ad-title">{{ activity.title }}</text>

          <button class="ad-org-row" @tap="activity.storeId ? go('storefront', { id: activity.storeId }) : activity.qualificationId && go('qualification', { id: activity.qualificationId })">
            <text class="ad-org-tag">主办门店</text>
            <text class="ad-org-name">{{ activity.provider }}</text>
            <text class="ad-org-more">查看主页 ›</text>
          </button>

          <view class="ad-info-box">
            <view class="ad-info-row">
              <text class="ad-info-k">活动时间</text>
              <text class="ad-info-v">{{ formatActivityRange(activity.startsAt, activity.endsAt) }}</text>
            </view>
            <view class="ad-info-row">
              <text class="ad-info-k">报名截止</text>
              <text class="ad-info-v">{{ formatActivityDeadline(activity.signupDeadline) }}</text>
            </view>
            <view class="ad-info-row" @tap="openMap">
              <text class="ad-info-k">活动场地</text>
              <text class="ad-info-v" :class="{ link: !!activity.coordinates }">
                {{ activity.cityName ? activity.cityName + ' · ' : '' }}{{ activity.venue }}
                <template v-if="activity.coordinates">（导航 ›）</template>
              </text>
            </view>
            <view class="ad-info-row">
              <text class="ad-info-k">活动费用</text>
              <text class="ad-info-v price">{{ formatActivityFee(activity.priceCents) }}</text>
            </view>
            <view class="ad-info-row">
              <text class="ad-info-k">名额情况</text>
              <text class="ad-info-v">已报名 {{ activity.signupCount }} / {{ activity.capacity }} 组（余 {{ activity.remainingSeats }} 席）</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 2. 已报名电子入场凭证卡 -->
      <view v-if="activity.mySignup" class="ticket-card">
        <view class="ticket-head">
          <view>
            <text class="ticket-kicker">已报名 · 电子入场凭证</text>
            <text class="ticket-code" user-select @tap="copyCode(activity.mySignup.checkinCode)">
              {{ activity.mySignup.checkinCode }}
            </text>
          </view>
          <button class="ticket-copy" @tap="copyCode(activity.mySignup.checkinCode)">复制核销码</button>
        </view>
        <view class="ticket-meta">
          <text v-if="activity.mySignup.petName" class="ticket-line">
            携宠档案：{{ activity.mySignup.petName }}（{{ speciesText(activity.mySignup.petSpecies) }}{{ activity.mySignup.petBreed ? ' · ' + activity.mySignup.petBreed : '' }}）
          </text>
          <text class="ticket-line">联系电话：{{ activity.mySignup.contactPhone }} · 到场 {{ activity.mySignup.attendeeCount }} 人</text>
          <text v-if="activity.mySignup.participantRole" class="ticket-line">{{ activity.mySignup.participantRole === 'contestant' ? '参赛 / 参演凭证' : '观众凭证' }}</text>
          <text v-if="activity.mySignup.note" class="ticket-line">备注：{{ activity.mySignup.note }}</text>
        </view>
        <view class="ticket-foot">
          <text class="ticket-tip">到场出示核销码即可签到</text>
          <button v-if="Date.parse(activity.startsAt) > Date.now()" class="ticket-cancel" @tap="onCancelSignup">取消报名</button>
        </view>
      </view>

      <!-- 3. 活动介绍与安全须知 -->
      <view class="ad-card">
        <text class="ad-sec-title">活动介绍</text>
        <text class="ad-desc">{{ activity.description }}</text>
        <ContentReport v-if="!activity.isPublisher" kind="activity" :source-id="activity.id" />

        <view v-if="activity.safetyTags.length" class="ad-safety">
          <text class="ad-safety-title">入场须知</text>
          <view class="ad-safety-tags">
            <text v-for="tag in activity.safetyTags" :key="tag" class="ad-safety-tag">✓ {{ tag }}</text>
          </view>
        </view>
      </view>

      <!-- 4. 门店发布者：报名名单管理 -->
      <view v-if="activity.isPublisher" class="ad-card">
        <view class="roster-head">
          <text class="ad-sec-title">报名名单（{{ activity.signupCount }} 组）</text>
          <button class="roster-toggle" @tap="toggleRoster">
            {{ showRoster ? '收起名单' : '查看名单 ›' }}
          </button>
        </view>

        <template v-if="showRoster">
          <text v-if="loadingRoster" class="roster-hint">正在加载报名名单…</text>
          <text v-else-if="!roster.length" class="roster-hint">暂时还没有宠友报名</text>
          <view v-else class="roster-list">
            <view v-for="item in roster" :key="item.id" class="roster-item">
              <view class="roster-top">
                <text class="roster-user">{{ item.userName }}（{{ item.attendeeCount }}人）{{ item.participantRole === 'contestant' ? '参赛方' : item.participantRole === 'spectator' ? '观众' : '' }}</text>
                <text class="roster-code">{{ item.checkinCode }}</text>
              </view>
              <text v-if="item.petName" class="roster-pet">
                🐾 {{ item.petName }} · {{ speciesText(item.petSpecies) }}{{ item.petBreed ? ' · ' + item.petBreed : '' }}
              </text>
              <view class="roster-bottom">
                <button class="roster-phone" @tap="callPhone(item.contactPhone)">📞 {{ item.contactPhone }}</button>
                <text v-if="item.note" class="roster-note">备注：{{ item.note }}</text>
              </view>
            </view>
          </view>
        </template>
      </view>

      <!-- 5. 联系主办方与管理 -->
      <view class="ad-actions">
        <button v-if="activity.contactPhone" class="ad-act-btn" @tap="callPhone(activity.contactPhone)">
          电话咨询主办门店（{{ activity.contactPhone }}）
        </button>
        <button v-if="activity.isPublisher" class="ad-act-btn danger" @tap="onDeleteActivity">删除本场活动</button>
      </view>
    </view>

    <!-- 吸底报名栏 -->
    <view v-if="activity && !activity.mySignup" class="signup-bar">
      <view class="sb-price-col">
        <text class="sb-price" :class="{ free: !activity.priceCents }">{{ formatActivityFee(activity.priceCents) }}</text>
        <text class="sb-sub">剩余 {{ activity.remainingSeats }} 个名额 · {{ activity.performanceType ? '参赛须携宠，观众不携宠' : petPolicyLabels[activity.petPolicy] }}</text>
      </view>
      <button
        class="sb-btn"
        :class="{ disabled: activity.status !== 'open' || paymentUnavailable }"
        :disabled="activity.status !== 'open' || paymentUnavailable"
        @tap="openSignupSheet"
      >
        {{
          activity.status !== 'open'
            ? activityStatusLabels[activity.status]
            : paymentUnavailable ? '暂未开通支付' : activity.priceCents > 0
              ? `预约报名 · ${formatActivityFee(activity.priceCents)}`
              : '立即免费报名'
        }}
      </button>
    </view>

    <!-- 一键选宠报名弹窗 -->
    <view v-if="signupSheet && activity" class="sheet-mask" @tap="signupSheet = false">
      <view class="sheet-panel" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">确认活动报名</text>
          <button class="sheet-close" @tap="signupSheet = false">✕</button>
        </view>

        <!-- 宠物档案选择（直接复用宠物身份证） -->
        <view v-if="activity.performanceType" class="sheet-block">
          <text class="sheet-label">选择报名通道 *</text>
          <view class="role-cards">
            <button :class="['role-card', { active: role === 'spectator' }]" @tap="role = 'spectator'">
              <text class="role-card-title">🎟️ 观众预约</text>
              <text class="role-card-sub">免携宠入场观演 · 凭核销码签到</text>
            </button>
            <button :class="['role-card', { active: role === 'contestant' }]" @tap="role = 'contestant'">
              <text class="role-card-title">🏆 携宠参赛/参演</text>
              <text class="role-card-sub">需绑定宠物身份证档案出场</text>
            </button>
          </view>
        </view>
        <view v-if="effectivePetPolicy !== 'none'" class="sheet-block">
          <view class="sheet-label-row">
            <text class="sheet-label">
              选择参会宠物{{ effectivePetPolicy === 'required' ? ' *' : '（选填）' }}
            </text>
            <text class="sheet-rule">{{ allowedSpeciesLabels[activity.allowedSpecies] }}</text>
          </view>

          <view v-if="pets.length" class="pet-picks">
            <button
              v-if="effectivePetPolicy === 'optional'"
              class="pet-pick"
              :class="{ active: !selectedPetId }"
              @tap="selectedPetId = ''"
            >
              暂不携宠
            </button>
            <button
              v-for="p in pets"
              :key="p.id"
              class="pet-pick"
              :class="{ active: selectedPetId === p.id, disabled: !petAllowed(p) }"
              :disabled="!petAllowed(p)"
              @tap="selectedPetId = p.id"
            >
              {{ p.name }}（{{ speciesText(p.species) }}）
            </button>
          </view>
          <view v-else class="pet-empty-row">
            <text class="pet-empty-txt">尚未创建宠物身份证档案</text>
            <button class="pet-create-btn" @tap="go('pet-edit')">去创建 ›</button>
          </view>
          <text v-if="pets.length && !eligiblePets.length && effectivePetPolicy === 'required'" class="pet-warn">
            当前档案中暂无符合「{{ allowedSpeciesLabels[activity.allowedSpecies] }}」要求的宠物
          </text>
        </view>

        <!-- 联系电话 + 同行人数 -->
        <view class="sheet-block">
          <text class="sheet-label">到场联系电话 *（用于突发改期与现场签到）</text>
          <input
            v-model="contactPhone"
            type="number"
            class="sheet-input"
            maxlength="20"
            placeholder="请输入手机号（自动记住，下次免填）"
            placeholder-style="color: #93a090;"
          />
        </view>

        <view class="sheet-inline">
          <text class="sheet-label">到场人数</text>
          <view class="stepper">
            <button class="step-btn" @tap="adjustAttendees(-1)">−</button>
            <text class="step-val">{{ attendeeCount }} 人</text>
            <button class="step-btn" @tap="adjustAttendees(1)">+</button>
          </view>
        </view>

        <view class="sheet-block">
          <text class="sheet-label">备注（选填）</text>
          <input
            v-model="note"
            class="sheet-input"
            maxlength="200"
            placeholder="如：狗狗性格温和 / 自带航空箱"
            placeholder-style="color: #93a090;"
          />
        </view>

        <view class="sheet-foot">
          <view>
            <text class="sheet-total-k">活动费用</text>
            <text class="sheet-total-v">{{ formatActivityFee(activity.priceCents) }}</text>
          </view>
          <button class="sheet-submit" :disabled="submitting" @tap="submitSignup">
            {{
              submitting
                ? '提交中…'
                : activity.priceCents > 0
                  ? `微信支付 · ${formatActivityFee(activity.priceCents)}`
                  : '确认报名'
            }}
          </button>
        </view>
      </view>
    </view>

    <LoginDialog v-if="loginDialog && !user" @close="loginDialog = false" />
  </view>
</template>

<style scoped>
.ad-page {
  min-height: 100vh;
  padding-bottom: 36px;
  background: #f5f7f1;
  color: #21301e;
}
.ad-page.has-footer {
  padding-bottom: 102px;
}

.ad-topbar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: var(--tab-row-height, 40px);
  padding: var(--tab-start, 44px) calc(var(--tab-clearance, 96px) + 12px) 12px 14px;
  background: linear-gradient(155deg, #2d4c26 0%, #3d6234 100%);
  color: #fff;
}
.ad-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
}
.ad-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-bottom: 1.8px solid #fff;
  border-left: 1.8px solid #fff;
  transform: rotate(45deg);
}
.ad-topbar-title {
  font-size: 16px;
  font-weight: 750;
}

.ad-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 64px 20px;
}
.ad-state-text { color: #7c8778; font-size: 13px; }
.ad-state-error { color: #b44332; font-size: 13px; }
.ad-retry { padding: 7px 18px; border: 0; border-radius: 999px; background: #35542b; color: #fff; font-size: 12px; }

.ad-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 14px 0;
}

.ad-hero,
.ad-card {
  overflow: hidden;
  border: 1px solid #e1e9d8;
  border-radius: 18px;
  background: #fff;
}
.ad-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}
.ad-swiper {
  width: 100%;
  height: 210px;
  background: #e9efe1;
}
.ad-cover {
  display: block;
  width: 100%;
  height: 100%;
}
.ad-hero-copy {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}
.ad-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ad-perf {
  padding: 2px 8px;
  border-radius: 999px;
  background: #ede6ff;
  color: #4f2c96;
  font-size: 10.5px;
  font-weight: 800;
}
.role-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 6px;
}
.role-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  margin: 0;
  padding: 10px;
  border: 1.5px solid #e1e8db;
  border-radius: 12px;
  background: #f8faf6;
  text-align: left;
}
.role-card::after { border: 0; }
.role-card.active {
  border-color: #2f5728;
  background: #edf6e6;
}
.role-card-title {
  color: #1f2e1c;
  font-size: 13px;
  font-weight: 800;
}
.role-card-sub {
  color: #6a7866;
  font-size: 10.5px;
  line-height: 1.35;
}
.ad-status,
.ad-policy,
.ad-species {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
}
.ad-status.open { background: #e3f4ea; color: #1d7a49; }
.ad-status.full { background: #fdf0e2; color: #b85b18; }
.ad-status.closed,
.ad-status.ended { background: #eef1ec; color: #6c7769; }
.ad-policy { background: #edf4e4; color: #35542b; }
.ad-species { background: #f3f5f0; color: #5f6c5b; }

.ad-title {
  color: #1f2d1c;
  font-size: 18px;
  font-weight: 800;
  line-height: 1.38;
}
.ad-org-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  margin: 0;
  padding: 8px 10px;
  border: 1px solid #e7eee0;
  border-radius: 12px;
  background: #f8fbf4;
  text-align: left;
}
.ad-org-tag {
  padding: 1px 6px;
  border-radius: 4px;
  background: #35542b;
  color: #eef7e3;
  font-size: 10px;
  font-weight: 700;
}
.ad-org-name {
  flex: 1;
  color: #243520;
  font-size: 13px;
  font-weight: 700;
}
.ad-org-more {
  color: #6c7c67;
  font-size: 11.5px;
}

.ad-info-box {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #f8faf5;
}
.ad-info-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.ad-info-k {
  flex: none;
  width: 58px;
  color: #7c8778;
  font-size: 12px;
}
.ad-info-v {
  flex: 1;
  color: #263622;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.45;
}
.ad-info-v.link { color: #2b643c; }
.ad-info-v.price { color: #b8531b; font-weight: 800; }

/* 电子入场凭证 */
.ticket-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid #8eb66d;
  border-radius: 18px;
  background: linear-gradient(145deg, #27431f 0%, #375b2d 100%);
  color: #f6faf1;
  box-shadow: 0 12px 24px -16px rgba(28, 52, 22, 0.55);
}
.ticket-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ticket-kicker {
  display: block;
  color: #cde6ad;
  font-size: 11px;
  font-weight: 700;
}
.ticket-code {
  display: block;
  margin-top: 2px;
  color: #fff;
  font-size: 20px;
  font-weight: 850;
  letter-spacing: 1.2px;
}
.ticket-copy {
  margin: 0;
  padding: 5px 11px;
  border: 1px solid rgba(215, 240, 184, 0.55);
  border-radius: 999px;
  background: rgba(215, 240, 184, 0.16);
  color: #eef9e1;
  font-size: 11px;
  font-weight: 650;
}
.ticket-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 8px;
  border-top: 1px dashed rgba(215, 240, 184, 0.3);
}
.ticket-line {
  color: rgba(244, 250, 237, 0.92);
  font-size: 12px;
}
.ticket-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 4px;
}
.ticket-tip {
  color: rgba(215, 240, 184, 0.8);
  font-size: 11px;
}
.ticket-cancel {
  margin: 0;
  padding: 4px 10px;
  border: 1px solid rgba(255, 255, 255, 0.32);
  border-radius: 999px;
  background: transparent;
  color: #f8e2dc;
  font-size: 11px;
}

.ad-sec-title {
  color: #1f2d1c;
  font-size: 15px;
  font-weight: 800;
}
.ad-desc {
  color: #3d4b39;
  font-size: 13.5px;
  line-height: 1.68;
  white-space: pre-wrap;
}
.ad-safety {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-top: 10px;
  border-top: 1px dashed #e7ede0;
}
.ad-safety-title {
  color: #5b6a57;
  font-size: 12px;
  font-weight: 700;
}
.ad-safety-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ad-safety-tag {
  padding: 4px 10px;
  border-radius: 999px;
  background: #f2f7ec;
  color: #36542c;
  font-size: 11.5px;
  font-weight: 600;
}

/* 报名名单 */
.roster-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.roster-toggle {
  margin: 0;
  padding: 4px 10px;
  border: 1px solid #d7e3cc;
  border-radius: 999px;
  background: #f5faf0;
  color: #35542b;
  font-size: 11.5px;
  font-weight: 650;
}
.roster-hint {
  color: #7c8778;
  font-size: 12px;
}
.roster-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.roster-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 11px;
  border: 1px solid #e7eee0;
  border-radius: 12px;
  background: #fafcf8;
}
.roster-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.roster-user {
  color: #1f2d1c;
  font-size: 13px;
  font-weight: 750;
}
.roster-code {
  color: #35542b;
  font-size: 11px;
  font-weight: 700;
}
.roster-pet {
  color: #53634f;
  font-size: 12px;
}
.roster-bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.roster-phone {
  margin: 0;
  padding: 2px 8px;
  border: 1px solid #d4e2c8;
  border-radius: 999px;
  background: #fff;
  color: #2f5126;
  font-size: 11.5px;
  font-weight: 650;
}
.roster-note {
  color: #7a8576;
  font-size: 11.5px;
}

.ad-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ad-act-btn {
  margin: 0;
  padding: 11px 14px;
  border: 1px solid #dce5d3;
  border-radius: 13px;
  background: #fff;
  color: #2d3f29;
  font-size: 13px;
  font-weight: 650;
}
.ad-act-btn.danger {
  border-color: #f0d0ca;
  color: #b84232;
}

/* 吸底报名栏 */
.signup-bar {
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
  border-top: 1px solid #dfe8d6;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 -8px 22px -12px rgba(28, 48, 22, 0.14);
}
.sb-price-col {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sb-price {
  color: #b8531b;
  font-size: 20px;
  font-weight: 850;
  line-height: 1.1;
}
.sb-price.free {
  color: #217a49;
  font-size: 16px;
}
.sb-sub {
  color: #7c8778;
  font-size: 11px;
}
.sb-btn {
  flex: none;
  margin: 0;
  padding: 11px 22px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #2d4d25 0%, #436e38 100%);
  color: #fff;
  font-size: 14px;
  font-weight: 750;
}
.sb-btn.disabled {
  background: #b8c2b4;
}

/* 报名弹窗 */
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-end;
  background: rgba(18, 28, 16, 0.52);
}
.sheet-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  padding: 18px 18px calc(18px + env(safe-area-inset-bottom));
  border-radius: 22px 22px 0 0;
  background: #fff;
}
.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sheet-title {
  color: #1f2d1c;
  font-size: 17px;
  font-weight: 800;
}
.sheet-close {
  margin: 0;
  padding: 4px 8px;
  border: 0;
  background: transparent;
  color: #7c8778;
  font-size: 16px;
}
.sheet-block {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.sheet-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sheet-label {
  color: #4f5e4b;
  font-size: 12.5px;
  font-weight: 700;
}
.sheet-rule {
  color: #7c8778;
  font-size: 11px;
}
.pet-picks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.pet-pick {
  margin: 0;
  padding: 6px 12px;
  border: 1px solid #d9e3d0;
  border-radius: 999px;
  background: #f7faf3;
  color: #3d4d39;
  font-size: 12px;
  font-weight: 650;
}
.pet-pick.active {
  border-color: #2f4e27;
  background: #2f4e27;
  color: #fff;
}
.pet-pick.disabled {
  opacity: 0.45;
  text-decoration: line-through;
}
.pet-empty-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border-radius: 10px;
  background: #f7faf3;
}
.pet-empty-txt { color: #758171; font-size: 12px; }
.pet-create-btn {
  margin: 0;
  padding: 4px 10px;
  border: 0;
  border-radius: 999px;
  background: #35542b;
  color: #fff;
  font-size: 11.5px;
}
.pet-warn {
  color: #b84232;
  font-size: 11.5px;
}
.sheet-input {
  height: 38px;
  padding: 0 12px;
  border: 1px solid #dce5d3;
  border-radius: 10px;
  background: #fafcf8;
  color: #1f2d1c;
  font-size: 13px;
}
.sheet-inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.stepper {
  display: flex;
  align-items: center;
  gap: 10px;
}
.step-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: 1px solid #d7e2cc;
  border-radius: 50%;
  background: #f7faf3;
  color: #2f4e27;
  font-size: 16px;
}
.step-val {
  min-width: 36px;
  color: #1f2d1c;
  font-size: 13.5px;
  font-weight: 700;
  text-align: center;
}
.sheet-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 6px;
}
.sheet-total-k {
  display: block;
  color: #7c8778;
  font-size: 11px;
}
.sheet-total-v {
  color: #b8531b;
  font-size: 20px;
  font-weight: 850;
}
.sheet-submit {
  flex: 1;
  margin: 0;
  padding: 12px 18px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #2d4d25 0%, #436e38 100%);
  color: #fff;
  font-size: 14px;
  font-weight: 750;
}
</style>
