<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { PersonalContentItem, PersonalContentTab } from '../../../../src/h5/types'
import { institutionContent } from '../../../../shared/institutions.mjs'
import { activityImage } from '../../lib/activities'
import { educationTaskCover } from '../../lib/education'
import { institutionImage } from '../../lib/institutions'
import { money } from '../../lib/cart'
import { api, go, productCover, publicImage, servicePostImage, user } from '../../lib/client'
import { pageLoad, submitAction } from '../../lib/page'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import StoreLink from '../../components/StoreLink.vue'
import UiIcon from '../../components/UiIcon.vue'

const labels = {
  published: { title: '我的发布', empty: '暂无发布' },
  likes: { title: '我的点赞', empty: '暂无点赞' },
  favorites: { title: '我的收藏', empty: '暂无收藏' },
  receivedLikes: { title: '收到的赞', empty: '你的内容暂未收到点赞' },
}
const kindMeta = {
  post: { label: '动态', icon: 'picture' },
  service: { label: '服务', icon: 'entry-services' },
  story: { label: '创作', icon: 'entry-stories' },
  product: { label: '商品', icon: 'entry-shop' },
  catalog: { label: '机构项目', icon: 'account-published' },
  job: { label: '招聘', icon: 'entry-jobs' },
  task: { label: '学习任务', icon: 'entry-education' },
  activity: { label: '线下活动', icon: 'account-appointments' },
}
const kindLabel = (item: PersonalContentItem) => (item.contentType && institutionContent[item.contentType]?.label) || kindMeta[item.kind].label
const reviewing=ref(false)
const states={approved:'已通过',pending:'待审核',blocked:'平台下架',rejected:'未通过',withdrawn:'已撤回'}
interface Review {editableText?:string|null;id:number;revision:number;state:keyof typeof states;title:string;submittedAt:string;reason:string;label:string}
const reviews=ref<Review[]>([])
function nextReviews(){void run(()=>fetchPage(page.value+1))}
const correction=ref<{id:number;title:string;text:string}|null>(null)
function amend(item:Review){
  correction.value={id:item.id,title:item.title,text:item.editableText??''}
}
function appeal(item:Review){
  const edit=correction.value?.id===item.id?{title:correction.value.title,text:correction.value.text}:undefined
  if(edit&&!edit.title.trim()){uni.showToast({title:'请填写标题',icon:'none'});return}
  uni.showModal({title:'提交复核',editable:true,placeholderText:'填写复核说明',success(result){
    if(!result.confirm||!result.content?.trim())return
    void run(async()=>{
      await api('/h5/moderation/'+item.id+'/resubmit','POST',{revision:item.revision,note:result.content!.trim(),edit})
      correction.value=null
      await fetchPage(1)
    })
  }})
}
const tab = ref<PersonalContentTab>('published')
const items = ref<PersonalContentItem[]>([])
const page = ref(1)
const more = ref(false)
let version = 0

onLoad(options => {
  reviewing.value=options?.tab==='reviews'
  if (options?.tab === 'likes' || options?.tab === 'favorites' || options?.tab === 'receivedLikes') {
    tab.value = options.tab
  }
  uni.setNavigationBarTitle({ title: reviewing.value ? "审核进度" : labels[tab.value].title })
})

async function fetchPage(number: number) {
  const current = ++version
  if (!user.value) return
  if(reviewing.value){
    const result=await api<{items:Review[];hasMore:boolean}>('/h5/moderation?page='+number)
    if(current!==version)return
    reviews.value=number===1?result.items:reviews.value.concat(result.items)
    page.value=number;more.value=result.hasMore
    return
  }
  const result = await api<{ items: PersonalContentItem[]; hasMore: boolean }>(
    '/h5/posts/mine?tab=' + tab.value + '&page=' + number,
  )
  if (current !== version) return
  const existing = new Set(items.value.map(item => item.kind + '/' + item.id))
  items.value =
    number === 1
      ? result.items
      : items.value.concat(result.items.filter(item => !existing.has(item.kind + '/' + item.id)))
  more.value = result.hasMore
  page.value = number
}

const { loading, error, refresh } = pageLoad(
  () => fetchPage(1),
  () => {
    reviews.value=[]
    items.value = []
    more.value = false
    page.value = 1
    version++
  },
)
const { run, busy, error: actionError } = submitAction()

