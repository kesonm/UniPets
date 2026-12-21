<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { defaultOffers, getHostOffers } from '../../lib/partner-offers'
import type { HostTier } from '../../../../shared/partners.mjs'
import { api, confirm, toast, user } from '../../lib/client'
import { pageLoad, submitAction } from '../../lib/page'

import LoginDialog from '../../components/LoginDialog.vue'

const labels = { franchise: '招商加盟', creator: '达人入驻', host: '主理人入驻' }
type Kind = keyof typeof labels
const kind = ref<Kind>('franchise')
onLoad(query => {
  if (query?.type === 'host' || query?.type === 'creator') kind.value = query.type
  if (query?.tier === 'star' || query?.tier === 'platinum' || query?.tier === 'diamond') tier.value = query.tier
  uni.setNavigationBarTitle({ title: labels[kind.value] })
})
const name = ref('')
const phone = ref('')
const note = ref('')
const tier = ref<HostTier>('star')
const newAccount = () => ({ platform: '', handle: '', followers: '' })
const accounts = ref([newAccount()])
const totalFollowers = computed(() => accounts.value.reduce((sum, a) => sum + (Number(a.followers) || 0), 0))
const offers = ref(defaultOffers)

const tierDecor: Record<HostTier, { code: string; tag: string; glyph: string; perks: string }> = {
  star: { code: 'STAR', tag: '入门首选', glyph: '★', perks: '超值体验礼包 · 轻松开启专属折上折' },
  platinum: { code: 'PLATINUM', tag: '人气推荐', glyph: '✦', perks: '高性价比进阶礼包 · 家庭养宠长期省心' },
  diamond: { code: 'DIAMOND', tag: '至臻低折', glyph: '❖', perks: '旗舰全套尊享礼包 · 全场最高折扣权益' },
}

const decoratedOffers = computed(() =>
  offers.value.map(p => {
    const yuan = p.priceCents / 100
    const priceText = Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2).replace(/0$/, '')
    const discountText = (p.percent / 10).toFixed(1).replace(/\.0$/, '') + '折'
    return {
      ...p,
      priceText,
      discountText,
      ...tierDecor[p.id],
    }
  }),
)

const selectedPlan = computed(() => decoratedOffers.value.find(p => p.id === tier.value) ?? decoratedOffers.value[0])
const loginOpen = ref(false)
interface Application {
  status: 'pending' | 'approved' | 'rejected' | 'paused' | 'revoked'
  percent: number
  reviewNote: string
  feeCents: number
  tier: HostTier | null
  giftContents: string
  deliveryNote: string
}
const record = ref<Application | null>(null)
const memberLevel = computed(() => offers.value.find(p => p.id === record.value?.tier)?.label)
const contents = computed(() => selectedPlan.value.contents)
const url = () => '/h5/catalog/partners/application/' + kind.value
let formOwner = user.value?.id
const { loading, error, refresh } = pageLoad(
  async () => {
    if (kind.value === 'host') offers.value = await getHostOffers()
    if (user.value) record.value = (await api<{ application: Application | null }>(url())).application
  },
  () => {
    record.value = null
    // Keep this page's guest draft on its first sign-in, never across accounts.
    const guestLogin = !formOwner && !!user.value
    formOwner = user.value?.id
    loginOpen.value = false
    submitError.value = ''
    if (guestLogin) return
    name.value = ''
    phone.value = ''
    note.value = ''
    tier.value = 'star'
    accounts.value = [newAccount()]
  },
)
const { busy, error: submitError, run } = submitAction()
function apply() {
  if (!user.value) {
    loginOpen.value = true
    return
  }
  return run(async () => {
    if (!name.value.trim() || !/^[+\d][\d ()-]{5,30}\d$/.test(phone.value.trim())) throw new Error('请填写联系人及有效联系电话')
    if (kind.value === 'creator' && accounts.value.some(a => !a.platform.trim() || !a.handle.trim() || !/^\d{1,10}$/.test(a.followers))) {
      throw new Error('请完整填写平台、账号和粉丝数')
    }
    const offer = selectedPlan.value
    const owner = user.value?.id
    if (
      kind.value === 'host' &&
      !(await confirm(
        '申请' + offer.label,
        '礼包金额 ¥' + offer.priceText + '，买商品享 ' + offer.discountText + '。工作人员将通过联系电话核对款项及礼包交付。',
      ))
    )
      return
    if (!owner || user.value?.id !== owner) return
    await api(url(), 'POST', {
      name: name.value,
      phone: phone.value,
      note: note.value,
      ...(kind.value === 'host' && {
        tier: offer.id,
        giftContents: offer.contents,
        expectedFee: offer.priceCents,
        expectedPercent: offer.percent,
      }),
      ...(kind.value === 'creator' && { accounts: accounts.value.map(a => ({ ...a, followers: Number(a.followers) })) }),
    })
    toast('申请已提交')
    await refresh()
  })
}

