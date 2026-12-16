<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { ChatDotRound, Refresh } from '@element-plus/icons-vue'
import { api } from '../lib/api'
import { messageTime, SupportConversation, type SupportThread } from '../lib/support-conversation'

const endpoint = '/admin/support/conversations'
function conversationFor(id: string) {
  const path = endpoint + '/' + encodeURIComponent(id) + '/messages'
  return reactive(new SupportConversation(query => api(path + query), body => api(path, { method: 'POST', body })))
}
const threads = ref<SupportThread[]>([])
const selected = ref<SupportThread | null>(null)
const chat = shallowRef<ReturnType<typeof conversationFor> | null>(null)
const historyBox = ref<HTMLElement>()
const cursors = ref<number[]>([])
const hasMore = ref(false)
const busy = ref(false)
const listError = ref('')
let revision = 0
let timer: ReturnType<typeof setInterval> | undefined
let followLatest = true

function open(thread: SupportThread) {
  if (thread.userId === selected.value?.userId) return
  selected.value = thread
  followLatest = true
  chat.value = conversationFor(thread.userId)
  void chat.value.refresh()
}
async function load() {
  const request = ++revision
  const before = cursors.value[cursors.value.length - 1]
  busy.value = true
  try {
    const data = await api<{ conversations: SupportThread[]; hasMore: boolean }>(endpoint + (before ? '?before=' + before : ''))
    if (request !== revision) return
    threads.value = data.conversations
    hasMore.value = data.hasMore
    listError.value = ''
    const current = threads.value.find(thread => thread.userId === selected.value?.userId)
    if (current) selected.value = current
    if (!selected.value && threads.value[0]) open(threads.value[0])
  } catch (error) {
    if (request === revision) listError.value = error instanceof Error ? error.message : '未能读取会话'
  } finally { if (request === revision) busy.value = false }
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
watch(() => chat.value?.messages[chat.value.messages.length - 1]?.id, async () => {
  await nextTick()
  if (followLatest && historyBox.value) historyBox.value.scrollTop = historyBox.value.scrollHeight
}, { flush: 'post' })
async function reply() {
  const current = chat.value
  if (!current) return
  followLatest = true
  if (await current.send()) void load()
}
function onVisible() { if (!document.hidden) refresh() }
onMounted(() => {
  refresh()
  timer = setInterval(onVisible, 10000)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  revision++
  clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <section class="admin-panel support-inbox" aria-label="客服消息">
    <aside class="threads">
      <header class="inbox-head">
        <h2>会话列表 <span v-if="threads.length" class="thread-count">{{ threads.length }}</span></h2>
        <button type="button" class="admin-button admin-icon-button" title="刷新会话" aria-label="刷新客服消息" :disabled="busy" @click="refresh"><el-icon><Refresh /></el-icon></button>
      </header>
      <p v-if="listError" class="admin-error" role="alert">{{ listError }}</p>
      <div class="thread-list">
        <button v-for="thread in threads" :key="thread.userId" class="thread" :aria-pressed="selected?.userId === thread.userId" @click="open(thread)">
          <span class="thread-line"><strong>{{ thread.displayName }}</strong><span class="reply-state" :class="{pending:thread.lastSender==='user'}">{{ thread.lastSender === 'user' ? '待回复' : '已回复' }}</span></span>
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
      <header class="inbox-head"><h2>{{ selected.displayName }}</h2><small>ID {{ selected.publicId }}</small></header>
      <div ref="historyBox" class="history" aria-label="对话记录" @scroll="scroll">
        <button v-if="chat.hasEarlier" class="history-action" :disabled="chat.loadingEarlier" @click="earlier">查看更早消息</button>
        <div v-for="msg in chat.messages" :key="msg.id" class="message" :class="{mine:msg.sender==='admin'}">
          <small>{{ msg.sender === 'admin' ? '平台客服' : selected.displayName }} · {{ messageTime(msg.createdAt) }}</small>
          <p>{{ msg.body }}</p>
        </div>
        <p v-if="chat.readError" class="admin-error" role="alert">{{ chat.readError }} <button class="history-action" @click="chat.refresh()">重试</button></p>
      </div>
      <form class="reply-form" @submit.prevent="reply">
        <label for="support-reply">回复 {{ selected.displayName }}</label>
        <textarea id="support-reply" v-model="chat.draft" maxlength="1000" rows="2" placeholder="输入回复内容…" />
        <p v-if="chat.sendError" class="admin-error" role="alert">{{ chat.sendError }}</p>
        <button class="admin-button admin-primary" :disabled="chat.sending || !chat.draft.trim()">{{ chat.sending ? '发送中…' : '发送回复' }}</button>
      </form>
    </div>
    <div v-else class="unselected">
      <span class="unselected-icon"><el-icon><ChatDotRound /></el-icon></span>
      <strong>选择左侧会话查看消息</strong>
      <p>用户在小程序内发起的客服咨询将在此实时同步，支持直接回复</p>
    </div>
  </section>
</template>

<style scoped>
.support-inbox { display: grid; grid-template-columns: minmax(260px,31%) minmax(0,1fr); height: calc(100dvh - 166px); min-height: 460px; max-height: 820px; overflow: hidden; }
.threads, .conversation { display: flex; min-width: 0; min-height: 0; flex-direction: column; }
.threads { border-right: 1px solid #e6ede8; background: #ffffff; }
.inbox-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 56px; padding: 10px 16px; border-bottom: 1px solid #e8efea; background: #fafcfb; }
.inbox-head h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 14px; font-weight: 680; color: #192d24; overflow-wrap: anywhere; }
.thread-count { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: #e8f3ec; color: #1a5c42; font-size: 11px; font-weight: 700; }
.support-inbox small { color: #75877c; }
.thread-list, .history { flex: 1; min-height: 0; overflow: auto; }
.thread { display: grid; gap: 5px; width: 100%; padding: 13px 16px; border: 0; border-bottom: 1px solid #eff3f0; background: #ffffff; color: inherit; text-align: left; cursor: pointer; transition: background 0.14s; }
.thread:hover { background: #f6faf8; }
.thread[aria-pressed=true] { background: #ebf5ee; box-shadow: inset 3px 0 #1d6449; }
.thread-line, .page-controls { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.thread-line strong { font-size: 14px; color: #182b22; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #54665b; font-size: 13px; }
.reply-state { flex: none; padding: 2px 8px; border-radius: 999px; background: #edf2ef; color: #5c6e63; font-size: 11px; font-weight: 600; }
.reply-state.pending { background: #fff3dd; color: #9a5814; }
.page-controls { padding: 10px 14px; border-top: 1px solid #eef2ef; }
.history { padding: 18px 22px; background: #f6f9f7; }
.history-action { display: block; margin: 0 auto 12px; padding: 5px 12px; border: 1px solid #dce6e0; border-radius: 999px; background: #ffffff; color: #1d6449; font-size: 12px; cursor: pointer; }
.history-action:hover { background: #edf6f0; }
.message { display: flex; flex-direction: column; align-items: flex-start; margin-bottom: 14px; }
.message.mine { align-items: flex-end; }
.message p { max-width: 82%; margin: 5px 0 0; padding: 10px 14px; border-radius: 4px 14px 14px 14px; border: 1px solid #e6ede8; background: #ffffff; color: #1d3128; font-size: 14px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; box-shadow: 0 1px 2px rgba(16, 40, 29, 0.03); }
.message.mine p { border-radius: 14px 4px 14px 14px; border-color: #cde3d5; background: #e6f4eb; color: #123e2c; }
.reply-form { display: grid; gap: 8px; padding: 14px 18px; border-top: 1px solid #e6ede8; background: #ffffff; }
.reply-form label { font-size: 12px; font-weight: 640; color: #5c6e63; }
.reply-form textarea { width: 100%; min-height: 62px; max-height: 140px; padding: 10px 12px; border: 1px solid #d8e2dc; border-radius: 10px; font: inherit; font-size: 13px; resize: vertical; }
.reply-form textarea:focus { border-color: #1d6449; box-shadow: 0 0 0 3px rgba(29, 100, 73, 0.11); outline: none; }
.reply-form button { justify-self: end; }
.empty-state { display: grid; place-items: center; align-content: center; gap: 6px; height: 100%; min-height: 220px; padding: 24px; text-align: center; }
.empty-dot { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 12px; background: #eef4f0; color: #567362; font-size: 19px; margin-bottom: 4px; }
.empty-state p { margin: 0; font-size: 14px; font-weight: 560; color: #475a4f; }
.empty-state small { font-size: 12px; color: #7c8e83; }
.unselected { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 32px; background: #f8fbf9; text-align: center; }
.unselected-icon { display: grid; place-items: center; width: 54px; height: 54px; border-radius: 16px; background: #e8f3ec; color: #1d6449; font-size: 24px; margin-bottom: 4px; }
.unselected strong { font-size: 15px; font-weight: 660; color: #20362c; }
.unselected p { margin: 0; max-width: 300px; font-size: 13px; line-height: 1.55; color: #6e8176; }
@media (max-width:740px) {
  .support-inbox { grid-template-columns: 1fr; grid-template-rows: minmax(140px,34%) minmax(0,1fr); height: 74vh; }
  .threads { border-right: 0; border-bottom: 1px solid #e6ede8; }
  .inbox-head { min-height: 44px; padding: 8px 12px; }
  .thread { padding: 10px 12px; }
}
</style>
