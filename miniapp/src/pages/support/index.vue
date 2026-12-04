<script setup lang="ts">
import { nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { onHide, onShow, onUnload } from '@dcloudio/uni-app'
import { SupportConversation, messageTime } from '../../../../src/lib/support-conversation'
import { api, user } from '../../lib/client'
import LoginDialog from '../../components/LoginDialog.vue'
import UiIcon from '../../components/UiIcon.vue'

const endpoint = '/h5/support/messages'
const newChat = () => reactive(new SupportConversation(query => api(endpoint + query), input => api(endpoint, 'POST', input)))
const chat = shallowRef<ReturnType<typeof newChat> | null>(null)
const loginOpen = ref(false)
const faq = ref(false)
const anchor = ref('')
const keyboardHeight = ref(0)
const windowHeight = ref(0)
let followLatest = true
let lastTop = 0
let visible = false
let timer: ReturnType<typeof setInterval> | undefined

watch(() => user.value?.id, owner => {
  chat.value = owner ? newChat() : null
  anchor.value = ''
  followLatest = true
  lastTop = 0
  if (visible) void chat.value?.refresh()
}, { immediate: true })

onShow(() => {
  visible = true
  windowHeight.value = uni.getWindowInfo().windowHeight
  void chat.value?.refresh()
  clearInterval(timer)
  timer = setInterval(() => { void chat.value?.refresh() }, 10000)
})
function stop() {
  visible = false
  keyboardHeight.value = 0
  clearInterval(timer)
}
onHide(stop)
onUnload(stop)

async function jump(id: number) {
  anchor.value = ''
  await nextTick()
  anchor.value = 'msg-' + id
}
watch(() => chat.value?.messages[chat.value.messages.length - 1]?.id, id => {
  if (id && followLatest && visible) void jump(id)
}, { flush: 'post' })
function scroll(event: {detail:{scrollTop:number}}) {
  if (event.detail.scrollTop < lastTop - 4) followLatest = false
  lastTop = event.detail.scrollTop
}
async function earlier() {
  const current = chat.value
  const first = current?.messages[0]?.id
  if (!current || !first) return
  followLatest = false
  await current.earlier()
  if (current === chat.value) await jump(first)
}
async function send() {
  const current = chat.value
  if (!current) return
  followLatest = true
  if (await current.send() && current === chat.value) await jump(current.messages[current.messages.length - 1].id)
}
</script>

<template>
  <view class="support-page" :style="keyboardHeight && windowHeight ? { height: Math.max(120, windowHeight - keyboardHeight) + 'px' } : {}">
    <scroll-view class="history" scroll-y :scroll-into-view="anchor" :lower-threshold="32" @scroll="scroll" @scrolltolower="followLatest = true">
      <view class="history-inner">
        <view v-if="!chat || (chat.ready && !chat.messages.length)" class="welcome">
          <view class="welcome-icon"><UiIcon name="account-help" :size="28" /></view>
          <text class="welcome-title">有什么需要帮忙的？</text>
          <text class="welcome-copy">把问题发给平台客服，回复会显示在这里。</text>
          <button class="faq-toggle" :aria-expanded="faq" @tap="faq = !faq">常见问题 {{ faq ? '收起' : '展开' }}</button>
          <view v-if="faq" class="faq-answers">
            <text class="faq-title">购物和售后</text>
            <text>平台订单可在「我的订单」查询，商家外链的订单由商家处理。</text>
            <text class="faq-title">宠物资料</text>
            <text>上传的照片、健康记录和纪念馆默认仅账号内可见。公开动态、交友档案和创作由你确认发布。</text>
          </view>
        </view>
        <text v-if="chat && !chat.ready && chat.refreshing" class="status-text">正在读取对话…</text>
        <button v-if="chat?.hasEarlier" class="earlier" :disabled="chat.loadingEarlier" @tap="earlier">查看更早消息</button>
        <view v-for="msg in chat?.messages" :id="'msg-' + msg.id" :key="msg.id" class="message" :class="{'outgoing':msg.sender === 'user'}">
          <text class="message-meta">{{ msg.sender === 'user' ? '我' : '平台客服' }} · {{ messageTime(msg.createdAt) }}</text>
          <text class="bubble" user-select>{{ msg.body }}</text>
        </view>
      </view>
    </scroll-view>
    <view v-if="chat?.readError" class="notice">
      <text>{{ chat.readError }}</text><button class="retry" @tap="chat.refresh()">重新读取</button>
    </view>
    <view class="composer" :class="{'keyboard-open':keyboardHeight > 0}">
      <template v-if="chat">
        <text v-if="chat.sendError" class="send-error" role="alert">{{ chat.sendError }}</text>
        <view class="compose-row">
          <textarea id="support-draft" v-model="chat.draft" class="draft" maxlength="1000" auto-height :adjust-position="false"
            :show-confirm-bar="false" placeholder="输入想咨询的问题…" aria-label="客服消息"
            @keyboardheightchange="keyboardHeight = $event.detail.height" />
          <button id="support-send" class="send" :disabled="chat.sending || !chat.draft.trim()" @tap="send">{{ chat.sending ? '发送中' : '发送' }}</button>
        </view>
      </template>
      <button v-else id="support-login" class="send guest-login" @tap="loginOpen = true">微信登录后留言</button>
    </view>
    <LoginDialog v-if="loginOpen" id="support-login-dialog" @close="loginOpen = false" />
  </view>
</template>

<style scoped>
.support-page { display: flex; flex-direction: column; max-width: 500px; height: 100vh; margin: 0 auto; background: var(--canvas); }
.history { flex: 1; height: 0; min-height: 0; }
.history-inner { padding: 14px 16px 18px; }
.welcome { display: flex; flex-direction: column; align-items: center; padding: 11vh 12px 24px; text-align: center; }
.welcome-icon { display: flex; align-items: center; justify-content: center; width: 58px; height: 58px; margin-bottom: 14px; border-radius: 20px; background: var(--accent-soft); }
.welcome-title { font-size: 20px; font-weight: 700; color: var(--ink); }
.welcome-copy, .status-text { margin-top: 8px; color: var(--muted); font-size: 13px; }
.status-text { display: block; text-align: center; }
.faq-toggle, .earlier, .retry { padding: 7px 9px; border: 0; background: transparent; color: var(--accent-ink); font-size: 12px; }
.faq-toggle { margin-top: 12px; }
.faq-answers { display: flex; flex-direction: column; gap: 6px; width: 100%; margin-top: 10px; padding: 14px; border-radius: 12px; background: var(--paper); color: var(--muted); font-size: 13px; text-align: left; }
.faq-title { color: var(--ink); font-weight: 650; }
.earlier { display: block; margin: 0 auto 10px; }
.message { display: flex; flex-direction: column; align-items: flex-start; margin: 0 0 15px; }
.message.outgoing { align-items: flex-end; }
.message-meta { margin: 0 3px 4px; color: var(--muted); font-size: 11px; }
.bubble { max-width: 83%; padding: 10px 13px; border-radius: 3px 15px 15px 15px; background: var(--paper); color: var(--ink); font-size: 15px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.outgoing .bubble { border-radius: 15px 3px 15px 15px; background: var(--accent-soft); }
.composer { flex: none; padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px)); border-top: 1px solid var(--border); background: var(--paper); }
.composer.keyboard-open { padding-bottom: 10px; }
.compose-row, .notice { display: flex; align-items: flex-end; gap: 8px; }
.draft { flex: 1; width: 0; min-width: 0; min-height: 42px; max-height: 110px; margin: 0; padding: 9px 12px; border: 0; border-radius: 12px; background: var(--canvas); font-size: 15px; line-height: 24px; }
.send { flex: none; min-height: 42px; margin: 0; padding: 8px 17px; border: 0; border-radius: 12px; background: var(--accent-strong); color: #fff; font-size: 14px; }
.guest-login { width: 100%; }
.notice, .send-error { padding: 4px 10px; color: #98482f; font-size: 12px; }
.notice { align-items: center; justify-content: space-between; }
.send-error { display: block; }
</style>
