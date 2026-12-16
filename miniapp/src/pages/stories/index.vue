<script setup lang="ts">
import ContentReport from '../../components/ContentReport.vue'
import { saveCommunityStory, showReviewResult, type SubmissionResult } from '../../lib/community-feedback'
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref, watch } from 'vue'
import { onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import {
  formatVideoDuration,
  storyCategories,
  storyCategoryLabel,
  type PersonalStory,
  type StoryCategory,
  type StoryComment,
  type StoryDetail,
  type StoryMediaType,
  type StorySummary,
} from '../../../../src/h5/business'
import type { Pet } from '../../../../src/lib/types'
import BrowseToolbar from '../../components/BrowseToolbar.vue'
import ChoiceField from '../../components/ChoiceField.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import StoreLink from '../../components/StoreLink.vue'
import UiIcon from '../../components/UiIcon.vue'
import {
  api,
  confirm,
  downloadAvatar,
  downloadStorySceneImage,
  go,
  message,
  publicImage,
  storeLogo,
  storyAuthorAvatar,
  storySceneImage,
  storyVideoUrl,
  toast,
  uploadStoryVideo,
  user,
} from '../../lib/client'
import { deleteStoreDraft, getStoreDraft, saveStoreDraft } from '../../lib/drafts'
import { pageLoad, submitAction } from '../../lib/page'
import { listPets } from '../../lib/pets'
import { choosePhotoPath, postPhotoLimitMb, readPhoto } from '../../lib/photo'
import { publishingStoreOptions } from '../../lib/stores'
import { useMenuLayout } from '../../lib/tab-page'

interface EditableScene {
  uid: number
  text: string
  imagePath: string
}

type CommunityTab = 'all' | 'video' | 'article'

const layout = useMenuLayout()
const mode = ref<'all' | 'mine' | 'write' | 'read'>('all')
const id = ref('')
const q = ref('')
const activeTab = ref<CommunityTab>('all')
const stories = ref<StorySummary[]>([])
const story = ref<StoryDetail>()
const comments = ref<StoryComment[]>([])
const reply = ref('')
const mine = ref<PersonalStory[]>([])
const fav = ref<StorySummary[]>([])
const liked = ref<string[]>([])
const mineTab = ref<'published' | 'drafts' | 'favorites'>('published')
const showCreateSheet = ref(false)
const readStyle = ref<'flip' | 'scroll'>('flip')
const activeSlide = ref(0)
const activeVideoIdx = ref(0)
const videoPaused = ref(false)
const videoExpanded = ref(false)
const myAvatarPath = ref('')
let loadedAvatarVersion = ''

// Composer state
let nextSceneUid = 1
function createScene(text = '', imagePath = ''): EditableScene {
  return { uid: nextSceneUid++, text, imagePath }
}

const pets = ref<Pet[]>([])
const petId = ref('')
const title = ref('')
const category = ref<StoryCategory>('daily')
const mediaType = ref<StoryMediaType>('article')
const scenes = ref<EditableScene[]>([createScene()])
const videoCaption = ref('')
const videoLocalPath = ref('')
const videoCoverPath = ref('')
const videoDuration = ref(0)
const videoSizeBytes = ref(0)
const existingHasVideo = ref(false)
const cover = ref('')
const storeId = ref('')
const initialStoreId = ref('')
const draftId = ref('')
const stores = ref<{ id: string; label: string }[]>([])
const choosingPhoto = ref(false)
const uploadStatus = ref('')
let loadedDraft = false

const petOptions = computed(() => pets.value.map(p => ({ id: p.id, label: p.name })))
const hasStoryDraft = computed(() =>
  Boolean(
    title.value.trim() ||
      videoCaption.value.trim() ||
      videoLocalPath.value ||
      scenes.value.some(s => s.text.trim() || s.imagePath),
  ),
)
const communityTabs: { id: CommunityTab; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'video', label: '视频' },
  { id: 'article', label: '图文' },
]
const publishedMine = computed(() => mine.value.filter(s => Boolean(s.publishedAt) && !s.hidden))
const draftMine = computed(() => mine.value.filter(s => !s.publishedAt || Boolean(s.hidden)))
const list = computed(() => {
  if (mode.value === 'all') return stories.value
  if (mineTab.value === 'favorites') return fav.value
  if (mineTab.value === 'drafts') return draftMine.value
  return publishedMine.value
})
const isOwner = computed(() => Boolean(user.value && mine.value.some(s => s.id === id.value)))
const saved = computed(() => fav.value.some(s => s.id === id.value))
const isLiked = computed(() => liked.value.includes(id.value))
const canPublish = computed(() => {
  if (busy.value || choosingPhoto.value || !title.value.trim() || !petId.value) return false
  if (mediaType.value === 'video') {
    return Boolean(videoLocalPath.value || existingHasVideo.value)
  }
  return scenes.value.some(s => s.text.trim())
})
const videoPreviewSrc = computed(() => {
  if (videoLocalPath.value) return videoLocalPath.value
  if (id.value && existingHasVideo.value) return storyVideoUrl(id.value)
  return ''
})

const readSlides = computed(() => {
  const current = story.value
  if (!current) return []
  const posSet = new Set(current.sceneImagePositions ?? [])
  return current.scenes.map((text, idx) => {
    const pos = idx + 1
    let image = ''
    if (posSet.has(pos)) image = storySceneImage(current.id, pos)
    else if (idx === 0 && current.hasCover) image = publicImage('/h5/stories/' + current.id + '/cover')
    return { pos, text, image }
  })
})

onLoad(o => {
  if (o?.mode === 'write') {
    const target = o?.type === 'video' ? '/pages/story-video/index' : '/pages/story-article/index'
    const params = ['id', 'storeId', 'draftId']
      .filter(k => o?.[k])
      .map(k => `${k}=${encodeURIComponent(String(o[k]))}`)
      .join('&')
    uni.redirectTo({ url: target + (params ? '?' + params : '') })
    return
  }
  id.value = o?.id || ''
  const rawMode = o?.mode || (id.value ? 'read' : 'all')
  mode.value = rawMode === 'mine' || rawMode === 'read' ? rawMode : 'all'
  mineTab.value = o?.tab === 'favorites' ? 'favorites' : o?.tab === 'drafts' ? 'drafts' : 'published'
})


const isDouyinFeed = computed(
  () => mode.value === 'all' && activeTab.value === 'video' && stories.value.length > 0,
)

function back() {
  uni.navigateBack({ fail: () => go('home') })
}

function startCreate(type: StoryMediaType) {
  showCreateSheet.value = false
  go(type === 'video' ? 'story-video' : 'story-article')
}

const myTotalLikes = computed(() => publishedMine.value.reduce((sum, s) => sum + Number(s.likes || 0), 0))

function switchBrowseMode(next: 'all' | 'mine') {
  if (mode.value === next) return
  mode.value = next
  videoPaused.value = false
  void refresh()
}

function isStoryLiked(storyId: string) {
  return liked.value.includes(storyId)
}

function isStoryFavorited(storyId: string) {
  return fav.value.some(item => item.id === storyId)
}

function creatorAvatarSrc(item: StorySummary) {
  if (item.storeId && item.storeLogoVersion) return storeLogo(item.storeId, item.storeLogoVersion)
  if (item.authorHasAvatar) return storyAuthorAvatar(item.id)
  return ''
}

function creatorInitial(item: StorySummary) {
  return (item.storeName || item.author || item.petName || '宠').trim().slice(0, 1)
}

function openCreator(item: StorySummary) {
  if (item.storeId) go('storefront', { id: item.storeId })
  else go('stories', { id: item.id })
}

function onVideoSwiperChange(e: { detail: { current: number } }) {
  activeVideoIdx.value = e.detail.current
  videoPaused.value = false
}

function toggleVideoPlay(storyId: string) {
  const ctx = uni.createVideoContext('douyin-video-' + storyId)
  if (videoPaused.value) {
    ctx.play()
    videoPaused.value = false
  } else {
    ctx.pause()
    videoPaused.value = true
  }
}

function reactFeedStory(item: StorySummary, kind: 'like' | 'favorite') {
  if (!user.value) {
    toast('请先登录后再操作')
    return
  }
  return run(async () => {
    const active = kind === 'like' ? !isStoryLiked(item.id) : !isStoryFavorited(item.id)
    const counts = await api<{ likes: number; favorites?: number }>(
      '/h5/stories/' + encodeURIComponent(item.id) + '/reaction',
      'PUT',
      { kind, active },
    )
    item.likes = counts.likes
    if (typeof counts.favorites === 'number') item.favorites = counts.favorites
    if (kind === 'like') {
      liked.value = active ? [...new Set([...liked.value, item.id])] : liked.value.filter(x => x !== item.id)
    } else {
      fav.value = active
        ? [item, ...fav.value.filter(x => x.id !== item.id)]
        : fav.value.filter(x => x.id !== item.id)
    }
  })
}

async function fetchStoriesList() {
  const params = [`q=${encodeURIComponent(q.value)}`]
  if (activeTab.value === 'video' || activeTab.value === 'article') {
    params.push(`mediaType=${activeTab.value}`)
  }
  const res = await api<{ stories: StorySummary[] }>('/h5/stories?' + params.join('&'))
  stories.value = res.stories
  activeVideoIdx.value = 0
  videoPaused.value = false
}

async function load() {
  if (mode.value === 'all') {
    await Promise.all([
      fetchStoriesList(),
      user.value
        ? api<{ favorites: StorySummary[]; likedIds: string[] }>('/h5/my-story-reactions')
            .then(r => {
              fav.value = r.favorites
              liked.value = r.likedIds
            })
            .catch(() => {})
        : Promise.resolve(),
    ])
    return
  }
  if (mode.value === 'read') {
    const [detailRes, commentsRes] = await Promise.all([
      api<{ story: StoryDetail }>('/h5/stories/' + encodeURIComponent(id.value)),
      api<{ comments: StoryComment[] }>('/h5/stories/' + encodeURIComponent(id.value) + '/comments').catch(() => ({ comments: [] })),
    ])
    story.value = detailRes.story
    comments.value = commentsRes.comments
    activeSlide.value = 0
  }
  if (!user.value) return
  if (mode.value === 'mine' || mode.value === 'read') {
    const avatarVer = user.value.avatarVersion || ''
    const [r, myRes] = await Promise.all([
      api<{ favorites: StorySummary[]; likedIds: string[] }>('/h5/my-story-reactions'),
      api<{ stories: PersonalStory[] }>('/h5/my-stories'),
      avatarVer && avatarVer !== loadedAvatarVersion
        ? downloadAvatar(avatarVer)
            .then(path => {
              myAvatarPath.value = path
              loadedAvatarVersion = avatarVer
            })
            .catch(() => {})
        : Promise.resolve(),
    ])
    fav.value = r.favorites
    liked.value = r.likedIds
    mine.value = myRes.stories
  }
  if (mode.value === 'write') {
    if (loadedDraft && pets.value.length) return
    const [p, myRes] = await Promise.all([
      listPets(),
      id.value ? api<{ stories: PersonalStory[] }>('/h5/my-stories') : Promise.resolve({ stories: [] }),
    ])
    pets.value = p
    if (myRes.stories.length) mine.value = myRes.stories

    if (!loadedDraft) {
      if (draftId.value) {
        const storeDraft = await getStoreDraft(draftId.value)
        if (storeDraft.kind === 'story') {
          const d = storeDraft.payload
          petId.value = typeof d.petId === 'string' && p.some(x => x.id === d.petId) ? d.petId : p[0]?.id || ''
          title.value = typeof d.title === 'string' ? d.title : ''
          if (typeof d.category === 'string' && storyCategories.some(c => c.id === d.category)) {
            category.value = d.category as StoryCategory
          }
          if (d.mediaType === 'video' || d.mediaType === 'article') {
            mediaType.value = d.mediaType
          }
          const rawScenes = Array.isArray(d.scenes) && d.scenes.length ? d.scenes.map(String) : ['']
          if (mediaType.value === 'video') {
            videoCaption.value = rawScenes[0] || ''
          } else {
            scenes.value = rawScenes.map(text => createScene(text))
          }
          cover.value = typeof d.coverAssetId === 'string' ? d.coverAssetId : ''
          storeId.value = storeDraft.storeId
        }
        loadedDraft = true
      } else if (id.value) {
        const existing = mine.value.find(s => s.id === id.value)
        if (!existing) throw new Error('作品不存在或无法编辑')
        petId.value = existing.petId || p[0]?.id || ''
        title.value = existing.title || ''
        category.value = existing.category || 'daily'
        mediaType.value = existing.mediaType === 'video' ? 'video' : 'article'
        existingHasVideo.value = Boolean(existing.hasVideo)
        videoDuration.value = Number(existing.videoDuration || 0)
        cover.value = existing.coverAssetId || ''
        storeId.value = existing.storeId || initialStoreId.value || ''
        const posSet = new Set(existing.sceneImagePositions ?? [])
        if (mediaType.value === 'video') {
          videoCaption.value = existing.scenes[0] || ''
          videoCoverPath.value = posSet.has(1) ? await downloadStorySceneImage(existing.id, 1).catch(() => '') : ''
        } else {
          const downloaded = await Promise.all(
            existing.scenes.map(async (_text, idx) =>
              posSet.has(idx + 1) ? downloadStorySceneImage(existing.id, idx + 1).catch(() => '') : '',
            ),
          )
          scenes.value = existing.scenes.map((text, idx) => createScene(text, downloaded[idx] || ''))
        }
        loadedDraft = true
      } else {
        petId.value = p[0]?.id || ''
        storeId.value = initialStoreId.value || ''
        loadedDraft = true
      }
    }
    stores.value = await publishingStoreOptions(mediaType.value === 'video' ? 'video' : 'story', storeId.value)
  }
}