const share = publicShare('partner', () => ({ title: labels[kind.value], params: { type: kind.value } }))
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <view class="screen partner-page" :class="'kind-' + kind">
    <!-- 主理人专属尊享横幅 -->
    <view v-if="kind === 'host'" class="host-hero">
      <image class="host-hero-bg" src="/static/home-partner-host.webp" mode="aspectFill" aria-hidden="true" />
      <view class="host-hero-scrim" aria-hidden="true" />
      <view class="host-hero-content">
        <text class="host-eyebrow">✦ PETCLOUD HOST · 主理人尊享计划</text>
        <text class="host-hero-title">{{ record && record.status !== 'rejected' ? '我的主理人权益' : '成为拼宠宠主理人' }}</text>
        <text class="host-hero-sub">三档产品礼包任选 · 开通即享全场商品专属折扣</text>
        <view class="host-hero-pills">
          <text class="host-pill">买商品低至 6.8 折</text>
          <text class="host-pill">赠专属产品大礼包</text>
          <text class="host-pill">专属 1v1 顾问服务</text>
        </view>
      </view>
    </view>

    <!-- 非主理人模式的页头 -->
    <view v-else class="section-bar">
      <view class="section-name">
        <image :src="'/static/icons/channel-' + kind + '.png'" mode="aspectFit" aria-hidden="true" />
        <text>{{ kind === 'creator' ? '创作者申请' : '合作申请' }}</text>
      </view>
    </view>

    <!-- 三档主理人套餐选择 -->
    <view v-if="kind === 'host' && !error && !loading && (!record || record.status === 'rejected')" class="tiers-block">
      <view class="tiers-head">
        <text class="tiers-title">选择主理人档位</text>
        <text class="tiers-sub">共 {{ decoratedOffers.length }} 档权益礼包</text>
      </view>

      <view class="plans" role="group" aria-label="主理人产品礼包">
        <button
          v-for="p in decoratedOffers"
          :key="p.id"
          :class="['plan', p.id, { chosen: tier === p.id }]"
          :disabled="busy"
          :aria-pressed="tier === p.id"
          @tap="tier = p.id"
        >
          <view class="plan-top">
            <text class="plan-badge">{{ p.tag }}</text>
            <text v-if="tier === p.id" class="selection" aria-hidden="true">✓</text>
            <text v-else class="plan-glyph" aria-hidden="true">{{ p.glyph }}</text>
          </view>

          <text class="tier">{{ p.label }}</text>

          <view class="price-row">
            <text class="yuan">¥</text>
            <text class="price">{{ p.priceText }}</text>
          </view>

          <view class="benefit">
            <text>买商品 {{ p.discountText }}</text>
          </view>
        </button>
      </view>

      <view :class="['selected-summary', selectedPlan.id]">
        <view class="selected-summary-top">
          <text class="selected-name">已选：{{ selectedPlan.label }}</text>
          <text class="selected-discount">全场商品 {{ selectedPlan.discountText }}</text>
        </view>
        <text class="selected-desc">{{ contents ? '礼包商品：' + contents : selectedPlan.perks + '，礼包交付方式由工作人员联系确认。' }}</text>
      </view>
    </view>

    <view v-if="error || loading" class="surface state">
      <text class="state-title">{{ error ? '暂时无法读取入驻信息' : '正在读取…' }}</text>
      <text v-if="error" class="hint">{{ error }}</text>
      <button v-if="error" class="retry" @tap="refresh">重新加载</button>
    </view>

    <view v-if="record" :class="['surface', 'status', record.status]">
      <text class="state-title">
        {{
          record.status === 'paused'
            ? '权益已暂停'
            : record.status === 'revoked'
              ? '身份已撤销'
              : record.status === 'approved'
                ? '入驻已通过'
                : record.status === 'pending'
                  ? kind === 'host'
                    ? '等待核款与开通'
                    : '申请审核中'
                  : '申请已退回'
        }}
      </text>
      <text v-if="kind === 'host' && record.status === 'pending'" class="hint">
        礼包金额 ¥{{ record.feeCents / 100 }}，请留意工作人员来电。核款后，商品折扣将自动在结算时生效。
      </text>
      <text v-if="kind === 'host' && record.status === 'approved'" class="hint">{{ memberLevel }} · 商品 {{ record.percent / 10 }} 折</text>
      <text v-if="record.giftContents" class="hint">礼包商品 · {{ record.giftContents }}</text>
      <text v-if="kind === 'host' && record.status === 'approved'" class="hint">{{ record.deliveryNote ? '礼包交付 · ' + record.deliveryNote : '礼包待交付' }}</text>
      <text v-if="record.reviewNote" class="hint">{{ record.reviewNote }}</text>
    </view>

    <view v-if="!loading && !error && (!record || record.status === 'rejected')" class="surface form">
      <view v-if="kind === 'host'" class="form-head">
        <text class="form-head-title">填写联系信息</text>
        <text class="form-head-sub">提交后工作人员将 1v1 联系核对礼包与开通权益</text>
      </view>
      <view class="field-group">
        <text class="field-label">联系人</text>
        <input v-model="name" maxlength="80" placeholder="如何称呼你" placeholder-style="color:#8d8a7e" />
      </view>
      <view class="field-group">
        <text class="field-label">联系电话</text>
        <input v-model="phone" maxlength="32" placeholder="运营人员将通过此号码联系你" placeholder-style="color:#8d8a7e" />
      </view>
      <view v-if="kind === 'creator'" class="field-group account-group">
        <view class="accounts-title">
          <text class="field-label">平台账号</text>
          <text class="total">综合粉丝数 {{ totalFollowers }}</text>
        </view>
        <view v-for="(account, i) in accounts" :key="i" class="platform">
          <view class="platform-row">
            <input v-model="account.platform" maxlength="40" aria-label="平台名称" placeholder="平台名称" placeholder-style="color:#8d8a7e" />
            <input v-model="account.followers" type="number" maxlength="10" aria-label="粉丝数" placeholder="粉丝数" placeholder-style="color:#8d8a7e" />
          </view>
          <input v-model="account.handle" maxlength="100" aria-label="账号或主页标识" placeholder="账号或主页标识" placeholder-style="color:#8d8a7e" />
          <button v-if="accounts.length > 1" class="remove-link" @tap="accounts.splice(i, 1)">移除此账号</button>
        </view>
        <button v-if="accounts.length < 10" class="add-account" @tap="accounts.push(newAccount())">＋ 添加平台账号</button>
      </view>
      <view class="field-group">
        <view class="accounts-title">
          <text class="field-label">{{ kind === 'creator' ? '达人简介' : kind === 'franchise' ? '合作意向' : '礼包备注' }}</text>
          <text class="optional">选填</text>
        </view>
        <textarea
          v-model="note"
          maxlength="600"
          :placeholder="kind === 'franchise' ? '意向城市、经营品类、合作方式' : kind === 'host' ? '可填写宠物类型或偏好礼包说明' : '填写补充信息'"
          placeholder-style="color:#8d8a7e"
        />
      </view>
      <text v-if="submitError" class="form-error">{{ submitError }}</text>
      <button :class="['apply', kind === 'host' ? 'apply-host' : '']" :loading="busy" :disabled="busy" @tap="apply">
        {{ kind === 'host' ? '立即申请' + selectedPlan.label + ' · ¥' + selectedPlan.priceText : '提交入驻申请' }}
      </button>
    </view>
    <LoginDialog v-if="loginOpen" @close="loginOpen = false" />
  </view>