function coverUrl(item: PersonalContentItem) {
  if (!item.hasImage || !item.visible) return ''
  if (item.kind === 'post') return publicImage('/h5/posts/' + item.id + '/image')
  if (item.kind === 'story') return publicImage('/h5/stories/' + item.id + '/cover')
  if (item.kind === 'product') return productCover(item.id)
  if (item.kind === 'catalog') return institutionImage(item.id, 1)
  if (item.kind === 'job') return publicImage('/h5/jobs/' + item.id + '/images/1')
  if (item.kind === 'activity') return activityImage(item.id, 1)
  if (item.kind === 'task') return educationTaskCover(item.id)
  return servicePostImage(item.id)
}

function when(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  const elapsed = Date.now() - date.getTime()
  if (!Number.isFinite(elapsed)) return ''
  if (elapsed < 3_600_000) return ' · 刚刚'
  if (elapsed < 86_400_000) return ' · ' + Math.floor(elapsed / 3_600_000) + ' 小时前'
  const chinaDate = new Date(date.getTime() + 8 * 3_600_000)
  return ' · ' + (chinaDate.getUTCMonth() + 1) + '月' + chinaDate.getUTCDate() + '日'
}

function open(item: PersonalContentItem) {
  if (item.kind === 'post') return go('feed', { id: item.id, mode: item.visible ? 'detail' : 'private' })
  if (!item.visible) return
  if (item.kind === 'product' || item.kind === 'catalog') return go('directory', { id: item.id, module: item.module || 'shop' })
  const pages = { story: 'stories', service: 'services', job: 'jobs', task: 'education-task', activity: 'activity-detail' }
  go(pages[item.kind], { id: item.id })
}

function unlike(item: PersonalContentItem) {
  if (tab.value !== 'likes' || busy.value) return
  void run(async () => {
    if (item.kind === 'post') {
      await api('/h5/posts/' + item.id + '/reaction', 'PUT', { kind: 'like', active: false })
    } else if (item.kind === 'story') {
      await api('/h5/stories/' + item.id + '/reaction', 'PUT', { kind: 'like', active: false })
    } else {
      await api('/h5/catalog/service-posts/' + item.id + '/like', 'PUT', { active: false })
    }
    items.value = items.value.filter(entry => !(entry.kind === item.kind && entry.id === item.id))
  })
}
</script>

<template>
  <view class="screen my-content-page">
    <LoginCard v-if="!user" />
    <view v-else-if="reviewing">
      <LoadState :loading="loading" :error="error || actionError" @retry="refresh"/>
      <view v-if="!loading && !reviews.length && !error" class="empty">暂无提交记录</view>
      <view v-for="r in reviews" :key="r.id" class="moderation-record">
        <view class="moderation-meta"><text>{{r.label}}{{when(r.submittedAt)}}</text><text :class="r.state">{{states[r.state]}}</text></view>
        <text class="moderation-name">{{r.title}}</text>
        <text v-if="r.reason">{{r.state==='pending'?'复核说明 · ':''}}{{r.reason}}</text>
        <view v-if="correction && correction.id===r.id" class="review-edit">
          <input v-model="correction.title" maxlength="120" placeholder="标题"/>
          <textarea v-model="correction.text" maxlength="5000" placeholder="正文或课程简介"/>
          <view class="review-actions">
            <button :disabled="busy" @tap="correction=null">取消</button>
            <button :disabled="busy" @tap="appeal(r)">重新提交</button>
          </view>
        </view>
        <view v-else-if="r.state==='blocked'||r.state==='rejected'" class="review-actions">
          <button v-if="r.editableText!=null" :disabled="busy" @tap="amend(r)">修改内容</button>
          <button :disabled="busy" @tap="appeal(r)">申请复核</button>
        </view>
      </view>
      <button v-if="more" :disabled="busy" @tap="nextReviews">加载更多</button>
    </view>
    <template v-else>
      <button v-if="tab==='published'" class="review-link" @tap="go('my-content',{tab:'reviews'})">审核进度与反馈  ›</button>
      <LoadState :loading="loading && !items.length" :error="error" @retry="refresh" />

      <view v-if="items.length" class="post-grid">
        <view v-for="item in items" :key="item.kind + '/' + item.id" class="post">
          <button
            class="post-open"
            :disabled="!item.visible && item.kind !== 'post'"
            :aria-label="'查看' + kindLabel(item) + ' ' + item.title"
            @tap="open(item)"
          >
            <view :class="['post-cover', item.kind + '-cover']">
              <image v-if="coverUrl(item)" :src="coverUrl(item)" mode="aspectFill" lazy-load />
              <UiIcon v-else :name="kindMeta[item.kind].icon" :size="26" />
              <text v-if="!item.visible" class="post-badge">
                {{ item.kind === 'post' || item.kind === 'story' ? '已隐藏' : '已下架' }}
              </text>
              <text v-else-if="item.kind !== 'post'" :class="['post-badge', item.kind]">
                {{ kindLabel(item) }}
              </text>
            </view>
            <text class="post-title">{{ item.title }}</text>
          </button>

          <view class="post-footer">
            <view class="post-author">
              <UiIcon :name="item.kind === 'service' ? 'location' : 'post-author'" :size="11" />
              <text>
                {{ item.petName || item.author || kindMeta[item.kind].label }}<text class="post-date">{{ when(item.createdAt || item.activityAt) }}</text>
              </text>
            </view>

            <button
              v-if="tab === 'likes'"
              class="post-like"
              :disabled="busy"
              :aria-label="'取消点赞 ' + item.title"
              @tap.stop="unlike(item)"
            >
              <UiIcon name="star-active" :size="12" />
              <text>{{ item.likes ?? 1 }}</text>
            </button>
            <text v-else-if="tab === 'receivedLikes'" class="post-received">
              获赞 {{ item.receivedLikes ?? 0 }}
            </text>
            <text v-else-if="item.priceCents" class="post-amount">{{ money(item.priceCents) }}</text>
            <view v-else-if="item.likes != null" class="post-like-static">
              <UiIcon name="star" :size="11" />
              <text>{{ item.likes }}</text>
            </view>
          </view>

          <view v-if="item.storeId" class="post-store">
            <StoreLink :store-id="item.storeId" :name="item.storeName || item.author" />
          </view>
          <view v-else-if="item.qualificationId && item.visible" class="post-store">
            <button class="text-button" @tap="go('qualification', { id: item.qualificationId })">{{ item.author || '门店主页' }} ›</button>
          </view>
        </view>
      </view>

      <view v-else-if="!loading && !error" class="my-content-empty">{{ labels[tab].empty }}</view>
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <button v-if="more" class="personal-more" :disabled="loading || busy" @tap="run(() => fetchPage(page + 1))">
        加载更多
      </button>
    </template>
  </view>
