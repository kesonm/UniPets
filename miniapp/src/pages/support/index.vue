<script setup lang="ts">
import { nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { onHide, onShow, onUnload } from '@dcloudio/uni-app'
import { SupportConversation, messageTime } from '../../../../src/lib/support-conversation'
import { api, user } from '../../lib/client'
import { useTabPage } from '../../lib/tab-page'
import LoginDialog from '../../components/LoginDialog.vue'
import UiIcon from '../../components/UiIcon.vue'

const endpoint = '/h5/support/messages'
useTabPage('pages/support/index')
const newChat = () => reactive(new SupportConversation(query => api(endpoint + query), input => api(endpoint, 'POST', input)))
const chat = shallowRef<ReturnType<typeof newChat> | null>(null)
const loginOpen = ref(false)
const questions = [
  { id: 'orders', icon: 'account-orders', title: '如何查询订单和售后？', answer: '平台订单可在「我的订单」查询，商家外链的订单由商家处理。' },
  { id: 'privacy', icon: 'account-pets', title: '谁能看到我的宠物资料？', answer: '上传的照片、健康记录和纪念馆默认仅账号内可见。公开动态、交友档案和创作由你确认发布。' },
]
const openQuestion = ref('')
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
watch(() => keyboardHeight.value > 0 || loginOpen.value, (open, _, onCleanup) => {
  if (!open) return
  const pages = getCurrentPages<{getTabBar?(): {setData(data:{overlayOpen:boolean}):void}}>()
  const bar = pages[pages.length - 1]?.getTabBar?.()
  bar?.setData({overlayOpen:true})
  onCleanup(() => bar?.setData({overlayOpen:false}))
}, {flush:'sync'})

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
          <view class="welcome-hero">
            <image class="welcome-portrait" src="/static/example-nap.jpg" mode="aspectFill" aria-hidden="true" />
            <view class="welcome-shade" />
            <view class="welcome-intro">
              <text class="welcome-title">有什么需要</text>
              <text class="welcome-title">帮忙的？</text>
              <text class="welcome-copy">留言后，可在这里查看回复。</text>
            </view>
          </view>
          <text class="faq-heading">常见问题</text>
          <view class="faq-list">
            <view v-for="question in questions" :key="question.id" class="faq-item">
              <button class="faq-toggle" :aria-expanded="openQuestion === question.id"
                @tap="openQuestion = openQuestion === question.id ? '' : question.id">
                <view class="topic-icon" :class="question.id"><UiIcon :name="question.icon" :size="19" /></view>
                <text>{{ question.title }}</text><view class="chevron" :class="{ expanded: openQuestion === question.id }" />
              </button>
              <text v-if="openQuestion === question.id" class="faq-answer">{{ question.answer }}</text>
            </view>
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
.support-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 500px;
  height: 100vh;
  margin: 0 auto;
  background: #f8f7f1;
  color: #223f36;
}
.history { flex: 1; height: 0; min-height: 0; }
.history-inner { padding: 15px 16px 20px; }
.welcome-hero {
  position: relative;
  display: flex;
  align-items: center;
  overflow: hidden;
  min-height: 166px;
  padding: 21px 20px;
  border-radius: 19px;
  background: #f9e2a7;
}
.welcome-portrait,
.welcome-shade { position: absolute; top: 0; right: 0; height: 100%; }
.welcome-portrait { width: 61%; }
.welcome-shade {
  left: 0;
  background: linear-gradient(90deg, #fae4ae 0%, #fae4ae 34%, rgba(250, 228, 174, .91) 43%, rgba(250, 228, 174, 0) 65%);
}
.welcome-intro { position: relative; width: 56%; }
.welcome-title {
  display: block;
  font-size: 28px;
  font-weight: 800;
  letter-spacing: -.9px;
  line-height: 1.18;
}
.welcome-copy {
  display: block;
  margin-top: 10px;
  color: #495843;
  font-size: 12px;
  line-height: 1.6;
}
.faq-heading { display: block; margin: 26px 3px 11px; font-size: 19px; font-weight: 750; }
.faq-list { overflow: hidden; padding: 0 14px; border: 1px solid #e6e5da; border-radius: 16px; background: #fffefa; }
.faq-item + .faq-item { border-top: 1px solid #eceae2; }
.faq-toggle {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  min-height: 61px;
  margin: 0;
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: #2f4038;
  font-size: 14px;
  font-weight: 600;
  text-align: left;
}
.topic-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 33px;
  height: 33px;
  border-radius: 11px;
  background: #f9e8d7;
}
.topic-icon.privacy { background: #e3ebe1; }
.chevron {
  flex: none;
  width: 7px;
  height: 7px;
  margin: 0 4px 0 auto;
  border-right: 1.6px solid #77857b;
  border-bottom: 1.6px solid #77857b;
  transform: translateY(-2px) rotate(45deg);
}
.chevron.expanded { transform: translateY(2px) rotate(225deg); }
.faq-answer { display: block; padding: 0 8px 16px 44px; color: #54625b; font-size: 13px; line-height: 1.75; }
.status-text { display: block; padding: 20px 0; color: #66736b; font-size: 13px; text-align: center; }
.earlier, .retry { padding: 7px 9px; border: 0; background: transparent; color: #355747; font-size: 12px; }
.earlier { display: block; margin: 0 auto 10px; }
.message { display: flex; flex-direction: column; align-items: flex-start; margin: 0 0 16px; }
.message.outgoing { align-items: flex-end; }
.message-meta { margin: 0 3px 5px; color: #68756d; font-size: 11px; }
.bubble {
  max-width: 83%;
  padding: 10px 14px;
  border: 1px solid #e3e4d9;
  border-radius: 4px 16px 16px;
  background: #fffefa;
  color: #263d34;
  font-size: 15px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.outgoing .bubble { border-color: #d8e2d3; border-radius: 16px 4px 16px 16px; background: #e0e9db; }
.composer {
  flex: none;
  padding: 12px 16px calc(65px + env(safe-area-inset-bottom, 0px));
  background: #f8f7f1;
}
.composer.keyboard-open { padding-bottom: 10px; }
.compose-row {
  display: flex;
  align-items: flex-end;
  gap: 5px;
  padding: 5px;
  border: 1px solid #d9dfd2;
  border-radius: 16px;
  background: #fffefa;
}
.draft {
  flex: 1;
  width: 0;
  min-width: 0;
  min-height: 38px;
  max-height: 110px;
  margin: 0;
  padding: 7px 9px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  font-size: 15px;
  line-height: 24px;
}
.send { flex: none; min-height: 38px; margin: 0; padding: 8px 17px; border: 0; border-radius: 11px; background: #264e42; color: white; font-size: 14px; }
.send[disabled] { opacity: 1; background: #e7ebe1; color: #66776a; }
.guest-login { width: 100%; min-height: 45px; border-radius: 13px; line-height: 29px; }
.notice, .send-error { padding: 6px 16px; color: #97472e; font-size: 12px; }
.notice { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; background: #fbedde; }
.send-error { display: block; }
</style>