const { loading, error, refresh } = pageLoad(load, () => {
  mine.value = []
  fav.value = []
  liked.value = []
  comments.value = []
  loadedDraft = false
  myAvatarPath.value = ''
  loadedAvatarVersion = ''
  stores.value = []
  storeId.value = ''
  pets.value = []
})

watch(activeTab, () => {
  if (mode.value === 'all') void fetchStoriesList().catch(() => {})
})

const { run, busy, error: actionError } = submitAction()

async function pickVideoFile() {
  if (busy.value || choosingPhoto.value) return
  choosingPhoto.value = true
  try {
    const file = await new Promise<{
      tempFilePath: string
      thumbTempFilePath?: string
      duration?: number
      size?: number
    } | null>((resolve, reject) => {
      uni.chooseMedia({
        count: 1,
        mediaType: ['video'],
        sourceType: ['album', 'camera'],
        maxDuration: 60,
        sizeType: ['compressed'],
        success: res => resolve(res.tempFiles?.[0] ?? null),
        fail: err => {
          const msg = String((err as { errMsg?: string })?.errMsg || '')
          if (msg.includes('cancel')) resolve(null)
          else reject(new Error('选择视频失败，请重试'))
        },
      })
    })
    if (!file) return
    if ((file.size || 0) > 50 * 1024 * 1024) {
      throw new Error('视频超过 50MB 限制，请裁剪或缩短时长后再试')
    }
    videoLocalPath.value = file.tempFilePath
    videoDuration.value = Math.round(file.duration || 0)
    videoSizeBytes.value = Number(file.size || 0)
    if (file.thumbTempFilePath) {
      videoCoverPath.value = file.thumbTempFilePath
    }
  } catch (cause) {
    toast(message(cause))
  } finally {
    choosingPhoto.value = false
  }
}

async function pickVideoCover() {
  if (busy.value || choosingPhoto.value) return
  choosingPhoto.value = true
  try {
    const path = await choosePhotoPath(['album', 'camera'], postPhotoLimitMb)
    if (path) videoCoverPath.value = path
  } catch (cause) {
    toast(message(cause))
  } finally {
    choosingPhoto.value = false
  }
}

async function pickScenePhoto(index: number) {
  if (busy.value || choosingPhoto.value) return
  const target = scenes.value[index]
  if (!target) return
  choosingPhoto.value = true
  try {
    const path = await choosePhotoPath(['album', 'camera'], postPhotoLimitMb)
    if (path) target.imagePath = path
  } catch (cause) {
    toast(message(cause))
  } finally {
    choosingPhoto.value = false
  }
}

function previewLocalPhoto(path: string) {
  if (path) uni.previewImage({ urls: [path], current: path })
}

function previewReadImage(src: string) {
  const urls = readSlides.value.map(s => s.image).filter(Boolean)
  if (urls.length) uni.previewImage({ urls, current: src || urls[0] })
}

function moveScene(index: number, delta: -1 | 1) {
  const next = index + delta
  if (next < 0 || next >= scenes.value.length) return
  const copy = scenes.value.slice()
  const [moved] = copy.splice(index, 1)
  copy.splice(next, 0, moved)
  scenes.value = copy
}

function removeScene(index: number) {
  if (scenes.value.length <= 1) return
  scenes.value.splice(index, 1)
}

function addScene() {
  if (scenes.value.length >= 8) return
  scenes.value.push(createScene())
}

async function syncStorySceneImages(storyId: string, rows: EditableScene[]) {
  for (let i = 0; i < rows.length; i += 3) {
    const chunk = rows.slice(i, i + 3)
    uploadStatus.value = `上传分镜配图 ${Math.min(i + chunk.length, rows.length)}/${rows.length}…`
    await Promise.all(
      chunk.map(async (row, offset) => {
        const position = i + offset + 1
        if (row.imagePath) {
          const image = await readPhoto(row.imagePath, postPhotoLimitMb)
          await api(
            `/h5/stories/${encodeURIComponent(storyId)}/scenes/${position}/image`,
            'PUT',
            { image },
            35000,
          )
        } else {
          await api(`/h5/stories/${encodeURIComponent(storyId)}/scenes/${position}/image`, 'DELETE')
        }
      }),
    )
  }
  await api(`/h5/stories/${encodeURIComponent(storyId)}/scenes/images?fromPosition=${rows.length + 1}`, 'DELETE')
}

function saveStoryDraft() {
  if (choosingPhoto.value) return
  if (!storeId.value) return save(false)
  if (!hasStoryDraft.value) {
    toast('请先填写标题或内容再存草稿')
    return
  }
  return run(async () => {
    const firstScene =
      mediaType.value === 'video'
        ? videoCaption.value.trim()
        : scenes.value.map(s => s.text.trim()).find(Boolean) || ''
    const savedDraft = await saveStoreDraft({
      draftId: draftId.value || undefined,
      storeId: storeId.value,
      kind: 'story',
      title: title.value || '未命名创作',
      excerpt: firstScene,
      payload: {
        petId: petId.value,
        title: title.value,
        category: category.value,
        mediaType: mediaType.value,
        scenes: mediaType.value === 'video' ? [videoCaption.value.trim() || ''] : scenes.value.map(s => s.text),
        coverAssetId: cover.value,
        storeId: storeId.value,
      },
    })
    draftId.value = savedDraft.id
    toast('已保存到云端草稿箱')
  })
}

