<script setup lang="ts">
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { ref, computed, watch } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import type { H5Post, H5Comment, H5Social } from '../../../../src/h5/types'
import { areaLabel } from '../../../../src/h5/business'
import { examplePosts } from '../../../../src/h5/home'
import type { Pet, Asset } from '../../../../src/lib/types'
import { api, user, go, publicImage, confirm, toast, downloadAsset } from '../../lib/client'
import { deleteStoreDraft, getStoreDraft, saveStoreDraft } from '../../lib/drafts'
import { publishingStoreOptions } from '../../lib/stores'
import { checkPublishingIdentity } from '../../lib/qualification-home'
import { listPets } from '../../lib/pets'
import { pageLoad, submitAction } from '../../lib/page'
import { homeImage } from '../../lib/home'
import { browseDistrict, changeBrowseLocation, openMapPicker, selectedLocation, selectedLocationLabel, type MapLocation } from '../../lib/location'
import { useMenuLayout } from '../../lib/tab-page'
import ListingAttachment from '../../components/ListingAttachment.vue'
import BrowseToolbar from '../../components/BrowseToolbar.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import ChoiceField from '../../components/ChoiceField.vue'
import PostGrid from '../../components/PostGrid.vue'
import UiIcon from '../../components/UiIcon.vue'
const layout = useMenuLayout()
const mode = ref('all'),
  id = ref(''),
  searchText = ref(''),
  query = ref(''),
  feedSearchOpen = ref(false),
  sort = ref('recommended'),
  page = ref(1),
  more = ref(false)
const feedSorting = [{id:'following',name:'关注'},{id:'recommended',name:'推荐'},{id:'city',name:'同城'}]
const attachment = ref<NonNullable<H5Post['attachment']> | null>(null)
let feedRequest = 0
const example = computed(() => examplePosts.find((post) => post.id === id.value))
const postLocation = ref<MapLocation | null>(null)
const topic = ref('daily'),
  petType = ref('other'),
  topics = [
    { id: 'daily', label: '日常' },
    { id: 'travel', label: '出行' },
    { id: 'rescue', label: '救助' },
    { id: 'help', label: '求助' },
  ]
const otherPetTypes = [{id:'other',label:'其他宠物'},{id:'rabbit',label:'兔'}]
const posts = ref<H5Post[]>([]),
  current = ref<H5Post>(),
  comments = ref<H5Comment[]>([]),
  social = ref<H5Social>(),
  myComments = ref<string[]>([])
const mineTab = ref('published'),
  pets = ref<Pet[]>([]),
  petId = ref(''),
  assetId = ref(''),
  assets = ref<Asset[]>([]),
  title = ref(''),
  body = ref(''),
  reply = ref('')
const storeId = ref('')
const initialStoreId = ref('')
const draftId = ref('')
const draftHydrated = ref(false)
const restoringDraft = ref(false)
const stores = ref<{id:string;label:string}[]>([])
const editingStore = ref(false)
const hasFeedDraft = computed(() => Boolean(title.value.trim() || body.value.trim() || assetId.value))
const selectedPet = computed(() => pets.value.find(pet => pet.id === petId.value))
const visiblePosts = computed(() =>
  mode.value === 'mine'
    ? (mineTab.value === 'published' ? social.value?.published : social.value?.favorites) || []
    : posts.value,
)
const petAssets = computed(() => assets.value.filter((a) => a.petId === petId.value))
const petOptions = computed(() => [{id:'',label:'不关联宠物'}, ...pets.value.map((p) => ({ id: p.id, label: p.name }))])
const photoThumbs = ref<Record<string, string>>({})
const selectedPhotoThumb = computed(() => (assetId.value ? photoThumbs.value[assetId.value] || '' : ''))
const photoSheetOpen = ref(false)

async function loadPetPhotoThumbs(list: Asset[]) {
  const targets = list.slice(0, 12).filter(a => !photoThumbs.value[a.id])
  if (!targets.length) return
  await Promise.all(
    targets.map(async a => {
      try {
        const path = await downloadAsset(a.id)
        photoThumbs.value = { ...photoThumbs.value, [a.id]: path }
      } catch {
        /* ignore thumb failure */
      }
    }),
  )
}

watch(
  [() => mode.value, petAssets],
  ([currentMode, list]) => {
    if (currentMode === 'write' && list.length) {
      void loadPetPhotoThumbs(list)
    }
  },
  { immediate: true },
)