</template>

<style scoped>
.partner-page {
  min-height: 100vh;
  padding: 14px 15px calc(65px + env(safe-area-inset-bottom));
  background: #faf7f1;
  color: #26382e;
}

/* 主理人头部尊享卡（与首页暖阳香槟金高定视觉呼应） */
.host-hero {
  position: relative;
  overflow: hidden;
  margin-bottom: 16px;
  padding: 18px 16px 16px;
  border-radius: 22px;
  border: 1px solid #e6dac2;
  background: #f5eee0;
  color: #193729;
  box-shadow: 0 14px 28px -20px rgba(84, 62, 28, 0.28);
}
.host-hero-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
.host-hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    96deg,
    rgba(255, 250, 240, 0.94) 0%,
    rgba(255, 249, 237, 0.86) 48%,
    rgba(255, 249, 237, 0.32) 70%,
    rgba(255, 249, 237, 0.04) 100%
  );
  pointer-events: none;
}
.host-hero-content {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-width: 72%;
}
.host-eyebrow {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.8px;
  color: #9e5a16;
}
.host-hero-title {
  font-size: 21px;
  font-weight: 900;
  line-height: 1.2;
  color: #183528;
}
.host-hero-sub {
  font-size: 12px;
  color: #5c5342;
  font-weight: 500;
}
.host-hero-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
.host-pill {
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(255, 252, 245, 0.88);
  border: 1px solid rgba(196, 165, 108, 0.38);
  color: #244a38;
  font-size: 10.5px;
  font-weight: 750;
}