function save(publish: boolean) {
  if (choosingPhoto.value) return
  return run(async () => {
    if (mediaType.value === 'video') {
      if (publish && !videoLocalPath.value && !existingHasVideo.value) {
        throw new Error('请先拍摄或选择一段视频')
      }
      const caption = videoCaption.value.trim() || title.value.trim()
      const data = {
        title: title.value.trim(),
        category: category.value,
        mediaType: 'video' as const,
        videoDuration: videoDuration.value || null,
        scenes: [caption],
        coverAssetId: cover.value || null,
        ...(stores.value.length > 1 ? { storeId: storeId.value || null } : {}),
        publish,
      }
      uploadStatus.value = publish ? '正在保存视频作品…' : '正在保存草稿…'
      try {
        const r = await saveCommunityStory(id, id.value ? data : { ...data, petId: petId.value },
          videoLocalPath.value || videoCoverPath.value ? async storyId => {
            if (videoLocalPath.value) {
              uploadStatus.value = '正在上传视频 0%…'
              await uploadStoryVideo(storyId, videoLocalPath.value, videoDuration.value, pct => {
                uploadStatus.value = `正在上传视频 ${pct}%…`
              })
            }
            if (videoCoverPath.value) {
              uploadStatus.value = '正在上传视频封面…'
              const image = await readPhoto(videoCoverPath.value, postPhotoLimitMb)
              await api(`/h5/stories/${encodeURIComponent(storyId)}/scenes/1/image`, 'PUT', { image }, 35000)
            }
          } : undefined,
        )
        if (publish && draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
        if (publish && showReviewResult(r, true)) return
        toast(r.hidden ? '作品已保存，目前仍隐藏' : publish ? '视频作品已发布' : '草稿已保存')
        uni.redirectTo({ url: '/pages/stories/index?' + (publish && !r.hidden ? 'id=' + r.id : 'mode=mine&tab=drafts') })
      } finally {
        uploadStatus.value = ''
      }
      return
    }

    const nonEmpty = scenes.value.filter(s => s.text.trim())
    if (!nonEmpty.length) throw new Error('请至少填写一幕图文内容')
    const data = {
      title: title.value.trim(),
      category: category.value,
      mediaType: 'article' as const,
      scenes: nonEmpty.map(s => s.text.trim()),
      coverAssetId: cover.value || null,
      ...(stores.value.length > 1 ? { storeId: storeId.value || null } : {}),
      publish,
    }
    uploadStatus.value = publish ? '正在保存图文作品…' : '正在保存草稿…'
    try {
      const r = await saveCommunityStory(id, id.value ? data : { ...data, petId: petId.value },
        nonEmpty.some(s => s.imagePath) || id.value ? storyId => syncStorySceneImages(storyId, nonEmpty) : undefined,
      )
      if (publish && draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
      if (publish && showReviewResult(r, true)) return
      toast(r.hidden ? '作品已保存，目前仍隐藏' : publish ? '图文作品已发布' : '草稿已保存')
      uni.redirectTo({ url: '/pages/stories/index?' + (publish && !r.hidden ? 'id=' + r.id : 'mode=mine&tab=drafts') })
    } finally {
      uploadStatus.value = ''
    }
  })
}

function react(kind: 'like' | 'favorite') {
  if (!user.value) {
    toast('请先登录后再操作')
    return
  }
  return run(async () => {
    const active = kind === 'like' ? !isLiked.value : !saved.value
    await api('/h5/stories/' + encodeURIComponent(id.value) + '/reaction', 'PUT', { kind, active })
    await load()
  })
}

function submitComment() {
  if (!user.value || !reply.value.trim()) return
  return run(async () => {
    const result = await api<SubmissionResult>('/h5/stories/' + encodeURIComponent(id.value) + '/comments', 'POST', { body: reply.value.trim() })
    reply.value = ''
    await load()
    if (!showReviewResult(result)) toast('评论已发布')
  })
}

function deleteComment(commentId: string) {
  return run(async () => {
    if (!(await confirm('删除评论', '确认删除这条评论？'))) return
    await api('/h5/stories/' + encodeURIComponent(id.value) + '/comments/' + encodeURIComponent(commentId), 'DELETE')
    comments.value = comments.value.filter(c => c.id !== commentId)
    toast('评论已删除')
  })
}

function deleteStory() {
  return run(async () => {
    if (!(await confirm('删除作品', '确认删除这篇创作作品？删除后不可恢复。'))) return
    await api('/h5/stories/' + encodeURIComponent(id.value), 'DELETE')
    toast('作品已删除')
    uni.redirectTo({ url: '/pages/stories/index' })
  })
}

function open(s: StorySummary) {
  if (mode.value === 'mine' && mineTab.value === 'drafts') {
    go(s.mediaType === 'video' ? 'story-video' : 'story-article', { id: s.id })
    return
  }
  go('stories', { id: s.id })
}

function formatDate(iso: string) {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

const share = publicShare('stories', () => {
  const item = mode.value==='read' ? story.value : isDouyinFeed.value ? stories.value[activeVideoIdx.value] : undefined
  return {
    title: item?.title || '宠物数字永生',
    params: { id: item?.id },
    imageUrl: item?.hasCover ? publicImage('/h5/stories/' + item.id + '/cover') : undefined,
  }
}, { visible: () => mode.value==='all' || mode.value==='read' })
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>

<template>
  <!-- 1. 沉浸式绘本阅读页 -->
  <view v-if="mode === 'read'" class="story-read-page" :style="layout">
    <view class="story-top-bar">
      <view class="story-top-inner">
        <button class="story-back-btn" aria-label="返回" @tap="back">
          <view class="story-back-chevron" />
        </button>
        <view
          v-if="story?.storeId"
          class="story-author-pill"
          @tap="go('storefront', { id: story.storeId })"
        >
          <view class="story-author-avatar store"><UiIcon name="entry-shop" :size="15" /></view>
          <text class="story-author-name">{{ story.storeName || story.author }}</text>
          <UiIcon name="right" :size="10" />
        </view>
        <view v-else-if="story" class="story-author-pill">
          <view class="story-author-avatar user"><UiIcon name="account-avatar" :size="15" /></view>
          <text class="story-author-name">{{ story.author }}</text>
        </view>
        <text v-else class="story-author-placeholder">数字永生</text>

        <TimelineShare v-if="story" inline />
        <button
          v-if="story"
          id="story-header-share"
          class="story-share-btn"
          aria-label="转发作品"
          open-type="share"
        >
          <view class="story-share-icon" />
        </button>
      </view>
    </view>


    <view v-if="loading || error || actionError" class="story-state-wrap">
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
    </view>

    <template v-if="story">
      <!-- 视频播放器 / 图文翻页绘本 / 条漫长图 -->
      <view v-if="story.mediaType === 'video' && story.hasVideo" class="story-video-stage">
        <video
          id="story-video-player"
          class="story-video-player"
          :src="storyVideoUrl(story.id)"
          :poster="story.hasCover ? publicImage('/h5/stories/' + story.id + '/cover') : ''"
          controls
          show-center-play-btn
          show-fullscreen-btn
          enable-progress-gesture
          object-fit="contain"
        />
      </view>
      <view v-else-if="readStyle === 'flip'" class="story-stage">
        <swiper
          class="story-swiper"
          :current="activeSlide"
          @change="activeSlide = $event.detail.current"
        >
          <swiper-item v-for="slide in readSlides" :key="slide.pos">
            <view class="story-slide">
              <image
                v-if="slide.image"
                class="story-slide-img"
                :src="slide.image"
                mode="aspectFill"
                @tap="previewReadImage(slide.image)"
              />
              <view v-else class="story-quote-stage">
                <text class="story-quote-num">第 {{ slide.pos }} 幕</text>
                <text class="story-quote-text">{{ slide.text }}</text>
                <text class="story-quote-pet">🐾 {{ story.petName }}</text>
              </view>
            </view>
          </swiper-item>
        </swiper>
        <view class="story-stage-bar">
          <text class="story-page-pill">{{ activeSlide + 1 }} / {{ readSlides.length }}</text>
          <button
            v-if="readSlides.length > 1"
            class="story-mode-pill"
            @tap="readStyle = 'scroll'"
          >
            切长图模式
          </button>
        </view>
        <view v-if="readSlides[activeSlide]" class="story-caption-card">
          <text class="story-caption-index">第 {{ activeSlide + 1 }} 幕</text>
          <text class="story-caption-text">{{ readSlides[activeSlide].text }}</text>
        </view>
      </view>

      <view v-else class="story-scroll-stage">
        <view class="story-scroll-switch">
          <text class="sub">共 {{ readSlides.length }} 幕 · 长图浏览中</text>
          <button class="story-mode-pill light" @tap="readStyle = 'flip'">切翻页绘本</button>
        </view>
        <view v-for="slide in readSlides" :key="slide.pos" class="story-strip-block">
          <image
            v-if="slide.image"
            class="story-strip-img"
            :src="slide.image"
            mode="widthFix"
            @tap="previewReadImage(slide.image)"
          />
          <view class="story-strip-caption">
            <text class="story-caption-index">第 {{ slide.pos }} 幕</text>
            <text class="story-caption-text">{{ slide.text }}</text>
          </view>
        </view>
      </view>

      <!-- 标题、分类与作者操作 -->
      <view class="story-article">
        <view class="story-meta-tags">
          <text :class="['story-type-pill', story.mediaType === 'video' ? 'video' : 'article']">
            {{ story.mediaType === 'video' ? '视频作品' : '图文作品' }}
          </text>
          <text class="story-cat-pill">{{ storyCategoryLabel(story.category) }}</text>
          <text class="story-pet-pill">🐾 {{ story.petName }}</text>
          <text v-if="story.mediaType === 'video' && formatVideoDuration(story.videoDuration)" class="story-pet-pill">
            {{ formatVideoDuration(story.videoDuration) }}
          </text>
          <text v-else-if="story.mediaType !== 'video' && story.sceneCount > 1" class="story-pet-pill">{{ story.sceneCount }} 幕</text>
          <text v-if="story.locationLabel" class="story-pet-pill">📍 {{ story.locationLabel }}</text>
          <ContentReport v-if="!isOwner" kind="story" :source-id="story.id" />
        </view>
        <text class="story-article-title">{{ story.title }}</text>
        <text v-if="story.mediaType === 'video' && story.scenes.length" class="story-video-desc">
          {{ story.scenes.join('\n') }}
        </text>

        <view v-if="isOwner" class="story-owner-actions">
          <button class="story-owner-btn" @tap="go(story.mediaType === 'video' ? 'story-video' : 'story-article', { id: story.id })">编辑作品</button>
          <button class="story-owner-btn danger" :disabled="busy" @tap="deleteStory">删除作品</button>
        </view>
      </view>

      <view v-if="!user" class="story-login-wrap"><LoginCard /></view>

      <!-- 评论区 -->
      <view class="story-comments-section">
        <text class="story-comments-heading">评论（{{ comments.length }}）</text>
        <view v-if="comments.length" class="story-comment-list">
          <view v-for="c in comments" :key="c.id" class="story-comment-item">
            <view class="story-comment-head">
              <text class="story-comment-author">{{ c.author }}</text>
              <view class="story-comment-right">
                <text class="story-comment-date">{{ formatDate(c.createdAt) }}</text>
                <ContentReport v-if="user?.id !== c.userId" kind="storyComment" :source-id="c.id" />
                <button v-if="user?.id === c.userId" class="story-comment-del" :disabled="busy" @tap="deleteComment(c.id)">
                  删除
                </button>
              </view>
            </view>
            <text class="story-comment-body">{{ c.body }}</text>
          </view>
        </view>
        <text v-else class="story-comment-empty">还没有评论，来夸夸这只毛孩子吧</text>
      </view>

      <!-- 底部互动栏 -->
      <view class="story-bottom-bar">
        <view class="story-reply-pill">
          <input
            v-if="user"
            v-model="reply"
            class="story-reply-input"
            :always-embed="true"
            maxlength="500"
            placeholder="说点什么…"
            confirm-type="send"
            @confirm="reply.trim() && submitComment()"
          />
          <text v-else class="story-reply-guest">登录后即可评论、点赞</text>
          <button v-if="user && reply.trim()" class="story-reply-send" :disabled="busy" @tap="submitComment">
            发送
          </button>
        </view>
        <view class="story-bottom-actions">
          <button :class="['story-stat-btn', { active: isLiked }]" :disabled="busy" @tap="react('like')">
            <text class="story-stat-glyph">{{ isLiked ? '♥' : '♡' }}</text>
            <text class="story-stat-num">{{ story.likes || '赞' }}</text>
          </button>
          <button :class="['story-stat-btn', { active: saved }]" :disabled="busy" @tap="react('favorite')">
            <UiIcon :name="saved ? 'star-active' : 'star'" :size="17" />
            <text class="story-stat-num">{{ saved ? '已藏' : '收藏' }}</text>
          </button>
        </view>
      </view>
    </template>
  </view>

  <!-- 2. 极简图文绘本创作器 -->
  <view v-else-if="mode === 'write'" class="story-compose-page" :style="layout">
    <view class="story-top-bar">
      <view class="story-top-inner">
        <button class="story-back-btn" aria-label="返回" @tap="back">
          <view class="story-back-chevron" />
        </button>
        <text class="story-compose-title">
          {{ id ? (mediaType === 'video' ? '编辑视频作品' : '编辑图文作品') : mediaType === 'video' ? '视频创作' : '图文创作' }}
        </text>
        <button
          v-if="user"
          id="save-story-draft"
          class="compose-top-draft-btn"
          :disabled="busy || choosingPhoto || (storeId ? !hasStoryDraft : (!title.trim() || !petId))"
          @tap="saveStoryDraft"
        >
          存草稿
        </button>
      </view>
    </view>

    <view v-if="loading || error || actionError || !user" class="story-state-wrap">
      <LoadState :loading="loading && !pets.length" :error="error" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <LoginCard v-if="!user" />
    </view>

    <template v-if="user">
      <view class="story-compose-body">
        <!-- 作品类型切换（新建时自由切换视频/图文） -->
        <view v-if="!id" class="compose-mode-switch">
          <view
            :class="['compose-mode-tab', { active: mediaType === 'video' }]"
            @tap="mediaType = 'video'"
          >
            <text>视频创作</text>
          </view>
          <view
            :class="['compose-mode-tab', { active: mediaType === 'article' }]"
            @tap="mediaType = 'article'"
          >
            <text>图文创作</text>
          </view>
        </view>

        <!-- 视频创作区 -->
        <template v-if="mediaType === 'video'">
          <view class="video-upload-section">
            <view v-if="videoPreviewSrc" class="video-preview-card">
              <video
                class="video-preview-player"
                :src="videoPreviewSrc"
                :poster="videoCoverPath || (id && existingHasVideo ? publicImage('/h5/stories/' + id + '/cover') : '')"
                controls
                object-fit="contain"
              />
              <view class="video-preview-bar">
                <text class="video-preview-meta">
                  {{ formatVideoDuration(videoDuration) || '已选择视频' }}
                  {{ videoSizeBytes ? ` · ${(videoSizeBytes / (1024 * 1024)).toFixed(1)} MB` : '' }}
                </text>
                <view class="video-preview-actions">
                  <button class="video-mini-btn" :disabled="busy || choosingPhoto" @tap="pickVideoCover">
                    {{ videoCoverPath ? '更换封面' : '选封面图' }}
                  </button>
                  <button class="video-mini-btn primary" :disabled="busy || choosingPhoto" @tap="pickVideoFile">
                    重选视频
                  </button>
                </view>
              </view>
              <view v-if="videoCoverPath" class="video-cover-strip">
                <image class="video-cover-thumb" :src="videoCoverPath" mode="aspectFill" @tap="previewLocalPhoto(videoCoverPath)" />
                <text class="video-cover-hint">当前作品封面图（展示在创作社区列表）</text>
              </view>
            </view>
            <button
              v-else
              id="story-pick-video"
              class="video-upload-box"
              :disabled="busy || choosingPhoto"
              @tap="pickVideoFile"
            >
              <view class="video-upload-icon">▶</view>
              <text class="video-upload-title">拍摄或从相册上传宠物视频</text>
              <text class="video-upload-sub">支持 MP4 / MOV，最长 60 秒，50MB 以内</text>
            </button>
          </view>

          <view class="compose-title-box">
            <input
              id="story-title-input"
              v-model="title"
              class="compose-title-input"
              :always-embed="true"
              maxlength="100"
              placeholder="给这条宠物视频起个吸引人的标题"
              placeholder-style="color: #b5b2ac; font-weight: 500;"
              :disabled="busy"
            />
          </view>

          <textarea
            id="story-video-caption"
            v-model="videoCaption"
            class="video-caption-input"
            maxlength="500"
            placeholder="介绍一下视频内容、拍摄趣事或养宠心得（选填）"
            placeholder-style="color: #b5b2ac;"
            :disabled="busy"
          />
        </template>

        <!-- 图文创作区 -->
        <template v-else>
          <!-- 标题 -->
          <view class="compose-title-box">
            <input
              id="story-title-input"
              v-model="title"
              class="compose-title-input"
              :always-embed="true"
              maxlength="100"
              placeholder="给这篇图文作品起个好听的标题"
              placeholder-style="color: #b5b2ac; font-weight: 500;"
              :disabled="busy"
            />
          </view>

          <!-- 图文分镜列表（1-8 幕） -->
          <view class="scenes-head">
            <text class="scenes-label">图文内容（{{ scenes.length }}/8 幕）</text>
            <text class="scenes-hint">第一张配图将自动作为作品封面</text>
          </view>

          <view class="scene-list">
            <view v-for="(scene, idx) in scenes" :key="scene.uid" class="scene-card">
              <view class="scene-card-top">
                <text class="scene-badge">第 {{ idx + 1 }} 幕</text>
                <view class="scene-card-tools">
                  <button v-if="idx > 0" class="scene-tool-btn" :disabled="busy" @tap="moveScene(idx, -1)">上移</button>
                  <button v-if="idx < scenes.length - 1" class="scene-tool-btn" :disabled="busy" @tap="moveScene(idx, 1)">下移</button>
                  <button v-if="scenes.length > 1" class="scene-tool-btn danger" :disabled="busy" @tap="removeScene(idx)">删除</button>
                </view>
              </view>
              <view class="scene-card-main">
                <view v-if="scene.imagePath" class="scene-photo-box">
                  <image
                    class="scene-photo-img"
                    :src="scene.imagePath"
                    mode="aspectFill"
                    @tap="previewLocalPhoto(scene.imagePath)"
                  />
                  <button
                    class="scene-photo-remove"
                    aria-label="移除配图"
                    :disabled="busy || choosingPhoto"
                    @tap.stop="scene.imagePath = ''"
                  >
                    ×
                  </button>
                </view>
                <button
                  v-else
                  :id="'scene-pick-img-' + idx"
                  class="scene-photo-add"
                  :disabled="busy || choosingPhoto"
                  @tap="pickScenePhoto(idx)"
                >
                  <UiIcon name="picture" :size="20" />
                  <text>配图</text>
                </button>

                <textarea
                  :id="'scene-text-' + idx"
                  v-model="scene.text"
                  class="scene-textarea"
                  maxlength="500"
                  :placeholder="`写下第 ${idx + 1} 幕的台词、故事或小知识…`"
                  :disabled="busy"
                />
              </view>
            </view>
          </view>

          <button
            v-if="scenes.length < 8"
            id="story-add-scene"
            class="scene-add-btn"
            :disabled="busy"
            @tap="addScene"
          >
            <UiIcon name="plus" :size="13" />
            <text>添加一幕图文</text>
          </button>
        </template>

        <!-- 属性行：选择宠物（必选） + 可选门店 -->
        <view class="compose-rows">
          <view v-if="!id" class="compose-row">
            <view class="compose-row-icon"><UiIcon name="account-pets" :size="17" /></view>
            <text class="compose-row-label">主角宠物</text>
            <text class="compose-required">*</text>
            <view class="compose-row-right">
              <ChoiceField
                v-if="pets.length"
                v-model="petId"
                :options="petOptions"
                appearance="text"
                :disabled="busy"
              />
              <button v-else class="compose-add-pet-btn" @tap="go('pet-edit')">先添加宠物 ›</button>
            </view>
          </view>

          <view v-if="stores.length > 1" class="compose-row">
            <view class="compose-row-icon"><UiIcon name="entry-shop" :size="17" /></view>
            <text class="compose-row-label">发布身份</text>
            <view class="compose-row-right">
              <ChoiceField v-model="storeId" :options="stores" appearance="text" :disabled="busy" />
            </view>
          </view>
        </view>

        <text v-if="uploadStatus" class="upload-progress">{{ uploadStatus }}</text>
      </view>

      <view class="compose-bottom-bar">
        <button
          id="story-publish-btn"
          class="compose-publish-btn"
          :loading="busy"
          :disabled="!canPublish"
          @tap="save(true)"
        >
          {{ mediaType === 'video' ? '立即发布视频作品' : '立即发布图文作品' }}
        </button>
      </view>
    </template>
  </view>

  <!-- 3. 创作社区发现页 & 我的作品页 -->
  <view
    v-else
    :class="['story-browse-page', isDouyinFeed ? 'douyin-mode' : 'screen menu-screen', { 'community-mode': mode === 'all' && !isDouyinFeed }]"
    :style="layout"
  >
    <!-- 3A. 抖音式全屏竖向刷视频模式（视频 Tab 且有视频作品时） -->
    <template v-if="isDouyinFeed">
      <view class="douyin-top-bar">
        <view class="douyin-top-inner">
          <view class="douyin-back-btn" @tap="back">
            <view class="douyin-back-chevron" />
          </view>
          <view class="douyin-top-tabs">
            <view
              v-for="tab in communityTabs"
              :key="tab.id"
              :class="['douyin-top-tab', { active: activeTab === tab.id }]"
              @tap="activeTab = tab.id"
            >
              <text class="douyin-top-tab-label">{{ tab.label }}</text>
              <view v-if="activeTab === tab.id" class="douyin-top-tab-bar" />
            </view>
          </view>
        </view>
      </view>

      <swiper
        class="douyin-swiper"
        vertical
        :current="activeVideoIdx"
        :duration="260"
        @change="onVideoSwiperChange"
      >
        <swiper-item v-for="(v, idx) in stories" :key="v.id" class="douyin-item">
          <view class="douyin-stage">
            <video
              v-if="idx === activeVideoIdx"
              :id="'douyin-video-' + v.id"
              class="douyin-video"
              :src="storyVideoUrl(v.id)"
              :poster="v.hasCover ? publicImage('/h5/stories/' + v.id + '/cover') : ''"
              autoplay
              loop
              :controls="false"
              :show-center-play-btn="false"
              :show-play-btn="false"
              :show-fullscreen-btn="false"
              :enable-progress-gesture="true"
              :object-fit="videoExpanded ? 'cover' : 'contain'"
              @tap="toggleVideoPlay(v.id)"
            />
            <image
              v-else-if="v.hasCover"
              class="douyin-poster"
              :src="publicImage('/h5/stories/' + v.id + '/cover')"
              :mode="videoExpanded ? 'aspectFill' : 'aspectFit'"
            />
            <view v-else class="douyin-poster-blank" />

            <!-- 暂停指示图标 -->
            <view
              v-if="idx === activeVideoIdx && videoPaused"
              class="douyin-pause-indicator"
              @tap="toggleVideoPlay(v.id)"
            >
              <text class="douyin-pause-glyph">▶</text>
            </view>

            <!-- 底部暗色渐变遮罩 -->
            <view class="douyin-bottom-shade" />

            <!-- 最右侧操作栏：发布者头像、点赞、收藏、转发、放大/缩小切换 -->
            <view class="douyin-rail">
              <view class="douyin-avatar-wrap" @tap.stop="openCreator(v)">
                <image
                  v-if="creatorAvatarSrc(v)"
                  class="douyin-avatar-img"
                  :src="creatorAvatarSrc(v)"
                  mode="aspectFill"
                />
                <view v-else class="douyin-avatar-fallback">
                  <text>{{ creatorInitial(v) }}</text>
                </view>
                <view v-if="v.storeId" class="douyin-store-dot">店</view>
              </view>

              <view
                :class="['douyin-rail-item', { liked: isStoryLiked(v.id) }]"
                @tap.stop="reactFeedStory(v, 'like')"
              >
                <text class="douyin-rail-glyph">{{ isStoryLiked(v.id) ? '♥' : '♡' }}</text>
                <text class="douyin-rail-count">{{ v.likes || '赞' }}</text>
              </view>

              <view
                :class="['douyin-rail-item', { favorited: isStoryFavorited(v.id) }]"
                @tap.stop="reactFeedStory(v, 'favorite')"
              >
                <text class="douyin-rail-glyph">{{ isStoryFavorited(v.id) ? '★' : '☆' }}</text>
                <text class="douyin-rail-count">{{ v.favorites || '收藏' }}</text>
              </view>

              <button class="douyin-rail-item douyin-share-btn" open-type="share" @tap.stop>
                <view class="douyin-icon-share" />
                <text class="douyin-rail-count">转发</text>
              </button>

              <view
                id="douyin-scale-toggle"
                class="douyin-rail-item"
                @tap.stop="videoExpanded = !videoExpanded"
              >
                <view :class="['douyin-icon-scale', { shrink: videoExpanded }]" />
                <text class="douyin-rail-count">{{ videoExpanded ? '缩小' : '放大' }}</text>
              </view>
            </view>

            <!-- 左下角创作者与标题信息 -->
            <view class="douyin-info" @tap.stop="open(v)">
              <view class="douyin-author-row">
                <text class="douyin-author">@{{ v.storeName || v.author }}</text>
                <text class="douyin-pet-tag">🐾 {{ v.petName }}</text>
              </view>
              <text class="douyin-title">{{ v.title }}</text>
              <view class="douyin-meta-row">
                <text class="douyin-meta-chip">{{ storyCategoryLabel(v.category) }}</text>
                <text class="douyin-meta-chip">评论 {{ v.commentCount || 0 }} ›</text>
              </view>
            </view>
          </view>
        </swiper-item>
      </swiper>
    </template>


    <!-- 3B. 双列卡片流模式（全部 / 图文 / 我的作品 / 视频空态） -->
    <template v-else>
      <BrowseToolbar
        v-if="mode === 'all'"
        v-model="q"
        placeholder="搜索视频、图文或宠物"
        @search="refresh"
      />
      <BrowseToolbar v-else title="我的作品" />

      <!-- 创作社区顶部横向切换（全部 / 视频 / 图文） -->
      <view v-if="mode === 'all'" class="story-browse-bar">
        <scroll-view class="story-cat-scroll" scroll-x :show-scrollbar="false" enable-flex>
          <view class="story-cat-list">
            <view
              v-for="tab in communityTabs"
              :key="tab.id"
              :class="['story-nav-tab', { active: activeTab === tab.id }]"
              @tap="activeTab = tab.id"
            >
              <text class="story-nav-label">{{ tab.label }}</text>
              <view v-if="activeTab === tab.id" class="story-nav-bar" />
            </view>
          </view>
        </scroll-view>
      </view>

      <!-- 数字永生：交互视频与数码乐园快捷入口 -->
      <button v-if="mode === 'all'" class="digivice-banner" hover-class="digivice-pressed" @tap="go('digital-companion')">
        <view class="digivice-copy">
          <view class="digivice-badge-row">
            <text class="digivice-badge">🎮 互动生成</text>
            <text class="digivice-sub">即时交互视频 · 数码养成游戏</text>
          </view>
          <text class="digivice-title">进入数字永生 · 数码乐园</text>
        </view>
        <text class="digivice-go">去互动 ›</text>
      </button>

      <!-- 我的作品：先展示黑金创作者名片卡，再接作品/收藏切换 -->
      <template v-if="mode === 'mine' && user">
        <view class="mine-hero-card">
          <view class="mine-hero-glow" />
          <view class="mine-hero-top">
            <image v-if="myAvatarPath" class="mine-hero-avatar-img" :src="myAvatarPath" mode="aspectFill" />
            <view v-else class="mine-hero-avatar">
              <text>{{ (user.displayName || '宠').slice(0, 1) }}</text>
            </view>
            <view class="mine-hero-meta">
              <view class="mine-hero-name-row">
                <text class="mine-hero-name">{{ user.displayName || '宠物创作者' }}</text>
                <text class="mine-hero-tag">创作者</text>
              </view>
              <text class="mine-hero-desc">用视频与图文记录毛孩子的高光时刻</text>
            </view>
          </view>
          <view class="mine-hero-stats">
            <view class="mine-stat-item" @tap="mineTab = 'published'">
              <text class="mine-stat-num">{{ publishedMine.length }}</text>
              <text class="mine-stat-label">作品</text>
            </view>
            <view class="mine-stat-divider" />
            <view class="mine-stat-item">
              <text class="mine-stat-num">{{ myTotalLikes }}</text>
              <text class="mine-stat-label">获赞</text>
            </view>
            <view class="mine-stat-divider" />
            <view class="mine-stat-item" @tap="mineTab = 'favorites'">
              <text class="mine-stat-num">{{ fav.length }}</text>
              <text class="mine-stat-label">收藏</text>
            </view>
          </view>
        </view>

        <view class="story-browse-bar mine-tabs-bar">
          <view class="story-mine-tabs">
            <view :class="['story-nav-tab', { active: mineTab === 'published' }]" @tap="mineTab = 'published'">
              <text class="story-nav-label">作品{{ publishedMine.length ? ` (${publishedMine.length})` : '' }}</text>
              <view v-if="mineTab === 'published'" class="story-nav-bar" />
            </view>
            <view :class="['story-nav-tab', { active: mineTab === 'drafts' }]" @tap="mineTab = 'drafts'">
              <text class="story-nav-label">草稿{{ draftMine.length ? ` (${draftMine.length})` : '' }}</text>
              <view v-if="mineTab === 'drafts'" class="story-nav-bar" />
            </view>
            <view :class="['story-nav-tab', { active: mineTab === 'favorites' }]" @tap="mineTab = 'favorites'">
              <text class="story-nav-label">收藏{{ fav.length ? ` (${fav.length})` : '' }}</text>
              <view v-if="mineTab === 'favorites'" class="story-nav-bar" />
            </view>
          </view>
        </view>
      </template>

      <LoadState :loading="loading && !list.length" :error="error" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <LoginCard v-if="mode === 'mine' && !user" />

      <view v-if="list.length" :class="['story-grid', { community: mode === 'all' }]">
        <view v-for="s in list" :key="s.id" class="story-card" hover-class="studio-card-press" @tap="open(s)">
          <view class="story-card-cover">
            <image
              v-if="s.hasCover && s.publishedAt && !s.hidden"
              class="story-card-img"
              mode="aspectFill"
              lazy-load
              :src="publicImage('/h5/stories/' + s.id + '/cover')"
            />
            <view v-else class="story-card-placeholder">
              <text v-if="s.mediaType === 'video'" class="story-card-video-glyph">▶</text>
              <view v-else class="studio-empty-glyph community" />
              <text>{{ s.petName }}</text>
            </view>
            <view class="story-card-scrim" />
            <view v-if="s.mediaType === 'video'" class="story-play-badge">▶</view>
            <text v-if="mode === 'mine' && mineTab === 'drafts'" class="story-card-state">
              {{ s.hidden ? '已隐藏' : '草稿' }}
            </text>
            <text v-else-if="s.mediaType !== 'video'" class="story-card-cat">{{ storyCategoryLabel(s.category) }}</text>
            <text class="story-card-scenes">
              {{ s.mediaType === 'video' ? (formatVideoDuration(s.videoDuration) || '视频') : `${s.sceneCount} 幕` }}
            </text>
          </view>
          <view class="story-card-copy">
            <text class="story-card-title">{{ s.title }}</text>
            <view class="story-card-foot">
              <view class="story-card-author-wrap">
                <image
                  v-if="creatorAvatarSrc(s)"
                  class="story-card-mini-avatar"
                  :src="creatorAvatarSrc(s)"
                  mode="aspectFill"
                />
                <view v-else class="story-card-mini-avatar fallback">
                  <text>{{ creatorInitial(s) }}</text>
                </view>
                <text class="story-card-author">{{ s.petName }} · {{ s.author }}</text>
              </view>
              <text v-if="mode === 'mine' && mineTab === 'drafts'" class="story-card-edit-hint">继续编辑 ›</text>
              <view v-else class="story-card-likes">
                <text class="story-card-heart">♥</text>
                <text>{{ s.likes }}</text>
              </view>
            </view>
            <StoreLink v-if="s.storeId" :store-id="s.storeId" :name="s.storeName" />
          </view>
        </view>
      </view>

      <!-- 创作社区极简纯文字空态 -->
      <view v-else-if="!loading && !error && mode === 'all'" class="community-empty-text">
        <text>
          {{
            q.trim()
              ? '没有找到相关作品'
              : activeTab === 'video'
                ? '暂无视频作品，点下方「+」发布第一条'
                : activeTab === 'article'
                  ? '暂无图文作品，点下方「+」发布第一篇'
                  : '暂无创作作品，点下方「+」发布第一篇'
          }}
        </text>
      </view>

      <!-- 我的作品空态（保持原样式不变） -->
      <view v-else-if="!loading && !error && user" class="story-empty-state">
        <view class="story-empty-badge">
          <view
            :class="[
              'studio-empty-glyph',
              mineTab === 'favorites' ? 'fav' : 'mine',
            ]"
          />
        </view>
        <text class="story-empty-title">
          {{
            mineTab === 'favorites'
              ? '还没有收藏的作品'
              : mineTab === 'drafts'
                ? '暂无未发布的草稿'
                : '还没有发布过作品'
          }}
        </text>
        <text class="story-empty-sub">
          {{
            mineTab === 'favorites'
              ? '去创作社区逛逛，收藏喜欢的视频或图文即可回看'
              : mineTab === 'drafts'
                ? '创作时点右上角「存草稿」，随时可在这里继续编辑'
                : '记录毛孩子的日常短视频与图文绘本故事'
          }}
        </text>
        <view v-if="mineTab !== 'favorites'" class="story-empty-actions">
          <view class="story-empty-cta primary" hover-class="studio-press" @tap="startCreate('video')">
            <text class="story-empty-play">▶</text>
            <text>发视频</text>
          </view>
          <view class="story-empty-cta" hover-class="studio-press" @tap="startCreate('article')">
            <text>写图文</text>
          </view>
        </view>
      </view>
    </template>

    <!-- 底部三板块导航栏：创作社区 · 开始创作 · 我的作品 -->
    <view :class="['studio-tabbar', { dark: isDouyinFeed }]">
      <view
        id="tab-story-community"
        :class="['studio-tab', { active: mode === 'all' }]"
        @tap="switchBrowseMode('all')"
      >
        <view class="studio-icon community" />
        <text class="studio-tab-label">创作社区</text>
      </view>

      <view id="story-create-btn" class="studio-tab create" hover-class="studio-create-pressed" @tap="showCreateSheet = true">
        <view class="studio-create-pill">
          <view class="studio-plus-glyph" />
        </view>
        <text class="studio-tab-label create">开始创作</text>
      </view>

      <view
        id="tab-story-mine"
        :class="['studio-tab', { active: mode === 'mine' }]"
        @tap="switchBrowseMode('mine')"
      >
        <view class="studio-icon mine" />
        <text class="studio-tab-label">我的作品</text>
      </view>
    </view>

    <!-- 开始创作：底部左右双图卡片选择面板（视频创作 / 图文创作） -->
    <view v-if="showCreateSheet" class="create-sheet-mask" @tap="showCreateSheet = false">
      <view class="create-sheet-panel" @tap.stop>
        <view class="create-sheet-head">
          <view
            id="close-create-sheet"
            class="create-sheet-close"
            hover-class="studio-press"
            aria-label="取消创作"
            @tap="showCreateSheet = false"
          >
            <text class="create-close-glyph">×</text>
          </view>
          <text class="create-sheet-title">开始创作</text>
          <view class="create-sheet-spacer" />
        </view>
        <text class="create-sheet-sub">选择一种形式，分享毛孩子的精彩瞬间</text>
        <view class="create-sheet-grid">
          <view
            id="create-video-option"
            class="create-tile-card"
            hover-class="studio-card-press"
            @tap="startCreate('video')"
          >
            <image class="create-tile-bg" src="/static/story-create-video.jpg" mode="aspectFill" />
            <view class="create-tile-scrim" />
            <view class="create-tile-badge video">▶</view>
            <view class="create-tile-copy">
              <text class="create-tile-name">视频创作</text>
              <text class="create-tile-desc">拍摄或上传宠物短视频</text>
            </view>
          </view>
          <view
            id="create-article-option"
            class="create-tile-card"
            hover-class="studio-card-press"
            @tap="startCreate('article')"
          >
            <image class="create-tile-bg" src="/static/story-create-article.jpg" mode="aspectFill" />
            <view class="create-tile-scrim" />
            <view class="create-tile-badge article">✦</view>
            <view class="create-tile-copy">
              <text class="create-tile-name">图文创作</text>
              <text class="create-tile-desc">记录宠物日常与养宠故事</text>
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
/* 通用自定义顶栏 */
.story-top-bar {
  position: sticky;
  top: 0;
  z-index: 30;
  padding-top: var(--tab-start, 44px);
  padding-right: var(--tab-clearance, 96px);
  padding-left: 10px;
  padding-bottom: 6px;
  background: rgba(255, 255, 255, 0.98);
  border-bottom: 1px solid var(--border);
}
.story-top-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--tab-row-height, 40px);
}
.story-back-btn {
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
.story-back-chevron {
  width: 10px;
  height: 10px;
  margin-left: 4px;
  border-left: 2px solid var(--ink);
  border-bottom: 2px solid var(--ink);
  transform: rotate(45deg);
}
.story-author-pill {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.story-author-avatar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
}
.story-author-avatar.store { background: var(--accent-soft); }
.story-author-avatar.user { background: var(--accent-wash); }
.story-author-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #221f1a;
  font-size: 14.5px;
  font-weight: 750;
}
.story-author-placeholder,
.story-compose-title {
  flex: 1;
  color: #221f1a;
  font-size: 15px;
  font-weight: 750;
}
.story-share-btn {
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
.story-share-icon {
  width: 16px;
  height: 16px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23263324' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7'/%3E%3Cpolyline points='16 6 12 2 8 6'/%3E%3Cline x1='12' y1='2' x2='12' y2='15'/%3E%3C/svg%3E");
}
.story-state-wrap { padding: 12px 14px 0; }

/* 1. 阅读页 */
.story-read-page {
  min-height: 100vh;
  background: #ffffff;
  padding-bottom: calc(74px + env(safe-area-inset-bottom, 0px));
}
.story-stage {
  position: relative;
  background: var(--accent-wash);
}
.story-swiper {
  width: 100%;
  height: min(98vw, 410px);
}
.story-slide {
  width: 100%;
  height: 100%;
}
.story-slide-img {
  display: block;
  width: 100%;
  height: 100%;
}
.story-quote-stage {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  width: 100%;
  height: 100%;
  padding: 28px 26px;
  background: linear-gradient(155deg, var(--accent-soft) 0%, var(--accent-wash) 58%, #f2ebff 100%);
  text-align: center;
}
.story-quote-num {
  padding: 3px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.86);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 800;
}
.story-quote-text {
  color: var(--ink);
  font-size: 17px;
  font-weight: 700;
  line-height: 1.68;
}
.story-quote-pet {
  color: #7c6f59;
  font-size: 12.5px;
  font-weight: 600;
}
.story-stage-bar {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.story-page-pill,
.story-mode-pill {
  padding: 3px 10px;
  border: 0;
  border-radius: 999px;
  background: rgba(38, 51, 36, 0.56);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.5;
}
.story-mode-pill.light {
  background: var(--accent-soft);
  color: var(--accent-ink);
}
.story-caption-card {
  padding: 14px 16px;
  background: #ffffff;
  border-bottom: 1px solid var(--border);
}
.story-caption-index {
  display: inline-block;
  margin-bottom: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 800;
}
.story-caption-text {
  display: block;
  color: #2e2a23;
  font-size: 15px;
  line-height: 1.7;
  white-space: pre-wrap;
}

.story-scroll-stage {
  background: #ffffff;
}
.story-scroll-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  background: var(--accent-wash);
  border-bottom: 1px solid var(--border);
}
.story-strip-block {
  border-bottom: 1px solid var(--border);
}
.story-strip-img {
  display: block;
  width: 100%;
}
.story-strip-caption {
  padding: 12px 16px 14px;
}

.story-article {
  padding: 14px 16px 16px;
}
.story-meta-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.story-cat-pill {
  padding: 2px 9px;
  border-radius: 999px;
  background: #f0e8ff;
  color: #5b3a99;
  font-size: 11.5px;
  font-weight: 750;
}
.story-pet-pill {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--accent-wash);
  color: #70685a;
  font-size: 11.5px;
  font-weight: 600;
}
.story-article-title {
  display: block;
  color: #1f1d1a;
  font-size: 19px;
  font-weight: 850;
  line-height: 1.38;
}
.story-owner-actions {
  display: flex;
  gap: 10px;
  margin-top: 12px;
}
.story-owner-btn {
  min-height: 30px;
  padding: 3px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: #5b5241;
  font-size: 12px;
  font-weight: 700;
}
.story-owner-btn.danger {
  border-color: #f2dad4;
  background: #fdf2ef;
  color: #a63d30;
}
.story-login-wrap { padding: 0 14px 12px; }