watch(petId, () => {
  if (restoringDraft.value) return
  assetId.value = ''
  petType.value = /兔|rabbit/i.test(selectedPet.value?.breed || '') ? 'rabbit' : 'other'
})
onLoad((q) => {
  id.value = q?.id || ''
  mode.value = q?.mode || (id.value ? 'detail' : 'all')
  initialStoreId.value = q?.storeId || ''
  if (initialStoreId.value) storeId.value = initialStoreId.value
  draftId.value = q?.draftId || ''
  if (mode.value === 'write') uni.setNavigationBarTitle({ title: draftId.value ? '编辑动态草稿' : '发动态' })
  if (q?.tab === 'favorites') mineTab.value = 'favorites'
})
async function fetchPage(n: number) {
  if (n > 1 && (!more.value || n !== page.value + 1)) return
  const request = ++feedRequest
  if (n === 1) {
    more.value = false
    actionError.value = ''
  }
  const district = sort.value === 'city' ? browseDistrict.value?.id : undefined
  if ((sort.value === 'following' && !user.value) || (sort.value === 'city' && !district)) {
    posts.value = []
    more.value = false
    return
  }
  const result = await api<{ posts: H5Post[]; hasMore: boolean }>(
    '/h5/posts?sort=' +
      sort.value +
      '&page=' +
      n +
      '&q=' +
      encodeURIComponent(query.value) +
      (district ? '&district=' + encodeURIComponent(district) : ''),
  ).catch(cause => {
    if (request === feedRequest) throw cause
  })
  if (request !== feedRequest || !result) return
  posts.value = n === 1 ? result.posts : posts.value.concat(result.posts)
  more.value = result.hasMore
  page.value = n
}
async function load() {
  if (mode.value === 'all') return fetchPage(1)
  if (mode.value === 'write' && user.value) {
    if (draftHydrated.value) {
      stores.value = await publishingStoreOptions('post', storeId.value)
      return
    }
    const [p, a, options] = await Promise.all([listPets(), api<{ assets: Asset[] }>('/assets?kind=photo'), publishingStoreOptions('post')])
    stores.value = options
    pets.value = p
    assets.value = a.assets
    if (draftId.value && !draftHydrated.value) {
      const draft = await getStoreDraft(draftId.value)
      if (draft.kind !== 'post' || (initialStoreId.value && initialStoreId.value !== draft.storeId)) throw new Error('动态草稿与当前门店不匹配')
      const d = draft.payload
      restoringDraft.value = true
      if (typeof d.petId === 'string' && p.some(x => x.id === d.petId)) petId.value = d.petId
      if (typeof d.assetId === 'string') assetId.value = d.assetId
      if (typeof d.title === 'string') title.value = d.title
      if (typeof d.body === 'string') body.value = d.body
      if (typeof d.topic === 'string' && topics.some(t => t.id === d.topic)) topic.value = d.topic
      if (typeof d.petType === 'string' && otherPetTypes.some(t => t.id === d.petType)) petType.value = d.petType
      storeId.value = draft.storeId
      if (d.attachment && typeof d.attachment === 'object') attachment.value = d.attachment as NonNullable<H5Post['attachment']>
      if (d.location && typeof d.location === 'object') postLocation.value = d.location as MapLocation
      setTimeout(() => { restoringDraft.value = false }, 0)
    }
    if (!draftId.value) storeId.value = initialStoreId.value
    checkPublishingIdentity(options, storeId.value)
    if (!p.some((x) => x.id === petId.value)) petId.value = ''
    draftHydrated.value = true
  }
  if (mode.value === 'private') {
    current.value = user.value ? (await api<{post:H5Post}>('/h5/posts/mine/' + id.value)).post : undefined
    return
  }
  if (mode.value === 'detail') {
    if (example.value) {
      current.value = example.value
      return
    }
    const [p, c] = await Promise.all([
      api<{ post: H5Post }>('/h5/posts/' + id.value),
      api<{ comments: H5Comment[] }>('/h5/posts/' + id.value + '/comments'),
    ])
    current.value = p.post
    comments.value = c.comments
  }
  if (user.value && (mode.value === 'mine' || mode.value === 'detail')) {
    social.value = await api<H5Social>('/h5/me')
    if (mode.value === 'detail')
      myComments.value = (await api<{ ids: string[] }>('/h5/my-comments/' + id.value)).ids
  }
}
const { error, loading, refresh } = pageLoad(load, () => {
  social.value = undefined
  current.value = undefined
  comments.value = []
  myComments.value = []
  pets.value = []
  assets.value = []
  stores.value = []
  storeId.value = ''
  draftHydrated.value = false
  title.value = body.value = petId.value = assetId.value = ''
  postLocation.value = null
  editingStore.value = false
  attachment.value = null
})
const { run, busy, error: actionError } = submitAction()
function setSort(value: string) {
  sort.value = value
  void refresh()
}
function choosePostLocation() {
  openMapPicker(location => { postLocation.value = location }, postLocation.value ?? selectedLocation.value, !!postLocation.value)
}
function saveFeedDraft() {
  if (loading.value || error.value || !storeId.value) return
  if (!hasFeedDraft.value) {
    toast('请先填写标题或正文再存草稿')
    return
  }
  return run(async () => {
    const saved = await saveStoreDraft({
      draftId: draftId.value || undefined,
      storeId: storeId.value,
      kind: 'post',
      title: title.value || '未命名动态',
      excerpt: body.value.trim(),
      payload: {
        petId: petId.value || null,
        assetId: assetId.value,
        title: title.value,
        body: body.value,
        topic: topic.value,
        petType: petType.value,
        storeId: storeId.value,
        location: postLocation.value,
        attachment: attachment.value,
      },
    })
    draftId.value = saved.id
    toast('已保存到草稿箱')
  })
}
function publish() {
  if (!draftHydrated.value || loading.value || error.value) return
  return run(async () => {
    const r = await api<{ post: H5Post }>('/h5/posts', 'POST', {
      petId: petId.value || null,
      assetId: assetId.value || null,
      title: title.value,
      body: body.value,
      area: postLocation.value?.district.id ?? null,
      itemId: attachment.value?.id,
      topic: topic.value,
      ...(storeId.value ? {storeId:storeId.value} : {}),
      ...(selectedPet.value?.species === 'other' ? { petType: petType.value } : {}),
    })
    if (draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
    uni.redirectTo({ url: '/pages/feed/index?id=' + r.post.id })
  })
}
function followAuthor() {
  if (!user.value) return toast('请先登录后关注')
  return run(async () => {
    if (!current.value) return
    const {following} = await api<{following:boolean}>('/h5/posts/'+id.value+'/follow','PUT',{active:!current.value.following})
    current.value.following = following
  })
}
function openAttachment() {
  const att = current.value?.attachment
  if (!att) return
  if (att.module === 'services' && att.kind !== 'product') {
    go('services', { id: att.id })
    return
  }
  go('directory', { id: att.id, module: att.module })
}
function submitFeedSearch() {
  query.value = searchText.value.trim()
  posts.value = []
  void refresh()
}
function closeFeedSearch() {
  feedSearchOpen.value = false
  searchText.value = ''
  if (query.value) submitFeedSearch()
}
watch(() => browseDistrict.value?.id, () => { if (sort.value === 'city') void refresh() })
function editStore() {
  return run(async () => {
    const options = await publishingStoreOptions('post')
    if (options.length < 2) throw new Error('暂无可关联的营业门店')
    stores.value = options
    storeId.value = current.value?.storeId || ''
    editingStore.value = true
  })
}
function saveStore() {
  return run(async () => {
    const result = await api<{post:H5Post}>('/h5/posts/'+id.value+'/store','PUT',{storeId:storeId.value || null})
    current.value = result.post
    editingStore.value = false
    toast('已更新发布门店')
  })
}
function react(kind: 'like' | 'favorite') {
  return run(async () => {
    const active = !(kind === 'like' ? social.value?.likedIds : social.value?.savedIds)?.includes(id.value)
    await api('/h5/posts/' + id.value + '/reaction', 'PUT', { kind, active })
    await load()
  })
}
function comment() {
  return run(async () => {
    await api('/h5/posts/' + id.value + '/comments', 'POST', { body: reply.value })
    reply.value = ''
    await load()
  })
}
function remove(commentId = '') {
  return run(async () => {
    if (!(await confirm('确认删除', commentId ? '删除这条评论？' : '删除这条动态？'))) return
    await api('/h5/posts/' + id.value + (commentId ? '/comments/' + commentId : ''), 'DELETE')
    if (commentId) await load()
    else {
      toast('动态已删除')
      uni.redirectTo({ url: '/pages/feed/index' })
    }
  })
}
const owned = computed(() => mode.value === 'private' ? Boolean(current.value && user.value)
  : social.value?.published.some((p) => p.id === id.value))
const isDetailView = computed(() => mode.value === 'detail' || mode.value === 'private')
const postImageUrl = computed(() =>
  current.value?.hasImage
    ? current.value.exampleImage
      ? homeImage(current.value.exampleImage)
      : publicImage('/h5/posts/' + id.value + '/image')
    : '',
)
const liked = computed(() => Boolean(social.value?.likedIds.includes(id.value)))
const favorited = computed(() => Boolean(social.value?.savedIds.includes(id.value)))
const nonDetailTitle = computed(() => {
  if (mode.value === 'write') return draftId.value ? '编辑动态草稿' : '发动态'
  if (mode.value === 'mine') return '我的动态'
  return '种草科普'
})
function back() {
  uni.navigateBack({ fail: () => go('home') })
}
function previewSelectedPhoto() {
  if (selectedPhotoThumb.value) {
    uni.previewImage({ urls: [selectedPhotoThumb.value], current: selectedPhotoThumb.value })
  }
}
function togglePhotoAsset(idValue: string) {
  assetId.value = assetId.value === idValue ? '' : idValue
  photoSheetOpen.value = false
}
function openPhotoSheet() {
  if (!petAssets.value.length) {
    toast('当前宠物暂无档案照片，请先去宠物档案上传')
    go('pets')
    return
  }
  void loadPetPhotoThumbs(petAssets.value)
  photoSheetOpen.value = true
}
function previewPostImage() {
  if (postImageUrl.value) uni.previewImage({ urls: [postImageUrl.value], current: postImageUrl.value })
}

const share = publicShare(
  'feed',
  () => ({
    title: current.value?.title || '种草科普',
    params: { id: mode.value === 'detail' ? current.value?.id : undefined },
    imageUrl: mode.value === 'detail' && postImageUrl.value ? postImageUrl.value : undefined,
  }),
  { visible: () => mode.value === 'all' || mode.value === 'detail' },
)
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>
<template>
  <!-- 动态详情页（自定义顶栏 + 满宽大图 + 下方标题文案） -->
  <view v-if="isDetailView" class="post-detail-page" :style="layout">
    <view class="post-top-bar">
      <view class="post-top-inner">
        <button class="post-back-btn" aria-label="返回" @tap="back">
          <view class="post-back-chevron" />
        </button>

        <view
          v-if="current?.storeId && !current.hidden"
          class="post-author-pill store"
          @tap="go('storefront', { id: current.storeId })"
        >
          <view class="post-author-avatar store"><UiIcon name="entry-shop" :size="15" /></view>
          <text class="post-author-name">{{ current.storeName || current.author }}</text>
          <UiIcon name="right" :size="10" />
        </view>
        <view v-else-if="current" class="post-author-pill">
          <view class="post-author-avatar user"><UiIcon name="account-avatar" :size="15" /></view>
          <text class="post-author-name">{{ current.author }}</text>
        </view>
        <text v-else class="post-author-placeholder">动态详情</text>

        <TimelineShare v-if="current && mode !== 'private'" inline />
        <button
          v-if="current && mode !== 'private'"
          id="post-header-share"
          class="post-share-btn"
          aria-label="转发动态"
          open-type="share"
        >
          <view class="post-share-icon" />
        </button>
      </view>
    </view>


    <view v-if="loading || error || actionError || (!user && mode === 'private')" class="post-state-wrap">
      <LoadState :error="error" :loading="loading" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <LoginCard v-if="!user && mode === 'private'" />
    </view>

    <template v-if="current && (mode === 'detail' || (mode === 'private' && user))">
      <view v-if="postImageUrl" class="post-hero-media">
        <image
          class="post-hero-image"
          mode="widthFix"
          :src="postImageUrl"
          @tap="previewPostImage"
        />
      </view>

      <view class="post-article">
        <text v-if="current.hidden" class="post-hidden-tip">这条动态已隐藏，仅自己可见</text>
        <text class="post-article-title">{{ current.title }}</text>
        <text v-if="current.body" class="post-article-body">{{ current.body }}</text>

        <button
          v-if="!owned && !example && mode === 'detail'"
          :class="['follow-pill', { followed: !!current.following }]"
          :disabled="busy"
          @tap="followAuthor"
        >
          {{ current.following ? '✓ 已关注作者' : '＋ 关注作者' }}
        </button>
        <button v-if="current.attachment" class="attachment-card" @tap="openAttachment">
          <view class="att-icon">🛒</view>
          <view class="att-copy">
            <text class="att-kicker">{{ current.attachment.kind === 'product' ? '同款好物' : '推荐养护服务' }}</text>
            <text class="att-title">{{ current.attachment.title }}</text>
          </view>
          <text class="att-cta">去看看 ›</text>
        </button>
        <view class="post-meta-bar">
          <text v-if="current.petName" class="post-meta-chip"># {{ current.petName }}</text>
          <text v-if="current.storeId && current.author" class="post-meta-chip">作者 {{ current.author }}</text>
          <text v-if="areaLabel(current.area, current.district)" class="post-meta-chip">
            {{ areaLabel(current.area, current.district) }}
          </text>
        </view>

        <view v-if="!example && owned" class="post-owner-actions">
          <button v-if="!editingStore" class="post-owner-btn" :disabled="busy" @tap="editStore">
            {{ current.storeId ? '更改发布门店' : '关联门店' }}
          </button>
          <button class="post-owner-btn danger" :disabled="busy" @tap="remove()">删除动态</button>
        </view>

        <view v-if="owned && editingStore" class="post-edit-store-box">
          <text class="label">发布身份</text>
          <ChoiceField v-model="storeId" :options="stores" :disabled="busy" />
          <view class="actions">
            <button class="small" :disabled="busy" @tap="editingStore = false">取消</button>
            <button class="small primary" :disabled="busy" @tap="saveStore">保存</button>
          </view>
        </view>
      </view>

      <view v-if="!user && !example" class="post-login-wrap">
        <LoginCard />
      </view>

      <view v-if="!example && mode !== 'private'" class="post-comments-section">
        <text class="post-comments-heading">评论（{{ comments.length }}）</text>
        <view v-if="comments.length" class="post-comment-list">
          <view v-for="c in comments" :key="c.id" class="post-comment-item">
            <view class="post-comment-head">
              <text class="post-comment-author">{{ c.author }}</text>
              <button v-if="myComments.includes(c.id)" class="post-comment-del" :disabled="busy" @tap="remove(c.id)">
                删除
              </button>
            </view>
            <text class="post-comment-body">{{ c.body }}</text>
          </view>
        </view>
        <text v-else class="post-comment-empty">暂无评论，来抢个沙发吧</text>
      </view>

      <view v-if="!example && mode !== 'private'" class="post-bottom-bar">
        <view class="post-reply-pill">
          <input
            v-if="user"
            v-model="reply"
            class="post-reply-input"
            :always-embed="true"
            maxlength="500"
            placeholder="说点什么…"
            confirm-type="send"
            @confirm="reply.trim() && comment()"
          />
          <text v-else class="post-reply-guest">登录后即可评论、点赞</text>
          <button
            v-if="user && reply.trim()"
            class="post-reply-send"
            :disabled="busy"
            @tap="comment"
          >
            发送
          </button>
        </view>

        <view class="post-bottom-actions">
          <button
            v-if="user"
            :class="['post-stat-btn', { active: liked }]"
            :disabled="busy"
            @tap="react('like')"
          >
            <text class="post-stat-glyph">{{ liked ? '♥' : '♡' }}</text>
            <text class="post-stat-num">{{ current.likes || '赞' }}</text>
          </button>
          <button
            v-if="user"
            :class="['post-stat-btn', { active: favorited }]"
            :disabled="busy"
            @tap="react('favorite')"
          >
            <UiIcon :name="favorited ? 'star-active' : 'star'" :size="17" />
            <text class="post-stat-num">{{ favorited ? '已藏' : '收藏' }}</text>
          </button>
        </view>
      </view>
    </template>
  </view>

  <!-- 发动态（极简全白参考布局） -->
  <view v-else-if="mode === 'write'" class="compose-page" :style="layout">
    <view class="compose-top-bar">
      <view class="compose-top-inner">
        <button class="post-back-btn" aria-label="返回" @tap="back">
          <view class="post-back-chevron" />
        </button>
        <view class="compose-top-spacer" />
        <button
          v-if="user && storeId && !error"
          id="save-feed-draft"
          class="compose-top-draft-btn"
          :disabled="busy || loading || !hasFeedDraft"
          @tap="saveFeedDraft"
        >
          <view class="compose-draft-icon" />
          <text>存草稿</text>
        </button>
      </view>
    </view>

    <view v-if="loading || error || actionError || !user" class="compose-state-wrap">
      <LoadState :error="error" :loading="loading" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <LoginCard v-if="!user" />
    </view>

    <template v-if="user && !error && draftHydrated">
      <view class="compose-main">
        <!-- 顶部方形图 + 灰底加号 -->
        <view class="compose-media-row">
          <view v-if="assetId" class="compose-media-tile">
            <image
              v-if="selectedPhotoThumb"
              class="compose-media-img"
              :src="selectedPhotoThumb"
              mode="aspectFill"
              @tap="previewSelectedPhoto"
            />
            <view v-else class="compose-media-loading"><UiIcon name="picture" :size="24" /></view>
            <button
              class="compose-media-remove"
              aria-label="移除配图"
              :disabled="busy"
              @tap.stop="assetId = ''"
            >
              ×
            </button>
          </view>

          <button
            id="compose-pick-photo"
            class="compose-plus-tile"
            aria-label="添加图片"
            :disabled="busy"
            @tap="openPhotoSheet"
          >
            <view class="plus-cross" />
          </button>
        </view>

        <!-- 无边框标题与正文 -->
        <view class="compose-title-box">
          <input
            id="compose-feed-title"
            v-model="title"
            class="compose-title-input"
            :always-embed="true"
            maxlength="100"
            placeholder="添加标题"
            placeholder-style="color: #b5b2ac; font-weight: 500;"
            :disabled="busy"
          />
        </view>

        <textarea
          id="compose-feed-body"
          v-model="body"
          class="compose-body-textarea"
          maxlength="3000"
          placeholder="添加正文"
          placeholder-style="color: #b5b2ac;"
          :disabled="busy"
        />

        <!-- 底部属性列表：标记地点 + 选择宠物（选填） + 可选门店 -->
        <view class="compose-rows">
          <view class="compose-row" @tap="choosePostLocation">
            <view class="compose-row-icon"><UiIcon name="location" :size="17" /></view>
            <text class="compose-row-label">标记地点</text>
            <view class="compose-row-right">
              <text v-if="postLocation" class="compose-row-val">
                {{ areaLabel(null, postLocation.district) }}
              </text>
              <button
                v-if="postLocation"
                class="compose-clear-loc"
                aria-label="清除地点"
                @tap.stop="postLocation = null"
              >
                ×
              </button>
              <UiIcon v-else name="right" :size="12" />
            </view>
          </view>

          <view class="compose-row">
            <view class="compose-row-icon"><UiIcon name="account-pets" :size="17" /></view>
            <text class="compose-row-label">关联宠物（选填）</text>
            <view class="compose-row-right">
              <ChoiceField
                v-if="pets.length"
                v-model="petId"
                :options="petOptions"
                appearance="text"
                :disabled="busy"
              />
              <button v-else class="compose-add-pet-btn" @tap="go('pet-edit')">添加宠物 ›</button>
            </view>
          </view>

          <view v-if="selectedPet?.species === 'other'" class="compose-row">
            <view class="compose-row-icon"><UiIcon name="entry-friends" :size="17" /></view>
            <text class="compose-row-label">宠物类型</text>
            <view class="compose-row-right">
              <view class="compose-setting-pills">
                <button
                  v-for="pt in otherPetTypes"
                  :key="pt.id"
                  :class="['compose-mini-pill', { active: petType === pt.id }]"
                  :disabled="busy"
                  @tap="petType = pt.id"
                >
                  {{ pt.label }}
                </button>
              </view>
            </view>
          </view>

          <ListingAttachment v-model="attachment" />
          <view v-if="stores.length > 1" class="compose-row">
            <view class="compose-row-icon"><UiIcon name="entry-shop" :size="17" /></view>
            <text class="compose-row-label">发布身份</text>
            <view class="compose-row-right">
              <ChoiceField
                v-model="storeId"
                :options="stores"
                appearance="text"
                :disabled="busy"
              />
            </view>
          </view>
        </view>
      </view>

      <!-- 底部单一醒目主按钮 -->
      <view class="compose-bottom-bar">
        <button
          id="publish-feed-post"
          class="compose-publish-btn"
          :loading="busy"
          :disabled="busy || loading || !title.trim()"
          @tap="publish"
        >
          发布动态
        </button>
      </view>

      <!-- 选择宠物档案照片底部弹层 -->
      <view v-if="photoSheetOpen" class="modal-scrim" @tap="photoSheetOpen = false" @touchmove.stop.prevent>
        <view class="modal-panel photo-sheet" role="dialog" aria-label="选择档案照片" @tap.stop>
          <view class="spread photo-sheet-head">
            <text class="heading">选择档案照片</text>
            <button class="text-button" @tap="photoSheetOpen = false">完成</button>
          </view>
          <scroll-view scroll-y class="photo-sheet-scroll">
            <view class="photo-sheet-grid">
              <view
                v-for="photo in petAssets"
                :key="photo.id"
                :class="['photo-sheet-item', { selected: assetId === photo.id }]"
                @tap="togglePhotoAsset(photo.id)"
              >
                <image
                  v-if="photoThumbs[photo.id]"
                  class="photo-sheet-img"
                  :src="photoThumbs[photo.id]"
                  mode="aspectFill"
                />
                <view v-else class="photo-sheet-placeholder">
                  <text>{{ photo.name.slice(0, 4) }}</text>
                </view>
                <view v-if="assetId === photo.id" class="photo-sheet-check">✓</view>
              </view>
            </view>
          </scroll-view>
        </view>
      </view>
    </template>
  </view>

  <!-- 列表 / 我的 模式 -->
  <view v-else class="xhs-page" :style="layout">
    <!-- 小红书式顶部三栏导航：返回 | 关注 · 推荐 · 同城 | 搜索 -->
    <view v-if="mode === 'all'" class="xhs-topbar">
      <view class="xhs-top-inner">
        <button class="xhs-icon-btn" aria-label="返回" @tap="back">
          <view class="post-back-chevron" />
        </button>

        <view v-if="feedSearchOpen" class="xhs-search-inline">
          <input
            :always-embed="true"
            v-model="searchText"
            class="xhs-search-input"
            maxlength="60"
            focus
            placeholder="搜种草笔记、科普或宠物"
            placeholder-style="color: #9ba099;"
            confirm-type="search"
            @confirm="submitFeedSearch"
          />
          <button class="xhs-search-cancel" @tap="closeFeedSearch">取消</button>
        </view>
        <template v-else>
          <view class="xhs-tabs" role="tablist">
            <button
              v-for="s in feedSorting"
              :key="s.id"
              :class="['xhs-tab', { active: sort === s.id }]"
              role="tab"
              :aria-selected="sort === s.id"
              @tap="setSort(s.id)"
            >
              <text>{{ s.name }}</text>
              <view v-if="sort === s.id" class="xhs-tab-bar" />
            </button>
          </view>
          <button class="xhs-icon-btn" aria-label="搜索" @tap="feedSearchOpen = true">
            <UiIcon name="search" :size="17" />
          </button>
        </template>
      </view>

      <view v-if="sort === 'city'" class="xhs-city-strip">
        <button class="xhs-city-pill" @tap="changeBrowseLocation">
          <UiIcon name="location" :size="12" />
          <text>{{ browseDistrict?.name || selectedLocationLabel || '选择同城位置' }}</text>
          <text class="xhs-city-caret">▾</text>
        </button>
        <text class="xhs-city-tip">发现身边的养宠种草与探店</text>
      </view>
    </view>
    <BrowseToolbar v-else :title="nonDetailTitle" />

    <view class="xhs-body">
      <LoadState :error="error" :loading="loading" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <LoginCard v-if="!user && mode === 'mine'" />
      <view v-if="mode === 'mine' && user" class="chips">
        <button :class="['chip', { active: mineTab === 'published' }]" @tap="mineTab = 'published'">我的发布</button>
        <button :class="['chip', { active: mineTab === 'favorites' }]" @tap="mineTab = 'favorites'">收藏</button>
        <button v-if="mineTab === 'favorites'" class="chip" @tap="go('stories', { mode: 'mine', tab: 'favorites' })">短剧收藏</button>
      </view>
      <LoginCard v-if="mode === 'all' && sort === 'following' && !user" />
      <template v-if="mode === 'all' || (mode === 'mine' && user)">
        <PostGrid :posts="visiblePosts" @view="go('feed', { id: $event.id, mode: $event.hidden ? 'private' : 'detail' })" />
        <text v-if="!loading && !error && !visiblePosts.length" class="empty">{{ sort === 'city' && !browseDistrict ? '请选择城市查看同城内容' : sort === 'following' ? '关注作者后，可在这里看到新动态' : '暂无种草动态' }}</text>
        <button v-if="more && mode === 'all'" class="xhs-more-btn" :disabled="busy || loading" @tap="run(() => fetchPage(page + 1))">
          加载更多笔记
        </button>
      </template>
    </view>

    <!-- 底部悬浮发种草按钮 -->
    <button v-if="mode === 'all'" class="xhs-fab" @tap="go('feed', { mode: 'write' })">
      <text class="xhs-fab-plus">＋</text>
      <text>发种草</text>
    </button>
  </view>
</template>

<style scoped>
.follow-pill {
  display: inline-flex;
  align-items: center;
  min-height: 30px;
  margin: 10px 0 2px;
  padding: 4px 14px;
  border: 1px solid #d94c3d;
  border-radius: 999px;
  background: #fff5f4;
  color: #cf3d2e;
  font-size: 12px;
  font-weight: 700;
}
.follow-pill.followed {
  border-color: #d6dcd3;
  background: #f4f6f2;
  color: #656e64;
}
.attachment-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin: 12px 0;
  padding: 10px 12px;
  border: 1px solid #f0dfc4;
  border-radius: 14px;
  background: linear-gradient(135deg, #fffaf0 0%, #fff4e0 100%);
  text-align: left;
}
.att-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: #fff;
  font-size: 16px;
}
.att-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.att-kicker {
  color: #b4651c;
  font-size: 10px;
  font-weight: 750;
}
.att-title {
  overflow: hidden;
  color: #2b2419;
  font-size: 13.5px;
  font-weight: 750;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.att-cta {
  flex: none;
  padding: 4px 10px;
  border-radius: 999px;
  background: #d95b2b;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.xhs-page {
  min-height: 100vh;
  padding-bottom: calc(82px + env(safe-area-inset-bottom));
  background: #f6f7f4;
}
.xhs-topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  padding-top: var(--tab-start, 44px);
  padding-right: var(--tab-clearance, 96px);
  padding-left: 10px;
  background: rgba(255, 255, 255, 0.96);
  border-bottom: 1px solid #eceee8;
}
.xhs-top-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: var(--tab-row-height, 42px);
  padding-bottom: 6px;
}
.xhs-icon-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
}
.xhs-icon-btn::after { border: 0; }
.xhs-tabs {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 18px;
}
.xhs-tab {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  margin: 0;
  padding: 4px 2px 7px;
  border: 0;
  background: transparent;
  color: #7c827b;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.25;
}
.xhs-tab::after { border: 0; }
.xhs-tab.active {
  color: #1f241f;
  font-size: 16px;
  font-weight: 850;
}
.xhs-tab-bar {
  position: absolute;
  bottom: 0;
  width: 20px;
  height: 3px;
  border-radius: 999px;
  background: #e24336;
}
.xhs-search-inline {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 10px;
  border-radius: 999px;
  background: #f2f3ef;
}
.xhs-search-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  font-size: 13px;
  color: #202620;
}
.xhs-search-cancel {
  flex: none;
  margin: 0;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #2f5b3f;
  font-size: 12px;
  font-weight: 650;
}
.xhs-city-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px 8px;
}
.xhs-city-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  margin: 0;
  padding: 2px 10px;
  border: 1px solid #dfe5da;
  border-radius: 999px;
  background: #f6f8f3;
  color: #2c4a35;
  font-size: 11.5px;
  font-weight: 700;
}
.xhs-city-caret { font-size: 10px; opacity: 0.7; }
.xhs-city-tip { color: #8c928a; font-size: 11px; }
.xhs-body {
  padding: 10px 10px 0;
}
.xhs-more-btn {
  width: 100%;
  min-height: 38px;
  margin-top: 12px;
  border: 1px solid #dfe4da;
  border-radius: 999px;
  background: #fff;
  color: #35503b;
  font-size: 12.5px;
  font-weight: 650;
}
.xhs-fab {
  position: fixed;
  right: 16px;
  bottom: calc(24px + env(safe-area-inset-bottom, 0px));
  z-index: 50;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  margin: 0;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #e74c3c 0%, #cf382b 100%);
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 750;
  box-shadow: 0 10px 22px -8px rgba(207, 56, 43, 0.55);
}
.xhs-fab::after { border: 0; }
.xhs-fab-plus { font-size: 16px; font-weight: 800; line-height: 1; }

.post-detail-page {
  min-height: 100vh;
  background: #ffffff;
  padding-bottom: calc(74px + env(safe-area-inset-bottom, 0px));
}
.post-top-bar {
  position: sticky;
  top: 0;
  z-index: 30;
  padding-top: var(--tab-start, 44px);
  padding-right: var(--tab-clearance, 96px);
  padding-left: 10px;
  padding-bottom: 6px;
  background: rgba(255, 255, 255, 0.96);
  border-bottom: 1px solid var(--border);
}
.post-top-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--tab-row-height, 40px);
}
.post-back-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
}
.post-back-chevron {
  width: 10px;
  height: 10px;
  margin-left: 4px;
  border-left: 2px solid var(--ink);
  border-bottom: 2px solid var(--ink);
  transform: rotate(45deg);
}
.post-author-pill {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 2px 4px 2px 0;
}
.post-author-avatar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
}
.post-author-avatar.store {
  background: var(--accent-soft);
}
.post-author-avatar.user {
  background: var(--accent-wash);
}
.post-author-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #221f1a;
  font-size: 14.5px;
  font-weight: 750;
}
.post-author-placeholder {
  flex: 1;
  color: var(--ink);
  font-size: 15px;
  font-weight: 700;
}
.post-share-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--accent-wash);
}
.post-share-icon {
  width: 16px;
  height: 16px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23263324' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7'/%3E%3Cpolyline points='16 6 12 2 8 6'/%3E%3Cline x1='12' y1='2' x2='12' y2='15'/%3E%3C/svg%3E");
}