.section-bar, .section-name, .accounts-title { display: flex; align-items: center; }
.section-bar, .accounts-title { justify-content: space-between; gap: 10px; }
.section-bar { margin: 0 0 15px; }
.section-name { gap: 7px; font-size: 18px; font-weight: 720; letter-spacing: 0.25px; }
.section-name image { width: 37px; height: 37px; }

/* 三档套餐区域 */
.tiers-block {
  margin-bottom: 14px;
}
.tiers-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0 2px 10px;
}
.tiers-title {
  font-size: 15.5px;
  font-weight: 850;
  color: #203329;
}
.tiers-sub {
  font-size: 11.5px;
  font-weight: 600;
  color: #7c7d72;
}

.plans {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.plan {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  height: 132px;
  padding: 10px 9px 9px;
  margin: 0;
  text-align: left;
  border: 1.5px solid transparent;
  border-radius: 16px;
  box-sizing: border-box;
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
}
.plan::after { border: 0; }
.plan.star {
  background: linear-gradient(155deg, #fff8e6 0%, #f4dc9f 100%);
  border-color: #e4c783;
  color: #5c3b12;
}
.plan.star .price-row { color: #a94c0b; }
.plan.star .plan-badge { background: rgba(169, 76, 11, 0.12); color: #8c410b; }
.plan.star .benefit { border-top-color: rgba(140, 81, 13, 0.16); color: #7a4510; }
.plan.star .selection { background: #8c410b; }

.plan.platinum {
  background: linear-gradient(155deg, #f1faf5 0%, #cde5d7 100%);
  border-color: #b4d4c2;
  color: #1f4534;
}
.plan.platinum .price-row { color: #126842; }
.plan.platinum .plan-badge { background: rgba(18, 104, 66, 0.12); color: #145b3b; }
.plan.platinum .benefit { border-top-color: rgba(20, 91, 59, 0.15); color: #19583b; }
.plan.platinum .selection { background: #145b3b; }

.plan.diamond {
  background: linear-gradient(155deg, #f8f2fe 0%, #d8c6ee 100%);
  border-color: #cab3e4;
  color: #412760;
}
.plan.diamond .price-row { color: #6328a1; }
.plan.diamond .plan-badge { background: rgba(99, 40, 161, 0.12); color: #56248c; }
.plan.diamond .benefit { border-top-color: rgba(86, 36, 140, 0.15); color: #4e257a; }
.plan.diamond .selection { background: #56248c; }

.plan.chosen {
  transform: translateY(-2px);
  border-color: currentColor;
  box-shadow: 0 12px 22px -14px rgba(34, 46, 36, 0.42), inset 0 0 0 0.5px currentColor;
}
.plan[disabled] { opacity: 0.82; }
.plan.chosen[disabled] { opacity: 1; }

.plan-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin-bottom: 6px;
}
.plan-badge {
  padding: 1.5px 6px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 800;
  line-height: 14px;
}
.plan-glyph {
  font-size: 11px;
  opacity: 0.55;
}
.selection {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: none;
  border-radius: 50%;
  background: #234636;
  color: #fffdf8;
  font-size: 10px;
  font-weight: 900;
}

.tier {
  font-size: 12.5px;
  line-height: 1.3;
  font-weight: 800;
}
.price-row {
  display: flex;
  align-items: baseline;
  gap: 1px;
  margin: 5px 0 auto;
  font-family: Georgia, 'Times New Roman', serif;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
}
.yuan { font-size: 12px; }
.price { font-size: 23px; line-height: 1.05; letter-spacing: -0.6px; }

.benefit {
  display: flex;
  align-items: center;
  align-self: stretch;
  padding-top: 6px;
  border-top: 1px solid rgba(90, 74, 47, 0.14);
  font-size: 11px;
  font-weight: 750;
}

/* 选中档位权益说明卡 */
.selected-summary {
  margin-top: 10px;
  padding: 11px 13px;
  border-radius: 14px;
  border: 1px solid #e9dec8;
  background: #fffcf5;
}
.selected-summary.star { border-color: #ead3a0; background: #fffbf0; }
.selected-summary.platinum { border-color: #c5dfd0; background: #f5fbf7; }
.selected-summary.diamond { border-color: #d8c8eb; background: #faf6fe; }
.selected-summary-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.selected-name {
  font-size: 13px;
  font-weight: 800;
  color: #25362c;
}
.selected-discount {
  padding: 2px 8px;
  border-radius: 999px;
  background: #234636;
  color: #f8de9d;
  font-size: 10.5px;
  font-weight: 800;
}
.selected-desc {
  display: block;
  font-size: 12px;
  color: #6b685c;
  line-height: 1.55;
}

.surface {
  padding: 18px 16px;
  border: 1px solid #eae4d7;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: 0 10px 24px -18px rgba(34, 42, 34, 0.22);
}
.state, .status { display: flex; flex-direction: column; align-items: flex-start; gap: 7px; margin: 0 0 12px; }
.state-title { font-weight: 750; font-size: 16px; color: #2b4032; }
.hint { color: #686a5d; font-size: 13px; line-height: 1.65; }
.status.approved { border-color: #c1d4bd; background: #eef5ec; }
.status.rejected { border-color: #e1c5b9; background: #fbefea; }
.retry, .add-account { border: 1px solid #d0d7c7; background: #f2f4e9; color: #425a43; font-size: 12px; border-radius: 16px; min-height: 34px; }

.form { display: flex; flex-direction: column; gap: 15px; }
.form-head { padding-bottom: 10px; border-bottom: 1px solid #f0ebe0; }
.form-head-title { display: block; font-size: 15px; font-weight: 800; color: #203329; }
.form-head-sub { display: block; margin-top: 3px; font-size: 11.5px; color: #7e7d72; }
.field-group, .platform { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 13.5px; font-weight: 700; color: #2d4034; }
.form input, .form textarea {
  width: 100%;
  min-width: 0;
  border-radius: 11px;
  border: 1px solid #e3dfd2;
  background: #faf9f4;
  color: #24352a;
  font-size: 14px;
  box-sizing: border-box;
}
.form input { height: 43px; padding: 0 12px; }
.form textarea { height: 92px; padding: 10px 12px; }
.optional, .total { color: #7a7d70; font-size: 11px; }
.platform { padding: 10px; border: 1px solid #e7e4d8; border-radius: 12px; }
.platform-row { display: grid; grid-template-columns: 3fr 2fr; gap: 7px; }
.remove-link { align-self: flex-end; border: 0; background: transparent; padding: 3px; color: #9a5840; font-size: 11px; }
.add-account { align-self: flex-start; padding: 6px 12px; }
.apply {
  width: 100%;
  min-height: 46px;
  border: 0;
  border-radius: 14px;
  background: #2c4b3b;
  color: #fffdf2;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.2px;
}
.apply::after { border: 0; }
.apply-host {
  background: linear-gradient(135deg, #1d3d2f 0%, #2b5944 100%);
  color: #fae3aa;
  box-shadow: 0 10px 20px -12px rgba(24, 58, 42, 0.65);
}
.form-error { padding: 9px 11px; color: #99452e; background: #fbefe6; border-radius: 8px; font-size: 12px; }

@media (max-width: 350px) {
  .plan { height: 124px; padding: 9px 7px 8px; }
  .price { font-size: 20px; }
  .tier { font-size: 11.5px; }
}
</style>