.story-comments-section {
  padding: 16px 16px 20px;
  border-top: 8px solid var(--canvas);
}
.story-comments-heading {
  display: block;
  margin-bottom: 12px;
  color: #1f1d1a;
  font-size: 15px;
  font-weight: 800;
}
.story-comment-item {
  padding: 10px 0;
  border-top: 1px solid var(--border);
}
.story-comment-item:first-child { border-top: 0; padding-top: 2px; }
.story-comment-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.story-comment-author { color: #6b6356; font-size: 12.5px; font-weight: 700; }
.story-comment-right { display: flex; align-items: center; gap: 8px; }
.story-comment-date { color: #9c9588; font-size: 11px; }
.story-comment-del {
  min-height: 22px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: #9e9688;
  font-size: 11.5px;
}
.story-comment-body {
  display: block;
  margin-top: 4px;
  color: #2c2924;
  font-size: 14px;
  line-height: 1.55;
}
.story-comment-empty {
  display: block;
  padding: 18px 0 8px;
  color: #9b9486;
  font-size: 13px;
  text-align: center;
}

.story-bottom-bar {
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
.story-reply-pill {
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
.story-reply-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 13.5px;
}
.story-reply-guest { color: #8f887a; font-size: 13px; }
.story-reply-send {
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
.story-bottom-actions { display: flex; flex: none; align-items: center; gap: 4px; }
.story-stat-btn {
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
.story-stat-btn.active { color: #d4472a; }
.story-stat-glyph { font-size: 17px; line-height: 1; }
.story-stat-num { font-size: 12.5px; }

/* 2. 创作页 */
.story-compose-page {
  min-height: 100vh;
  background: #ffffff;
  padding-bottom: calc(86px + env(safe-area-inset-bottom, 0px));
}
.compose-top-draft-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid #e6e4de;
  border-radius: 999px;
  background: #ffffff;
  color: #36332d;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1;
}
.story-compose-body { padding: 12px 16px 0; }
.template-section { margin-bottom: 14px; }
.template-heading {
  display: block;
  margin-bottom: 7px;
  color: #7c7465;
  font-size: 12px;
  font-weight: 700;
}
.template-scroll { width: 100%; white-space: nowrap; }
.template-row { display: inline-flex; gap: 8px; padding: 1px 0; }
.template-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--accent-wash);
}
.template-name { color: var(--ink); font-size: 12.5px; font-weight: 750; }
.template-count {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10.5px;
  font-weight: 750;
}
.compose-title-box {
  padding: 6px 0 12px;
  border-bottom: 1px solid #f2f1ed;
}
.compose-title-input {
  width: 100%;
  height: 34px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #1f1d1a;
  font-size: 18px;
  font-weight: 800;
}
.compose-cat-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.compose-cat-pill {
  min-height: 30px;
  padding: 3px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: #6b6355;
  font-size: 12.5px;
  font-weight: 700;
}
.compose-cat-pill.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.scenes-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin: 18px 0 10px;
}
.scenes-label { color: #221f1a; font-size: 14.5px; font-weight: 800; }
.scenes-hint { color: #999183; font-size: 11px; }
.scene-list { display: flex; flex-direction: column; gap: 10px; }
.scene-card {
  padding: 11px 12px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--paper);
}
.scene-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.scene-badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 800;
}
.scene-card-tools { display: flex; gap: 6px; }
.scene-tool-btn {
  min-height: 24px;
  padding: 1px 8px;
  border: 0;
  border-radius: 999px;
  background: var(--accent-wash);
  color: #6b6355;
  font-size: 11px;
  font-weight: 700;
}
.scene-tool-btn.danger { background: #faeae4; color: #a63d30; }
.scene-card-main { display: flex; align-items: flex-start; gap: 10px; }
.scene-photo-box {
  position: relative;
  width: 78px;
  height: 78px;
  flex: none;
}
.scene-photo-img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 11px;
  border: 1px solid var(--border);
}
.scene-photo-remove {
  position: absolute;
  top: -5px;
  right: -5px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(34, 30, 24, 0.78);
  color: #fff;
  font-size: 12px;
  line-height: 1;
}
.scene-photo-add {
  display: flex;
  flex-direction: column;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 78px;
  height: 78px;
  padding: 0;
  border: 1.5px dashed var(--border);
  border-radius: 11px;
  background: #ffffff;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
}
.scene-textarea {
  flex: 1;
  min-width: 0;
  min-height: 78px;
  padding: 7px 9px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #ffffff;
  color: #2b2822;
  font-size: 13.5px;
  line-height: 1.5;
}
.scene-add-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
  min-height: 42px;
  margin-top: 10px;
  border: 1.5px dashed var(--accent-edge);
  border-radius: 12px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 750;
}
.compose-rows { margin-top: 16px; border-top: 1px solid #f2f1ed; }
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
.compose-row-label { flex: none; color: var(--ink); font-size: 14.5px; font-weight: 600; }
.compose-required { margin-left: -4px; color: #e04a3a; font-size: 14px; font-weight: 700; }
.compose-row-right { display: flex; flex: 1; align-items: center; justify-content: flex-end; }
.compose-add-pet-btn { padding: 0; border: 0; background: transparent; color: var(--accent-ink); font-size: 13px; font-weight: 700; }
.upload-progress { display: block; margin-top: 10px; color: var(--accent-ink); font-size: 12px; font-weight: 700; text-align: center; }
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

/* 3. 创作社区与黑金工坊视觉 */
.story-browse-page {
  min-height: 100vh;
  padding-bottom: calc(92px + env(safe-area-inset-bottom, 0px));
  background:
    radial-gradient(circle at 14% 0%, rgba(180, 207, 149, 0.22) 0%, rgba(180, 207, 149, 0) 32%),
    radial-gradient(circle at 90% 2%, rgba(180, 207, 149, 0.16) 0%, rgba(180, 207, 149, 0) 30%),
    var(--accent-wash);
}
.story-browse-page.community-mode {
  background: var(--canvas);
}
.community-empty-text {
  padding: 120px 24px 40px;
  color: #9a9386;
  font-size: 13.5px;
  text-align: center;
}
.mine-tabs-bar {
  margin: 4px 0 12px;
  border-bottom: 1px solid rgba(230, 239, 219, 0.85);
}
.story-browse-bar {
  display: flex;
  align-items: center;
  min-height: 36px;
  margin: 0 0 10px;
}
.story-cat-scroll {
  width: 100%;
  height: 36px;
  white-space: nowrap;
}
.story-cat-list,
.story-mine-tabs {
  display: inline-flex;
  align-items: center;
  gap: 22px;
  height: 36px;
  padding: 0 2px;
}
.story-nav-tab {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 36px;
  color: #7c7467;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}
.story-nav-tab.active {
  color: var(--ink);
  font-size: 15px;
  font-weight: 850;
}
.story-nav-label {
  line-height: 1;
}
.story-nav-bar {
  position: absolute;
  left: 50%;
  bottom: 3px;
  width: 18px;
  height: 3px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent) 0%, var(--accent) 100%);
  transform: translateX(-50%);
}

/* 黑金流光工坊主视觉卡 */
.studio-hero {
  position: relative;
  margin-bottom: 14px;
  padding: 18px 16px 16px;
  overflow: hidden;
  border: 1px solid rgba(180, 207, 149, 0.22);
  border-radius: 20px;
  background: linear-gradient(135deg, #1b1713 0%, var(--ink) 55%, #16130f 100%);
  box-shadow: 0 12px 28px rgba(38, 51, 36, 0.16);
}
.studio-hero.compact {
  padding: 13px 15px 14px;
}
.studio-hero-orb-1 {
  position: absolute;
  top: -36px;
  right: -24px;
  width: 148px;
  height: 148px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(180, 207, 149, 0.34) 0%, rgba(180, 207, 149, 0) 70%);
  pointer-events: none;
}
.studio-hero-orb-2 {
  position: absolute;
  left: -30px;
  bottom: -48px;
  width: 130px;
  height: 130px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(168, 126, 255, 0.22) 0%, rgba(168, 126, 255, 0) 72%);
  pointer-events: none;
}
.studio-hero-inner {
  position: relative;
  z-index: 2;
}
.studio-hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border: 1px solid rgba(180, 207, 149, 0.28);
  border-radius: 999px;
  background: rgba(180, 207, 149, 0.1);
  color: var(--accent);
  font-size: 10.5px;
  font-weight: 750;
  letter-spacing: 0.4px;
}
.studio-hero-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px var(--accent);
}
.studio-hero-title {
  display: block;
  margin-top: 10px;
  color: #ffffff;
  font-size: 19px;
  font-weight: 850;
  line-height: 1.32;
  letter-spacing: 0.2px;
}
.studio-hero.compact .studio-hero-title {
  margin-top: 7px;
  font-size: 16px;
}
.studio-hero-sub {
  display: block;
  margin-top: 6px;
  color: rgba(230, 239, 219, 0.72);
  font-size: 12px;
  line-height: 1.5;
}
.studio-hero-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
}
.studio-hero.compact .studio-hero-actions {
  margin-top: 10px;
}
.studio-hero-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 16px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 800;
}
.studio-hero-btn.primary {
  background: linear-gradient(135deg, var(--accent-header) 0%, var(--accent) 100%);
  color: var(--ink);
  box-shadow: 0 6px 16px rgba(53, 78, 44, 0.34);
}
.studio-hero-btn.glass {
  border: 1px solid rgba(230, 239, 219, 0.22);
  background: rgba(255, 255, 255, 0.09);
  color: var(--accent-soft);
}
.studio-hero-play {
  font-size: 10px;
  line-height: 1;
}
.studio-hero-spark {
  color: var(--accent);
  font-size: 12px;
  line-height: 1;
}
.studio-press {
  opacity: 0.82;
  transform: scale(0.97);
}
.studio-card-press {
  transform: scale(0.985);
}