.post-state-wrap {
  padding: 12px 14px 0;
}

.post-hero-media {
  width: 100%;
  background: var(--accent-wash);
}
.post-hero-image {
  display: block;
  width: 100%;
}

.post-article {
  padding: 16px 16px 14px;
  background: #ffffff;
}
.post-hidden-tip {
  display: inline-block;
  margin-bottom: 8px;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 700;
}
.post-article-title {
  display: block;
  color: #1e1c18;
  font-size: 20px;
  font-weight: 850;
  line-height: 1.38;
  overflow-wrap: anywhere;
}
.post-article-body {
  display: block;
  margin-top: 10px;
  color: #34302a;
  font-size: 15px;
  line-height: 1.72;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.post-meta-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 14px;
}
.post-meta-chip {
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--accent-wash);
  color: #787061;
  font-size: 11.5px;
  font-weight: 600;
}
.post-owner-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.post-owner-btn {
  min-height: 30px;
  padding: 3px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: #5b5241;
  font-size: 12px;
  font-weight: 700;
}
.post-owner-btn.danger {
  border-color: #f2dad4;
  background: #fdf2ef;
  color: #a63d30;
}
.post-edit-store-box {
  margin-top: 12px;
  padding: 12px;
  border-radius: 12px;
  background: var(--accent-wash);
}

