<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { Bell, ChatDotRound, Refresh, User } from '@element-plus/icons-vue'
import { api } from '../lib/api'
import { hostPlans } from '../../shared/partners.mjs'
import { messageTime, SupportConversation, type SupportThread } from '../lib/support-conversation'

const endpoint = '/admin/support/conversations'
function conversationFor(id: string) {
  const path = endpoint + '/' + encodeURIComponent(id) + '/messages'
  return reactive(new SupportConversation((query) => api(path + query), (body) => api(path, { method: 'POST', body })))
}

interface MemberProfile {
  record: { name: string; publicId: string; username: string; points: number; storeName?: string; disabledAt?: string }
  summary: { orderCount: number; spend: number }
  pets: { name: string; species: string; identityNumber?: string }[]
  partners: { kind: string; status: string; tier?: string }[]
  orders: { id: string; title: string; status: string; totalCents: number; pointsSpent: number; createdAt: string }[]
}

const quickReplies = [
  '您好，请问有什么可以帮您？',
  '麻烦发一下您的订单编号或宠物名字，我马上为您核实~',
  '已为您登记处理，相关工作人员会尽快跟进联系您。',
  '如需申请整单退款，可在「我的-订单」页面点击申请售后哦。',
  '感谢您的理解与支持，祝您和毛孩子生活愉快！',
]