/* 空态双列创作玩法展示卡 */
.studio-spotlight-wrap {
  margin-top: 4px;
}
.studio-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
  padding: 0 2px;
}
.studio-section-title {
  color: var(--ink);
  font-size: 15px;
  font-weight: 850;
}
.studio-section-sub {
  color: #8c8577;
  font-size: 11.5px;
}
.studio-spotlight-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 11px;
}
.spotlight-card {
  overflow: hidden;
  border: 1px solid rgba(230, 239, 219, 0.9);
  border-radius: 17px;
  background: #ffffff;
  box-shadow: 0 8px 22px rgba(38, 51, 36, 0.06);
}
.spotlight-visual {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1.08;
  overflow: hidden;
}
.spotlight-visual.video {
  background: linear-gradient(155deg, #1b1714 0%, var(--ink) 58%, #1d1822 100%);
}
.spotlight-visual.article {
  background: linear-gradient(155deg, var(--accent-soft) 0%, #f8ecff 62%, var(--accent-soft) 100%);
}
.spotlight-glow {
  position: absolute;
  width: 110px;
  height: 110px;
  border-radius: 50%;
}
.spotlight-glow.video {
  background: radial-gradient(circle, rgba(180, 207, 149, 0.35) 0%, rgba(180, 207, 149, 0) 72%);
}
.spotlight-glow.article {
  background: radial-gradient(circle, rgba(164, 122, 255, 0.22) 0%, rgba(164, 122, 255, 0) 72%);
}
.spotlight-play-ring {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding-left: 3px;
  border: 1.5px solid rgba(180, 207, 149, 0.52);
  border-radius: 50%;
  background: rgba(180, 207, 149, 0.2);
  box-shadow: 0 0 22px rgba(180, 207, 149, 0.28);
}
.spotlight-play-tri {
  color: var(--accent);
  font-size: 18px;
  line-height: 1;
}
.spotlight-pages {
  position: relative;
  z-index: 2;
  width: 62px;
  height: 70px;
}
.spotlight-page {
  position: absolute;
  width: 48px;
  height: 60px;
  border-radius: 10px;
}
.spotlight-page.back {
  top: 2px;
  right: 2px;
  background: rgba(154, 114, 240, 0.22);
  transform: rotate(9deg);
}
.spotlight-page.front {
  left: 3px;
  bottom: 2px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  padding: 10px 8px;
  border: 1px solid rgba(230, 239, 219, 0.9);
  background: #ffffff;
  box-shadow: 0 6px 14px rgba(84, 62, 128, 0.14);
}
.spotlight-page-line {
  height: 5px;
  border-radius: 999px;
  background: var(--accent-edge);
}
.spotlight-page-line.short {
  width: 58%;
  background: var(--accent);
}
.spotlight-page-line.mid {
  width: 78%;
}
.spotlight-pill {
  position: absolute;
  top: 9px;
  left: 9px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  color: var(--accent);
  font-size: 10px;
  font-weight: 750;
}
.spotlight-pill.light {
  background: rgba(91, 58, 153, 0.12);
  color: #5b3a99;
}
.spotlight-dur {
  position: absolute;
  right: 9px;
  bottom: 9px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.45);
  color: #ffffff;
  font-size: 10px;
  font-weight: 750;
}
.spotlight-dur.light {
  background: rgba(255, 255, 255, 0.86);
  color: var(--muted);
}
.spotlight-body {
  padding: 10px 11px 12px;
}
.spotlight-title {
  display: block;
  color: var(--ink);
  font-size: 14px;
  font-weight: 850;
}
.spotlight-desc {
  display: block;
  margin-top: 4px;
  color: #847d70;
  font-size: 11.5px;
  line-height: 1.45;
}

/* 我的作品黑金创作者名片卡 */
.mine-hero-card {
  position: relative;
  margin: 2px 0 14px;
  padding: 15px 15px 14px;
  overflow: hidden;
  border: 1px solid rgba(180, 207, 149, 0.22);
  border-radius: 18px;
  background: linear-gradient(135deg, #1c1814 0%, var(--ink) 62%, #181410 100%);
  box-shadow: 0 10px 24px rgba(38, 51, 36, 0.14);
}
.mine-hero-glow {
  position: absolute;
  top: -36px;
  right: -24px;
  width: 136px;
  height: 136px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(180, 207, 149, 0.28) 0%, rgba(180, 207, 149, 0) 70%);
  pointer-events: none;
}
.mine-hero-top {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 11px;
  margin-bottom: 14px;
}
.mine-hero-avatar,
.mine-hero-avatar-img {
  flex: none;
  width: 44px;
  height: 44px;
  border: 1.5px solid rgba(180, 207, 149, 0.65);
  border-radius: 50%;
}
.mine-hero-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, var(--accent-header) 0%, var(--accent) 100%);
  color: var(--ink);
  font-size: 17px;
  font-weight: 850;
}
.mine-hero-meta {
  flex: 1;
  min-width: 0;
}
.mine-hero-name-row {
  display: flex;
  align-items: center;
  gap: 7px;
}
.mine-hero-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #ffffff;
  font-size: 15.5px;
  font-weight: 800;
}
.mine-hero-tag {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(180, 207, 149, 0.18);
  color: var(--accent);
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.4px;
}
.mine-hero-desc {
  display: block;
  margin-top: 3px;
  color: rgba(230, 239, 219, 0.65);
  font-size: 11.5px;
}
.mine-hero-stats {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-around;
  padding-top: 11px;
  border-top: 1px solid rgba(230, 239, 219, 0.12);
}
.mine-stat-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  flex: 1;
}
.mine-stat-num {
  color: var(--accent);
  font-size: 18px;
  font-weight: 850;
  line-height: 1.2;
}
.mine-stat-label {
  color: rgba(230, 239, 219, 0.65);
  font-size: 11px;
}
.mine-stat-divider {
  width: 1px;
  height: 20px;
  background: rgba(230, 239, 219, 0.14);
}