.post-login-wrap {
  padding: 0 14px 12px;
}

.post-comments-section {
  padding: 16px 16px 20px;
  border-top: 8px solid var(--canvas);
  background: #ffffff;
}
.post-comments-heading {
  display: block;
  margin-bottom: 12px;
  color: #1f1d1a;
  font-size: 15px;
  font-weight: 800;
}
.post-comment-item {
  padding: 10px 0;
  border-top: 1px solid var(--border);
}
.post-comment-item:first-child {
  border-top: 0;
  padding-top: 2px;
}
.post-comment-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.post-comment-author {
  color: #6b6356;
  font-size: 12.5px;
  font-weight: 700;
}
.post-comment-del {
  min-height: 22px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #9e9688;
  font-size: 11.5px;
}
.post-comment-body {
  display: block;
  margin-top: 4px;
  color: #2c2924;
  font-size: 14px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.post-comment-empty {
  display: block;
  padding: 18px 0 8px;
  color: #9b9486;
  font-size: 13px;
  text-align: center;
}

.post-bottom-bar {
  position: fixed;
  z-index: 40;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px calc(8px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.98);
}
.post-reply-pill {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: 38px;
  padding: 3px 6px 3px 13px;
  border-radius: 999px;
  background: var(--accent-wash);
}
.post-reply-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  min-height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 13.5px;
}
.post-reply-guest {
  color: #8f887a;
  font-size: 13px;
}
.post-reply-send {
  flex: none;
  min-height: 30px;
  padding: 2px 12px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 12px;
  font-weight: 800;
}
.post-bottom-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}
.post-stat-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  padding: 4px 8px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: #4c463c;
  font-size: 12.5px;
  font-weight: 700;
}
.post-stat-btn.active {
  color: #d4472a;
}
.post-stat-glyph {
  font-size: 17px;
  line-height: 1;
}
.post-stat-num {
  font-size: 12.5px;
}