const orderLabels: Record<string, string> = { submitted: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' }
const speciesLabels: Record<string, string> = { dog: '犬', cat: '猫', other: '其他' }
const money = (n: number) => '¥' + (Number(n || 0) / 100).toFixed(2)

const threads = ref<SupportThread[]>([])
const selected = ref<SupportThread | null>(null)
const chat = shallowRef<ReturnType<typeof conversationFor> | null>(null)
const profile = ref<MemberProfile | null>(null)
const profileLoading = ref(false)
const soundEnabled = ref(true)
const historyBox = ref<HTMLElement>()
const cursors = ref<number[]>([])
const hasMore = ref(false)
const busy = ref(false)
const listError = ref('')

let revision = 0
let profileSeq = 0
let lastMaxUserMsgId = 0
let timer: ReturnType<typeof setInterval> | undefined
let followLatest = true

function playNotificationTone() {
  if (!soundEnabled.value) return
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(784, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(1046, ctx.currentTime + 0.12)
    gain.gain.setValueAtTime(0.06, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.25)
  } catch {
    // Browser autoplay policy may block sound before interaction
  }
}

async function loadProfile(userId: string) {
  const seq = ++profileSeq
  profileLoading.value = true
  profile.value = null
  try {
    const data = await api<MemberProfile>('/admin/members/users/' + encodeURIComponent(userId))
    if (seq === profileSeq) profile.value = data
  } catch {
    if (seq === profileSeq) profile.value = null
  } finally {
    if (seq === profileSeq) profileLoading.value = false
  }
}

function open(thread: SupportThread) {
  if (thread.userId === selected.value?.userId) return
  selected.value = thread
  followLatest = true
  chat.value = conversationFor(thread.userId)
  void chat.value.refresh()
  void loadProfile(thread.userId)
}

async function load() {
  const request = ++revision
  const before = cursors.value[cursors.value.length - 1]
  busy.value = true
  try {
    const data = await api<{ conversations: SupportThread[]; hasMore: boolean }>(endpoint + (before ? '?before=' + before : ''))
    if (request !== revision) return
    const latestPending = data.conversations
      .filter((t) => t.lastSender === 'user')
      .reduce((max, t) => Math.max(max, Number(t.lastId || 0)), 0)
    if (lastMaxUserMsgId > 0 && latestPending > lastMaxUserMsgId) playNotificationTone()
    if (latestPending > lastMaxUserMsgId) lastMaxUserMsgId = latestPending

    threads.value = data.conversations
    hasMore.value = data.hasMore
    listError.value = ''
    const current = threads.value.find((thread) => thread.userId === selected.value?.userId)
    if (current) selected.value = current
    if (!selected.value && threads.value[0]) open(threads.value[0])
  } catch (error) {
    if (request === revision) listError.value = error instanceof Error ? error.message : '未能读取会话'
  } finally {
    if (request === revision) busy.value = false
  }
}

function move(forward: boolean) {
  if (forward) cursors.value.push(threads.value[threads.value.length - 1].lastId)
  else cursors.value.pop()
  void load()
}
function refresh() {
  if (!busy.value) void load()
  void chat.value?.refresh()
}
function scroll() {
  const box = historyBox.value
  if (box) followLatest = box.scrollHeight - box.scrollTop - box.clientHeight < 48
}
async function earlier() {
  const current = chat.value
  const box = historyBox.value
  if (!current || !box) return
  const height = box.scrollHeight
  await current.earlier()
  await nextTick()
  if (current === chat.value) box.scrollTop += box.scrollHeight - height
}
watch(
  () => chat.value?.messages[chat.value.messages.length - 1]?.id,
  async () => {
    await nextTick()
    if (followLatest && historyBox.value) historyBox.value.scrollTop = historyBox.value.scrollHeight
  },
  { flush: 'post' },
)
function applyQuickReply(text: string) {
  if (!chat.value) return
  chat.value.draft = chat.value.draft ? chat.value.draft + ' ' + text : text
}
async function reply() {
  const current = chat.value
  if (!current) return
  followLatest = true
  if (await current.send()) void load()
}
function onVisible() {
  if (!document.hidden) refresh()
}
onMounted(() => {
  refresh()
  timer = setInterval(onVisible, 10000)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  revision++
  profileSeq++
  clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <section class="admin-panel support-inbox" :class="{ 'has-crm': Boolean(selected) }" aria-label="客服消息">
    <aside class="threads">
      <header class="inbox-head">
        <h2>会话列表 <span v-if="threads.length" class="thread-count">{{ threads.length }}</span></h2>
        <div class="head-tools">
          <button
            type="button"
            class="admin-button admin-icon-button"
            :class="{ 'bell-on': soundEnabled }"
            :title="soundEnabled ? '新消息提示音：已开启' : '新消息提示音：已静音'"
            aria-label="切换新消息提示音"
            @click="soundEnabled = !soundEnabled"
          >
            <el-icon><Bell /></el-icon>
          </button>
          <button type="button" class="admin-button admin-icon-button" title="刷新会话" aria-label="刷新客服消息" :disabled="busy" @click="refresh">
            <el-icon><Refresh /></el-icon>
          </button>
        </div>
      </header>
      <p v-if="listError" class="admin-error" role="alert">{{ listError }}</p>
      <div class="thread-list">
        <button v-for="thread in threads" :key="thread.userId" class="thread" :aria-pressed="selected?.userId === thread.userId" @click="open(thread)">
          <span class="thread-line">
            <strong>{{ thread.displayName }}</strong>
            <span class="reply-state" :class="{ pending: thread.lastSender === 'user' }">{{ thread.lastSender === 'user' ? '待回复' : '已回复' }}</span>
          </span>
          <span class="preview">{{ thread.preview }}</span>
          <small>ID {{ thread.publicId }} · {{ messageTime(thread.updatedAt) }}</small>
        </button>
        <div v-if="!threads.length && !listError" class="empty-state">
          <span class="empty-dot"><el-icon><ChatDotRound /></el-icon></span>
          <p>{{ busy ? '正在读取会话…' : '暂无客服留言' }}</p>
          <small v-if="!busy">用户发送新消息后会自动出现在这里</small>
        </div>
      </div>
      <footer v-if="cursors.length || hasMore" class="page-controls">
        <button class="admin-button" :disabled="!cursors.length || busy" @click="move(false)">上一页</button>
        <button class="admin-button" :disabled="!hasMore || busy" @click="move(true)">下一页</button>
      </footer>
    </aside>

    <div v-if="chat && selected" class="conversation">
      <header class="inbox-head">
        <h2>{{ selected.displayName }}</h2>
        <small>ID {{ selected.publicId }}</small>
      </header>
      <div ref="historyBox" class="history" aria-label="对话记录" @scroll="scroll">
        <button v-if="chat.hasEarlier" class="history-action" :disabled="chat.loadingEarlier" @click="earlier">查看更早消息</button>
        <div v-for="msg in chat.messages" :key="msg.id" class="message" :class="{ mine: msg.sender === 'admin' }">
          <small>{{ msg.sender === 'admin' ? '平台客服' : selected.displayName }} · {{ messageTime(msg.createdAt) }}</small>
          <p>{{ msg.body }}</p>
        </div>
        <p v-if="chat.readError" class="admin-error" role="alert">
          {{ chat.readError }} <button class="history-action" @click="chat.refresh()">重试</button>
        </p>
      </div>
      <form class="reply-form" @submit.prevent="reply">
        <div class="quick-reply-bar">
          <button v-for="phrase in quickReplies" :key="phrase" type="button" class="quick-chip" @click="applyQuickReply(phrase)">
            {{ phrase }}
          </button>
        </div>
        <textarea id="support-reply" v-model="chat.draft" maxlength="1000" rows="2" placeholder="输入回复内容，或点击上方常用话术一键填入…" />
        <p v-if="chat.sendError" class="admin-error" role="alert">{{ chat.sendError }}</p>
        <button class="admin-button admin-primary" :disabled="chat.sending || !chat.draft.trim()">
          {{ chat.sending ? '发送中…' : '发送回复' }}
        </button>
      </form>
    </div>
    <div v-else class="unselected">
      <span class="unselected-icon"><el-icon><ChatDotRound /></el-icon></span>
      <strong>选择左侧会话查看消息</strong>
      <p>用户在小程序内发起的客服咨询将在此实时同步，支持快捷话术与用户订单速查</p>
    </div>

    <!-- P3-1: 右侧用户档案与订单速查侧栏 -->
    <aside v-if="selected" class="crm-panel" aria-label="客户档案">
      <header class="inbox-head">
        <h2><el-icon><User /></el-icon>客户档案</h2>
      </header>
      <div class="crm-body">
        <p v-if="profileLoading" class="crm-muted">正在读取客户资料…</p>
        <template v-else-if="profile">
          <div class="crm-card">
            <strong>{{ profile.record.name }}</strong>
            <small>ID {{ profile.record.publicId }} · {{ profile.record.disabledAt ? '已停用' : '正常' }}</small>
            <div class="crm-kpis">
              <span>积分 <b>{{ profile.record.points }}</b></span>
              <span>订单 <b>{{ profile.summary.orderCount }}</b></span>
              <span>消费 <b>{{ money(profile.summary.spend) }}</b></span>
            </div>
            <div v-if="profile.partners.length" class="crm-tags">
              <span v-for="(p, i) in profile.partners" :key="i" class="crm-tag">
                {{ hostPlans.find((h) => h.id === p.tier)?.label || p.kind }}
              </span>
            </div>
          </div>

          <div class="crm-section">
            <h3>宠物档案（{{ profile.pets.length }}）</h3>
            <p v-if="!profile.pets.length" class="crm-muted">暂未建档</p>
            <div v-for="(pet, i) in profile.pets" :key="i" class="crm-row">
              <strong>{{ pet.name }}</strong>
              <small>{{ speciesLabels[pet.species] || pet.species }} · {{ pet.identityNumber || '未签发证' }}</small>
            </div>
          </div>

          <div class="crm-section">
            <h3>最近订单（{{ profile.orders.length }}）</h3>
            <p v-if="!profile.orders.length" class="crm-muted">暂无商城订单</p>
            <div v-for="o in profile.orders.slice(0, 5)" :key="o.id" class="crm-order">
              <strong>{{ o.title || '商品订单' }}</strong>
              <div class="crm-order-meta">
                <span>{{ o.pointsSpent ? o.pointsSpent + ' 积分' : money(o.totalCents) }}</span>
                <small>{{ orderLabels[o.status] || o.status }}</small>
              </div>
            </div>
          </div>
        </template>
        <p v-else class="crm-muted">暂无更多档案信息</p>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.support-inbox {
  display: grid; grid-template-columns: minmax(250px, 28%) minmax(0, 1fr);
  height: calc(100dvh - 166px); min-height: 460px; max-height: 820px; overflow: hidden;
}
.support-inbox.has-crm { grid-template-columns: minmax(240px, 26%) minmax(0, 1fr) 268px; }
.threads, .conversation, .crm-panel { display: flex; min-width: 0; min-height: 0; flex-direction: column; }
.threads { border-right: 1px solid #e6ede8; background: #ffffff; }
.crm-panel { border-left: 1px solid #e6ede8; background: #fbfdfb; }
.inbox-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  min-height: 54px; padding: 9px 15px; border-bottom: 1px solid #e8efea; background: #fafcfb;
}
.inbox-head h2 { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 14px; font-weight: 680; color: #192d24; overflow-wrap: anywhere; }
.head-tools { display: flex; gap: 6px; }
.bell-on { color: #1d6449 !important; border-color: #c2decb !important; background: #eef7f1 !important; }
.thread-count { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: #e8f3ec; color: #1a5c42; font-size: 11px; font-weight: 700; }
.support-inbox small { color: #75877c; }
.thread-list, .history, .crm-body { flex: 1; min-height: 0; overflow: auto; }
.thread { display: grid; gap: 5px; width: 100%; padding: 12px 15px; border: 0; border-bottom: 1px solid #eff3f0; background: #ffffff; color: inherit; text-align: left; cursor: pointer; transition: background 0.14s; }
.thread:hover { background: #f6faf8; }
.thread[aria-pressed='true'] { background: #ebf5ee; box-shadow: inset 3px 0 #1d6449; }
.thread-line, .page-controls { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.thread-line strong { font-size: 14px; color: #182b22; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #54665b; font-size: 13px; }
.reply-state { flex: none; padding: 2px 8px; border-radius: 999px; background: #edf2ef; color: #5c6e63; font-size: 11px; font-weight: 600; }
.reply-state.pending { background: #fff3dd; color: #9a5814; }
.page-controls { padding: 10px 14px; border-top: 1px solid #eef2ef; }

.history { padding: 18px 20px; background: #f6f9f7; }
.history-action { display: block; margin: 0 auto 12px; padding: 5px 12px; border: 1px solid #dce6e0; border-radius: 999px; background: #ffffff; color: #1d6449; font-size: 12px; cursor: pointer; }
.message { display: flex; flex-direction: column; align-items: flex-start; margin-bottom: 14px; }
.message.mine { align-items: flex-end; }
.message p { max-width: 84%; margin: 5px 0 0; padding: 10px 14px; border-radius: 4px 14px 14px 14px; border: 1px solid #e6ede8; background: #ffffff; color: #1d3128; font-size: 14px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; box-shadow: 0 1px 2px rgba(16, 40, 29, 0.03); }
.message.mine p { border-radius: 14px 4px 14px 14px; border-color: #cde3d5; background: #e6f4eb; color: #123e2c; }

.reply-form { display: grid; gap: 8px; padding: 12px 16px; border-top: 1px solid #e6ede8; background: #ffffff; }
.quick-reply-bar { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
.quick-reply-bar::-webkit-scrollbar { display: none; }
.quick-chip {
  flex: none; padding: 4px 10px; border-radius: 999px; border: 1px solid #dce6e0; background: #f5faf7;
  color: #375746; font: inherit; font-size: 11px; cursor: pointer; transition: all 0.14s;
}
.quick-chip:hover { border-color: #1d6449; background: #e7f4ec; color: #144f38; }
.reply-form textarea { width: 100%; min-height: 58px; max-height: 130px; padding: 9px 11px; border: 1px solid #d8e2dc; border-radius: 10px; font: inherit; font-size: 13px; resize: vertical; }
.reply-form textarea:focus { border-color: #1d6449; box-shadow: 0 0 0 3px rgba(29, 100, 73, 0.11); outline: none; }
.reply-form button[type='submit'], .reply-form > .admin-primary { justify-self: end; }

.empty-state { display: grid; place-items: center; align-content: center; gap: 6px; height: 100%; min-height: 220px; padding: 24px; text-align: center; }
.empty-dot { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 12px; background: #eef4f0; color: #567362; font-size: 19px; margin-bottom: 4px; }
.empty-state p { margin: 0; font-size: 14px; font-weight: 560; color: #475a4f; }
.empty-state small { font-size: 12px; color: #7c8e83; }
.unselected { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 32px; background: #f8fbf9; text-align: center; }
.unselected-icon { display: grid; place-items: center; width: 54px; height: 54px; border-radius: 16px; background: #e8f3ec; color: #1d6449; font-size: 24px; margin-bottom: 4px; }
.unselected strong { font-size: 15px; font-weight: 660; color: #20362c; }
.unselected p { margin: 0; max-width: 300px; font-size: 13px; line-height: 1.55; color: #6e8176; }

/* 客户档案侧栏 */
.crm-body { padding: 14px; display: flex; flex-direction: column; gap: 14px; }
.crm-card { padding: 12px 13px; border-radius: 11px; background: #ffffff; border: 1px solid #e4ece7; display: grid; gap: 5px; }
.crm-card strong { font-size: 14px; color: #162820; }
.crm-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 6px; padding-top: 8px; border-top: 1px solid #eef2ef; font-size: 11px; color: #6b7d72; }
.crm-kpis b { display: block; margin-top: 2px; font-size: 13px; color: #154e38; }
.crm-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 4px; }
.crm-tag { padding: 2px 8px; border-radius: 999px; background: #eaf5ed; color: #1a5b41; font-size: 11px; font-weight: 600; }
.crm-section h3 { margin: 0 0 8px; font-size: 12px; font-weight: 680; color: #5b6e63; }
.crm-row, .crm-order { padding: 8px 10px; border-radius: 8px; background: #fff; border: 1px solid #e8efea; margin-bottom: 6px; font-size: 12px; }
.crm-row strong, .crm-order strong { display: block; color: #1c3027; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crm-order-meta { display: flex; justify-content: space-between; margin-top: 4px; color: #195f44; font-weight: 600; }
.crm-muted { margin: 0; font-size: 12px; color: #7a8d82; }

@media (max-width: 1120px) {
  .support-inbox.has-crm { grid-template-columns: minmax(230px, 31%) minmax(0, 1fr); }
  .crm-panel { display: none; }
}
@media (max-width: 740px) {
  .support-inbox, .support-inbox.has-crm { grid-template-columns: 1fr; grid-template-rows: minmax(140px, 34%) minmax(0, 1fr); height: 74vh; }
  .threads { border-right: 0; border-bottom: 1px solid #e6ede8; }
}
</style>