/* 创作社区 / 我的作品清爽空态引导 */
.story-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 64px 24px 36px;
  text-align: center;
}
.story-empty-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  margin-bottom: 14px;
  border-radius: 50%;
  background: var(--accent-soft);
}
.story-empty-title {
  color: var(--ink);
  font-size: 15.5px;
  font-weight: 800;
}
.story-empty-sub {
  max-width: 248px;
  margin-top: 6px;
  color: #8c8577;
  font-size: 12.5px;
  line-height: 1.55;
}
.story-empty-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 18px;
}
.story-empty-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 96px;
  height: 36px;
  padding: 0 16px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #4f483c;
  font-size: 13px;
  font-weight: 700;
}
.story-empty-cta.primary {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.story-empty-play {
  font-size: 10px;
  line-height: 1;
}
.studio-empty-glyph {
  width: 26px;
  height: 26px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
}
.studio-empty-glyph.community {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23354e2c' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='16' rx='4'/%3E%3Cpolygon points='10,9 16,12 10,15' fill='%23354e2c' stroke='none'/%3E%3C/svg%3E");
}
.studio-empty-glyph.mine {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23354e2c' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='4' y='3' width='16' height='18' rx='3.5'/%3E%3Cline x1='8' y1='8.5' x2='16' y2='8.5'/%3E%3Cline x1='8' y1='12.5' x2='16' y2='12.5'/%3E%3Cline x1='8' y1='16.5' x2='12.5' y2='16.5'/%3E%3C/svg%3E");
}
.studio-empty-glyph.fav {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23354e2c' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolygon points='12 3.5 14.9 9.3 21.3 10.2 16.6 14.7 17.7 21 12 18 6.3 21 7.4 14.7 2.7 10.2 9.1 9.3 12 3.5'/%3E%3C/svg%3E");
}

/* 底部三板块导航栏（极简双色矢量图标 + 居中暖黄创作主钮） */
.studio-tabbar {
  position: fixed;
  z-index: 30;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  max-width: 500px;
  margin: auto;
  padding: 6px 12px calc(6px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid rgba(230, 239, 219, 0.8);
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(18px);
  box-shadow: 0 -6px 20px rgba(38, 51, 36, 0.05);
}
.studio-tab {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 2px 0;
}
.studio-icon {
  width: 24px;
  height: 24px;
  margin: 3px 0 1px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
}
.studio-icon.community {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238c8577' stroke-width='1.85' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='16' rx='4.5'/%3E%3Cpolygon points='10,8.8 15.8,12 10,15.2' fill='%238c8577' stroke='none'/%3E%3C/svg%3E");
}
.studio-tab.active .studio-icon.community {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect x='2.5' y='3.5' width='19' height='17' rx='5' fill='%23263324'/%3E%3Cpolygon points='10,8.6 16.2,12 10,15.4' fill='%23b4cf95'/%3E%3C/svg%3E");
}
.studio-icon.mine {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238c8577' stroke-width='1.85' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='8.2' r='3.6'/%3E%3Cpath d='M5 19.5c.8-3.5 3.4-5.3 7-5.3s6.2 1.8 7 5.3'/%3E%3C/svg%3E");
}
.studio-tab.active .studio-icon.mine {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='8' r='4' fill='%23263324'/%3E%3Cpath d='M4.5 20c.7-4 3.6-6.2 7.5-6.2s6.8 2.2 7.5 6.2c.1.6-.3 1-.9 1H5.4c-.6 0-1-.4-.9-1z' fill='%23263324'/%3E%3Ccircle cx='17.6' cy='7.4' r='2.4' fill='%23b4cf95'/%3E%3C/svg%3E");
}
.studio-tabbar.dark .studio-icon.community {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffffb3' stroke-width='1.85' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='16' rx='4.5'/%3E%3Cpolygon points='10,8.8 15.8,12 10,15.2' fill='%23ffffffb3' stroke='none'/%3E%3C/svg%3E");
}
.studio-tabbar.dark .studio-tab.active .studio-icon.community {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect x='2.5' y='3.5' width='19' height='17' rx='5' fill='%23b4cf95'/%3E%3Cpolygon points='10,8.6 16.2,12 10,15.4' fill='%23263324'/%3E%3C/svg%3E");
}
.studio-tabbar.dark .studio-icon.mine {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffffb3' stroke-width='1.85' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='8.2' r='3.6'/%3E%3Cpath d='M5 19.5c.8-3.5 3.4-5.3 7-5.3s6.2 1.8 7 5.3'/%3E%3C/svg%3E");
}
.studio-tabbar.dark .studio-tab.active .studio-icon.mine {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='8' r='4' fill='%23b4cf95'/%3E%3Cpath d='M4.5 20c.7-4 3.6-6.2 7.5-6.2s6.8 2.2 7.5 6.2c.1.6-.3 1-.9 1H5.4c-.6 0-1-.4-.9-1z' fill='%23b4cf95'/%3E%3C/svg%3E");
}
.studio-create-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 31px;
  border-radius: 12px;
  background: linear-gradient(135deg, var(--accent-header) 0%, var(--accent) 100%);
  box-shadow: 0 4px 14px rgba(53, 78, 44, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.5);
}
.studio-create-pressed .studio-create-pill {
  transform: scale(0.93);
}
.studio-plus-glyph {
  width: 16px;
  height: 16px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23263324' stroke-width='2.8' stroke-linecap='round'%3E%3Cline x1='12' y1='5' x2='12' y2='19'/%3E%3Cline x1='5' y1='12' x2='19' y2='12'/%3E%3C/svg%3E");
}
.studio-tab-label {
  color: #8c8577;
  font-size: 11px;
  font-weight: 600;
  line-height: 15px;
}
.studio-tab.active .studio-tab-label {
  color: var(--ink);
  font-weight: 800;
}
.studio-tab-label.create {
  color: var(--ink);
  font-weight: 750;
}
.story-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.story-card {
  min-width: 0;
  overflow: hidden;
  border: 0;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 4px 14px rgba(38, 51, 36, 0.05);
}
.story-card-cover {
  position: relative;
  width: 100%;
  aspect-ratio: 1.05;
  overflow: hidden;
  background: linear-gradient(145deg, var(--ink) 0%, var(--ink) 100%);
}
.story-grid.community .story-card-cover {
  aspect-ratio: 0.78;
}
.story-card-img { display: block; width: 100%; height: 100%; }
.story-card-scrim {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 44px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(38, 51, 36, 0.48) 100%);
  pointer-events: none;
}
.story-card-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 100%;
  background: linear-gradient(145deg, var(--accent-soft) 0%, #f4ebff 100%);
  color: #6b5d85;
  font-size: 12px;
  font-weight: 700;
}
.story-card-cat {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(38, 51, 36, 0.56);
  color: var(--accent-soft);
  font-size: 10px;
  font-weight: 750;
}
.story-card-scenes {
  position: absolute;
  right: 8px;
  bottom: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(38, 51, 36, 0.58);
  color: #ffffff;
  font-size: 10px;
  font-weight: 750;
}
.story-card-author-wrap {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.story-card-mini-avatar {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
}
.story-card-mini-avatar.fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, var(--accent-header) 0%, var(--accent) 100%);
  color: var(--ink);
  font-size: 9px;
  font-weight: 850;
}
.story-card-heart {
  color: #f05454;
  font-size: 11px;
  line-height: 1;
}
.story-card-state {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 10px;
  font-weight: 850;
}
.story-card-edit-hint {
  flex: none;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 750;
}
.story-card-copy { padding: 8px 9px 9px; }
.story-card-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: #24211c;
  font-size: 13.5px;
  font-weight: 750;
  line-height: 1.38;
}
.story-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 6px;
}
.story-card-author {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #7c7568;
  font-size: 11px;
}
.story-card-likes {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  color: #8c8577;
  font-size: 11px;
  font-weight: 700;
}
.story-empty-text {
  padding: 56px 16px;
  color: var(--muted);
  font-size: 13.5px;
  text-align: center;
}