/* 发动态：极简全白布局 */
.compose-page {
  min-height: 100vh;
  background: #ffffff;
  padding-bottom: calc(86px + env(safe-area-inset-bottom, 0px));
}
.compose-top-bar {
  position: sticky;
  top: 0;
  z-index: 30;
  padding-top: var(--tab-start, 44px);
  padding-right: var(--tab-clearance, 96px);
  padding-left: 10px;
  padding-bottom: 6px;
  background: rgba(255, 255, 255, 0.98);
}
.compose-top-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--tab-row-height, 40px);
}
.compose-top-spacer {
  flex: 1;
}
.compose-top-draft-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid #e6e4de;
  border-radius: 999px;
  background: #ffffff;
  color: #36332d;
  font-size: 12.5px;
  font-weight: 700;
}
.compose-draft-icon {
  width: 14px;
  height: 14px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2336332d' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M22 12h-6l-2 3h-4l-2-3H2'/%3E%3Cpath d='M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'/%3E%3C/svg%3E");
}
.compose-state-wrap {
  padding: 8px 16px 0;
}

.compose-main {
  padding: 10px 16px 0;
}
.compose-media-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}
.compose-media-tile {
  position: relative;
  width: 88px;
  height: 88px;
  flex: none;
}
.compose-media-img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 12px;
  border: 1px solid #f0eee9;
}
.compose-media-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border-radius: 12px;
  background: #f5f5f5;
}
.compose-media-remove {
  position: absolute;
  top: -6px;
  right: -6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 21px;
  height: 21px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(30, 28, 24, 0.72);
  color: #fff;
  font-size: 13px;
  line-height: 1;
}
.compose-plus-tile {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 88px;
  height: 88px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: #f5f5f5;
}
.plus-cross {
  position: relative;
  width: 24px;
  height: 24px;
}
.plus-cross::before,
.plus-cross::after {
  content: '';
  position: absolute;
  background: #b8b6b0;
  border-radius: 2px;
}
.plus-cross::before {
  top: 11px;
  left: 0;
  width: 24px;
  height: 2px;
}
.plus-cross::after {
  top: 0;
  left: 11px;
  width: 2px;
  height: 24px;
}

