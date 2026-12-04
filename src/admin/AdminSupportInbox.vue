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
        <h2>客服消息</h2>
        <button type="button" class="admin-button admin-icon-button" aria-label="刷新客服消息" :disabled="busy" @click="refresh"><el-icon><Refresh /></el-icon></button>
      </header>
      <p v-if="listError" class="admin-error" role="alert">{{ listError }}</p>
      <div class="thread-list">
        <button v-for="thread in threads" :key="thread.userId" class="thread" :aria-pressed="selected?.userId === thread.userId" @click="open(thread)">
          <span class="thread-line"><strong>{{ thread.displayName }}</strong><span class="reply-state" :class="{pending:thread.lastSender==='user'}">{{ thread.lastSender === 'user' ? '待回复' : '已回复' }}</span></span>
          <span class="preview">{{ thread.preview }}</span>
          <small>ID {{ thread.publicId }} · {{ messageTime(thread.updatedAt) }}</small>
        </button>
        <p v-if="!threads.length && !listError" class="empty-state">{{ busy ? '正在读取会话…' : '暂无客服留言' }}</p>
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
    <div v-else class="unselected"><el-icon><ChatDotRound /></el-icon><p>选择会话查看消息</p></div>
  </section>
</template>

<style scoped>
.support-inbox { display: grid; grid-template-columns: minmax(220px,32%) minmax(0,1fr); height: clamp(440px,68vh,780px); overflow: hidden; }
.threads, .conversation { display: flex; min-width: 0; min-height: 0; flex-direction: column; }
.threads { border-right: 1px solid var(--admin-border,#dfe4db); }
.inbox-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 60px; padding: 12px 18px; border-bottom: 1px solid #e4e8df; }
.inbox-head h2 { margin: 0; font-size: 16px; overflow-wrap: anywhere; }
.support-inbox small, .empty-state, .unselected { color: #65705f; }
.thread-list, .history { flex: 1; min-height: 0; overflow: auto; }
.thread { display: grid; gap: 5px; width: 100%; padding: 12px 16px; border: 0; border-bottom: 1px solid #e9ece6; background: white; color: inherit; text-align: left; cursor: pointer; }
.thread[aria-pressed=true] { background: #edf3e7; box-shadow: inset 3px 0 #587a46; }
.thread-line, .page-controls { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.thread-line strong, .preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.reply-state { flex: none; color: #687064; font-size: 11px; }
.reply-state.pending { color: #865b16; font-weight: 650; }
.preview { color: #43503e; font-size: 13px; }
.page-controls { padding: 8px; }
.history { padding: 14px 20px; background: #f7f8f5; }
.history-action { display: block; margin: 0 auto 10px; border: 0; background: transparent; color: #476339; cursor: pointer; }
.message { display: flex; flex-direction: column; align-items: flex-start; margin-bottom: 14px; }
.message.mine { align-items: flex-end; }
.message p { max-width: 85%; margin: 4px 0 0; padding: 9px 13px; border-radius: 3px 13px 13px; background: #fff; white-space: pre-wrap; overflow-wrap: anywhere; }
.message.mine p { border-radius: 13px 3px 13px 13px; background: #e2ecd9; }
.reply-form { display: grid; gap: 8px; padding: 14px 18px; border-top: 1px solid #e0e5dc; }
.reply-form label { font-weight: 600; }
.reply-form textarea { width: 100%; min-height: 56px; max-height: 140px; padding: 8px 10px; border: 1px solid #cdd7c8; border-radius: 8px; font: inherit; resize: vertical; }
.reply-form button { justify-self: end; }
.empty-state, .unselected { padding: 20px; text-align: center; }
.unselected { align-self: center; }
@media (max-width:700px) {
  .support-inbox { grid-template-columns: 1fr; grid-template-rows: minmax(120px,30%) minmax(0,1fr); height: 76vh; }
  .threads { border-right: 0; border-bottom: 1px solid #dfe4db; }
  .inbox-head { min-height: 40px; padding: 7px 12px; }
  .thread { padding: 8px 12px; }
}
</style>