/* 视频播放页 */
.story-video-stage {
  width: 100%;
  background: #141210;
}
.story-video-player {
  display: block;
  width: 100%;
  height: min(105vw, 430px);
  background: #141210;
}
.story-type-pill {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
}
.story-type-pill.video {
  background: var(--accent-soft);
  color: var(--accent-ink);
}
.story-type-pill.article {
  background: #e9f5ef;
  color: #1f6b47;
}
.story-video-desc {
  display: block;
  margin-top: 10px;
  color: #3a352d;
  font-size: 14.5px;
  line-height: 1.72;
  white-space: pre-wrap;
}

/* 视频/图文创作切换与视频上传器 */
.compose-mode-switch {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  margin-bottom: 14px;
  padding: 4px;
  border-radius: 12px;
  background: var(--accent-wash);
}
.compose-mode-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  border-radius: 9px;
  color: #7a7367;
  font-size: 13.5px;
  font-weight: 700;
}
.compose-mode-tab.active {
  background: #ffffff;
  color: var(--ink);
  font-weight: 800;
  box-shadow: 0 2px 8px rgba(38, 51, 36, 0.06);
}
.video-upload-section {
  margin-bottom: 14px;
}
.video-upload-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 176px;
  padding: 20px 16px;
  border: 1.5px dashed var(--border);
  border-radius: 16px;
  background: var(--accent-wash);
  text-align: center;
}
.video-upload-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding-left: 3px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--ink);
  font-size: 18px;
  font-weight: 800;
}
.video-upload-title {
  color: #24211c;
  font-size: 14.5px;
  font-weight: 800;
}
.video-upload-sub {
  color: #8c8577;
  font-size: 12px;
}
.video-preview-card {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--accent-wash);
}
.video-preview-player {
  display: block;
  width: 100%;
  height: 220px;
  background: #141210;
}
.video-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
}
.video-preview-meta {
  color: #6b6355;
  font-size: 12px;
  font-weight: 600;
}
.video-preview-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.video-mini-btn {
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #4f483c;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 26px;
}
.video-mini-btn.primary {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
}
.video-cover-strip {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px 10px;
  border-top: 1px solid var(--border);
}
.video-cover-thumb {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: var(--accent-edge);
}
.video-cover-hint {
  color: #8c8577;
  font-size: 11.5px;
}
.video-caption-input {
  width: 100%;
  min-height: 92px;
  margin-top: 10px;
  padding: 8px 0;
  border: 0;
  background: transparent;
  color: #2c2821;
  font-size: 14.5px;
  line-height: 1.65;
}