</template>

<style scoped>
.my-content-page {
  padding-bottom: calc(24px + env(safe-area-inset-bottom, 0px));
}
.post-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.post {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 13px;
  background: #fff;
}
.post-open {
  display: block;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  text-align: left;
  background: transparent;
  color: var(--ink);
}
.post-cover {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1.28;
  overflow: hidden;
  background: var(--accent-soft);
}
.post-cover > image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.service-cover {
  background: #edf6e9;
}
.story-cover {
  background: #eef3fb;
}
.post-badge {
  position: absolute;
  top: 7px;
  left: 7px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(38, 51, 36, 0.64);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.3;
}
.post-badge.service {
  background: rgba(34, 110, 74, 0.85);
}
.post-badge.story {
  background: rgba(54, 92, 168, 0.85);
}
.post-title {
  display: -webkit-box;
  margin: 8px 9px 4px;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--ink);
  font-size: 13px;
  font-weight: 750;
  line-height: 1.38;
  word-break: break-word;
}
.post-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 2px 9px 8px;
}
.post-author {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 4px;
  min-width: 0;
  color: #706b62;
  font-size: 11px;
}
.post-author > text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.post-date {
  color: #9b9589;
}
.post-like {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 3px;
  min-height: 22px;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
}
.post-like-static {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 3px;
  color: #8c867b;
  font-size: 11px;
}
.post-received {
  flex: none;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 750;
}
.post-amount {
  flex: none;
  color: #b84920;
  font-size: 12px;
  font-weight: 800;
}
.post-store {
  padding: 0 9px 7px;
}
.my-content-empty {
  padding: 56px 16px;
  color: var(--muted);
  font-size: 13.5px;
  text-align: center;
}
.personal-more {
  width: 100%;
  margin-top: 10px;
}
</style>

<style scoped>
.review-link,.moderation-record{padding:16px;margin:0 0 12px;background:white;border-radius:16px;color:#485c39;font-size:14px}
.review-link{text-align:right}
.moderation-meta{display:flex;justify-content:space-between;color:#697763;font-size:12px}
.moderation-name{display:block;font-weight:650;margin:10px 0;color:#22371d;overflow-wrap:anywhere}
.moderation-record .blocked,.moderation-record .rejected{color:#aa4121}
.review-edit input,.review-edit textarea{width:100%;box-sizing:border-box;background:#f5f8f3;color:#243624;padding:10px;margin-top:8px;border-radius:8px;font-size:14px}
.review-edit input{height:44px}.review-edit textarea{height:125px}
.review-actions{display:flex;justify-content:flex-end;gap:8px}
.moderation-record button{margin:8px 0 0;width:90px;font-size:13px;background:#edf4e8;color:#335128}
</style>