.compose-title-box {
  padding: 6px 0 12px;
  border-bottom: 1px solid #f2f1ed;
}
.compose-title-input {
  width: 100%;
  height: 32px;
  min-height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #1f1d1a;
  font-size: 18px;
  font-weight: 750;
}
.compose-body-textarea {
  width: 100%;
  min-height: 180px;
  padding: 14px 0;
  border: 0;
  background: transparent;
  color: #2b2925;
  font-size: 15px;
  line-height: 1.65;
}

.compose-rows {
  margin-top: 8px;
  border-top: 1px solid #f2f1ed;
}
.compose-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  border-bottom: 1px solid #f2f1ed;
}
.compose-row-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
}
.compose-row-label {
  flex: none;
  color: var(--ink);
  font-size: 14.5px;
  font-weight: 600;
}
.compose-required {
  margin-left: -4px;
  color: #e04a3a;
  font-size: 14px;
  font-weight: 700;
}
.compose-row-right {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}
.compose-row-val {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #5c574d;
  font-size: 13.5px;
  font-weight: 600;
}
.compose-clear-loc {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #eceae4;
  color: #6b6355;
  font-size: 12px;
  line-height: 1;
}
.compose-add-pet-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
}
.compose-setting-pills {
  display: flex;
  gap: 6px;
}
.compose-mini-pill {
  min-height: 28px;
  padding: 2px 11px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: #6b6355;
  font-size: 12px;
  font-weight: 700;
}
.compose-mini-pill.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}