/* 社区视频角标 & 底部创作方式弹窗 */
.story-play-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding-left: 2px;
  border-radius: 50%;
  background: rgba(20, 18, 14, 0.56);
  color: #ffffff;
  font-size: 10px;
}
.story-card-video-glyph {
  font-size: 26px;
  line-height: 1;
}
.create-sheet-mask {
  position: fixed;
  z-index: 60;
  inset: 0;
  display: flex;
  align-items: flex-end;
  background: rgba(38, 51, 36, 0.48);
}
.create-sheet-panel {
  width: 100%;
  padding: 14px 16px calc(24px + env(safe-area-inset-bottom, 0px));
  border-radius: 24px 24px 0 0;
  background: #ffffff;
}
.create-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.create-sheet-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--accent-wash);
}
.create-close-glyph {
  color: #4f483c;
  font-size: 20px;
  font-weight: 500;
  line-height: 1;
}
.create-sheet-spacer {
  width: 32px;
  height: 32px;
}
.create-sheet-title {
  color: #24211c;
  font-size: 16.5px;
  font-weight: 850;
  text-align: center;
}
.create-sheet-sub {
  display: block;
  margin: 4px 0 16px;
  color: #8c8577;
  font-size: 12px;
  text-align: center;
}
.create-sheet-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.create-tile-card {
  position: relative;
  width: 100%;
  aspect-ratio: 0.78;
  overflow: hidden;
  border-radius: 18px;
  background: var(--ink);
  box-shadow: 0 8px 22px rgba(38, 51, 36, 0.14);
}
.create-tile-bg {
  display: block;
  width: 100%;
  height: 100%;
}
.create-tile-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(16, 12, 8, 0.06) 0%,
    rgba(16, 12, 8, 0.14) 50%,
    rgba(16, 12, 8, 0.84) 100%
  );
  pointer-events: none;
}
.create-tile-badge {
  position: absolute;
  top: 11px;
  left: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(8px);
  color: #ffffff;
  font-size: 12px;
  font-weight: 800;
}
.create-tile-badge.video {
  padding-left: 2px;
  background: rgba(180, 207, 149, 0.92);
  color: var(--ink);
}
.create-tile-badge.article {
  background: rgba(255, 255, 255, 0.88);
  color: #5b3a99;
  font-size: 14px;
}
.create-tile-copy {
  position: absolute;
  left: 13px;
  right: 13px;
  bottom: 14px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.create-tile-name {
  color: #ffffff;
  font-size: 16.5px;
  font-weight: 850;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.45);
}
.create-tile-desc {
  color: rgba(255, 255, 255, 0.86);
  font-size: 11.5px;
  line-height: 1.35;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
}

/* 3A. 抖音式全屏竖向视频流 */
.story-browse-page.douyin-mode {
  position: relative;
  width: 100%;
  height: 100vh;
  padding: 0;
  overflow: hidden;
  background: #0d0c0a;
}
.douyin-top-bar {
  position: fixed;
  z-index: 40;
  top: 0;
  left: 0;
  right: 0;
  padding-top: var(--tab-start, 44px);
  padding-right: var(--tab-clearance, 96px);
  padding-left: 10px;
  padding-bottom: 8px;
  background: linear-gradient(180deg, rgba(10, 10, 10, 0.56) 0%, rgba(10, 10, 10, 0) 100%);
}
.douyin-top-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--tab-row-height, 36px);
}
.douyin-back-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.34);
}
.douyin-back-chevron {
  width: 9px;
  height: 9px;
  margin-left: 4px;
  border-left: 2px solid #ffffff;
  border-bottom: 2px solid #ffffff;
  transform: rotate(45deg);
}
.douyin-top-tabs {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 24px;
}
.douyin-top-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  color: rgba(255, 255, 255, 0.72);
  font-size: 15px;
  font-weight: 600;
}
.douyin-top-tab.active {
  color: #ffffff;
  font-weight: 850;
}
.douyin-top-tab-label {
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
}
.douyin-top-tab-bar {
  position: absolute;
  left: 50%;
  bottom: 2px;
  width: 18px;
  height: 2.5px;
  border-radius: 999px;
  background: #ffffff;
  transform: translateX(-50%);
}
.douyin-swiper {
  width: 100%;
  height: calc(100vh - 60px - env(safe-area-inset-bottom, 0px));
  background: #0d0c0a;
}
.douyin-item,
.douyin-stage {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #0d0c0a;
}
.douyin-video,
.douyin-poster,
.douyin-poster-blank {
  display: block;
  width: 100%;
  height: 100%;
  background: #0d0c0a;
}
.douyin-pause-indicator {
  position: absolute;
  z-index: 15;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  padding-left: 5px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.42);
  transform: translate(-50%, -50%);
}
.douyin-pause-glyph {
  color: rgba(255, 255, 255, 0.92);
  font-size: 26px;
}
.douyin-bottom-shade {
  position: absolute;
  z-index: 10;
  left: 0;
  right: 0;
  bottom: 0;
  height: 210px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.72) 100%);
  pointer-events: none;
}

/* 最右侧抖音操作列：头像、点赞、收藏、转发、放大/缩小 */
.douyin-rail {
  position: absolute;
  z-index: 20;
  right: 12px;
  bottom: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}
.douyin-avatar-wrap {
  position: relative;
  width: 46px;
  height: 46px;
  margin-bottom: 4px;
}
.douyin-avatar-img,
.douyin-avatar-fallback {
  width: 46px;
  height: 46px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
}
.douyin-avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(145deg, var(--accent-header) 0%, var(--accent) 100%);
  color: var(--ink);
  font-size: 18px;
  font-weight: 850;
}
.douyin-store-dot {
  position: absolute;
  left: 50%;
  bottom: -6px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 9.5px;
  font-weight: 850;
  line-height: 15px;
  transform: translateX(-50%);
}
.douyin-rail-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #ffffff;
  line-height: 1.2;
}
.douyin-share-btn::after {
  border: 0;
}
.douyin-rail-glyph {
  color: #ffffff;
  font-size: 28px;
  line-height: 1;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
}
.douyin-rail-item.liked .douyin-rail-glyph {
  color: #ff4d5a;
}
.douyin-rail-item.favorited .douyin-rail-glyph {
  color: var(--accent);
}
.douyin-rail-count {
  color: rgba(255, 255, 255, 0.94);
  font-size: 11.5px;
  font-weight: 650;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
}
.douyin-icon-share,
.douyin-icon-scale {
  width: 26px;
  height: 26px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
}
.douyin-icon-share {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7'/%3E%3Cpolyline points='16 6 12 2 8 6'/%3E%3Cline x1='12' y1='2' x2='12' y2='15'/%3E%3C/svg%3E");
}
.douyin-icon-scale {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='15 3 21 3 21 9'/%3E%3Cpolyline points='9 21 3 21 3 15'/%3E%3Cline x1='21' y1='3' x2='14' y2='10'/%3E%3Cline x1='3' y1='21' x2='10' y2='14'/%3E%3C/svg%3E");
}
.douyin-icon-scale.shrink {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='4 14 10 14 10 20'/%3E%3Cpolyline points='20 10 14 10 14 4'/%3E%3Cline x1='14' y1='10' x2='21' y2='3'/%3E%3Cline x1='3' y1='21' x2='10' y2='14'/%3E%3C/svg%3E");
}

/* 左下角视频信息 */
.douyin-info {
  position: absolute;
  z-index: 18;
  left: 14px;
  right: 78px;
  bottom: 22px;
}
.douyin-author-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.douyin-author {
  color: #ffffff;
  font-size: 16px;
  font-weight: 850;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}
.douyin-pet-tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
}
.douyin-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: rgba(255, 255, 255, 0.94);
  font-size: 14px;
  line-height: 1.5;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}
.douyin-meta-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}
.douyin-meta-chip {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  color: rgba(255, 255, 255, 0.9);
  font-size: 11px;
  font-weight: 650;
}

/* 全屏刷视频时的深色底栏 */
.studio-tabbar.dark {
  border-top-color: rgba(255, 255, 255, 0.1);
  background: #0d0c0a;
  box-shadow: none;
}
.studio-tabbar.dark .studio-tab-label {
  color: rgba(255, 255, 255, 0.68);
}
.studio-tabbar.dark .studio-tab.active .studio-tab-label,
.studio-tabbar.dark .studio-tab-label.create {
  color: #ffffff;
}

.digivice-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 8px 14px 6px;
  padding: 12px 14px;
  border: 1px solid rgba(235, 205, 140, 0.42);
  border-radius: 16px;
  background: linear-gradient(132deg, #16223c 0%, #24385f 58%, #182542 100%);
  color: #fff9eb;
  text-align: left;
  box-shadow: 0 10px 22px -14px rgba(14, 24, 48, 0.55);
}
.digivice-banner::after { border: 0; }
.digivice-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.digivice-badge-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.digivice-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(247, 217, 152, 0.18);
  border: 1px solid rgba(247, 217, 152, 0.36);
  color: #f8dfa0;
  font-size: 9.5px;
  font-weight: 800;
  line-height: 15px;
}
.digivice-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: rgba(226, 234, 248, 0.78);
  font-size: 11px;
}
.digivice-title {
  color: #fffdf6;
  font-size: 14.5px;
  font-weight: 800;
  line-height: 1.25;
}
.digivice-go {
  flex: none;
  padding: 5px 11px;
  border-radius: 999px;
  background: linear-gradient(135deg, #f8e2aa 0%, #e1b55d 100%);
  color: #252010;
  font-size: 11.5px;
  font-weight: 800;
}
.digivice-pressed {
  opacity: 0.85;
  transform: scale(0.985);
}
</style>