.compose-bottom-bar {
  position: fixed;
  z-index: 40;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 10px 16px calc(12px + env(safe-area-inset-bottom, 0px));
  background: rgba(255, 255, 255, 0.98);
}
.compose-publish-btn {
  width: 100%;
  min-height: 46px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(180deg, var(--accent-header) 0%, var(--accent) 100%);
  color: var(--ink);
  font-size: 15.5px;
  font-weight: 800;
}

.photo-sheet {
  max-width: 500px;
  width: 100%;
  margin: auto 0 0;
  padding: 16px 16px calc(18px + env(safe-area-inset-bottom, 0px));
  border-radius: 20px 20px 0 0;
}
.photo-sheet-head {
  margin-bottom: 12px;
}
.photo-sheet-head .heading {
  margin: 0;
  font-size: 16px;
}
.photo-sheet-scroll {
  max-height: 52vh;
}
.photo-sheet-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.photo-sheet-item {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: 11px;
  background: var(--accent-wash);
}
.photo-sheet-item.selected {
  border-color: var(--accent-strong);
}
.photo-sheet-img {
  display: block;
  width: 100%;
  height: 100%;
}
.photo-sheet-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: #8c8372;
  font-size: 12px;
}
.photo-sheet-check {
  position: absolute;
  right: 5px;
  bottom: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--ink);
  font-size: 12px;
  font-weight: 900;
}
</style>
