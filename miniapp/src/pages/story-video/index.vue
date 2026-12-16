<script setup lang="ts">
import { saveCommunityStory, showReviewResult } from '../../lib/community-feedback'
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import {
  formatVideoDuration,
  type PersonalStory,
  type StoryCategory,
} from '../../../../src/h5/business'
import type { Pet } from '../../../../src/lib/types'
import ChoiceField from '../../components/ChoiceField.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import UiIcon from '../../components/UiIcon.vue'
import {
  api,
  downloadStorySceneImage,
  go,
  message,
  publicImage,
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
import { checkPublishingIdentity } from '../../lib/qualification-home'
import { takeCompanionVideo } from '../../lib/companion-scene'
import { useMenuLayout } from '../../lib/tab-page'

const layout = useMenuLayout()
const id = ref('')
const draftId = ref('')
let fromCompanion=false
const initialStoreId = ref('')
const pets = ref<Pet[]>([])
const petId = ref('')
const stores = ref<{ id: string; label: string }[]>([])
const storeId = ref('')
const title = ref('')
const category = ref<StoryCategory>('daily')
const videoCaption = ref('')
const videoLocalPath = ref('')
const videoCoverPath = ref('')
const videoDuration = ref(0)
const videoSizeBytes = ref(0)
const existingHasVideo = ref(false)
const cover = ref('')
const choosingMedia = ref(false)
const uploadStatus = ref('')
let loadedDraft = false

const petOptions = computed(() => [{id:'',label:'不关联宠物'}, ...pets.value.map(p => ({ id: p.id, label: p.name }))])
const hasDraftContent = computed(() =>
  Boolean(title.value.trim() || videoCaption.value.trim() || videoLocalPath.value || existingHasVideo.value),
)
const videoPreviewSrc = computed(() => {
  if (videoLocalPath.value) return videoLocalPath.value
  if (id.value && existingHasVideo.value) return storyVideoUrl(id.value)
  return ''
})
const canPublish = computed(
  () =>
    !busy.value && !loading.value && !error.value &&
    !choosingMedia.value &&
    Boolean(title.value.trim()) &&
    Boolean(videoLocalPath.value || existingHasVideo.value),
)

onLoad(o => {
  id.value = o?.id || ''
  draftId.value = o?.draftId || ''
  fromCompanion=o?.from==='companion'
  initialStoreId.value = o?.storeId || ''
  if (initialStoreId.value) storeId.value = initialStoreId.value
})

function back() {
  uni.navigateBack({ fail: () => go('stories') })
}

async function load() {
  if (!user.value) return
  if (loadedDraft) {
    stores.value = await publishingStoreOptions('video', storeId.value)
    return
  }
  const [p, options, myRes] = await Promise.all([
    listPets(),
    publishingStoreOptions('video'),
    id.value ? api<{ stories: PersonalStory[] }>('/h5/my-stories') : Promise.resolve({ stories: [] }),
  ])
  pets.value = p
  stores.value = options

  if (!loadedDraft) {
    if (draftId.value) {
      const storeDraft = await getStoreDraft(draftId.value)
      if (storeDraft.kind !== 'story' || (initialStoreId.value && initialStoreId.value !== storeDraft.storeId)) throw new Error('创作草稿与当前门店不匹配')
      const d = storeDraft.payload
      petId.value = typeof d.petId === 'string' && p.some(x => x.id === d.petId) ? d.petId : ''
      title.value = typeof d.title === 'string' ? d.title : ''
      const rawScenes = Array.isArray(d.scenes) && d.scenes.length ? d.scenes.map(String) : ['']
      videoCaption.value = rawScenes[0] || ''
      cover.value = typeof d.coverAssetId === 'string' ? d.coverAssetId : ''
      storeId.value = storeDraft.storeId
      loadedDraft = true
    } else if (id.value) {
      const existing = myRes.stories.find(s => s.id === id.value)
      if (!existing) throw new Error('视频作品不存在或无法编辑')
      petId.value = existing.petId || ''
      title.value = existing.title || ''
      category.value = existing.category || 'daily'
      existingHasVideo.value = Boolean(existing.hasVideo)
      videoDuration.value = Number(existing.videoDuration || 0)
      cover.value = existing.coverAssetId || ''
      storeId.value = existing.storeId || initialStoreId.value || ''
      videoCaption.value = existing.scenes[0] || ''
      const posSet = new Set(existing.sceneImagePositions ?? [])
      videoCoverPath.value = posSet.has(1) ? await downloadStorySceneImage(existing.id, 1).catch(() => '') : ''
      loadedDraft = true
    } else {
      petId.value = ''
      if(fromCompanion){
        const clip=takeCompanionVideo(user.value.id)
        if(clip){videoLocalPath.value=clip.filePath;videoDuration.value=6;title.value=clip.title}
        fromCompanion=false
      }
      storeId.value = initialStoreId.value || ''
      loadedDraft = true
    }
  }
  checkPublishingIdentity(options, storeId.value)
}

const { loading, error, refresh } = pageLoad(load, () => {
  pets.value = []
  stores.value = []
  storeId.value = ''
  title.value = petId.value = videoCaption.value = videoLocalPath.value = videoCoverPath.value = cover.value = ''
  existingHasVideo.value = false
  loadedDraft = false
})
const { run, busy, error: actionError } = submitAction()

async function pickVideoFile() {
  if (busy.value || choosingMedia.value) return
  choosingMedia.value = true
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
    choosingMedia.value = false
  }
}

async function pickVideoCover() {
  if (busy.value || choosingMedia.value) return
  choosingMedia.value = true
  try {
    const path = await choosePhotoPath(['album', 'camera'], postPhotoLimitMb)
    if (path) videoCoverPath.value = path
  } catch (cause) {
    toast(message(cause))
  } finally {
    choosingMedia.value = false
  }
}

function previewLocalPhoto(path: string) {
  if (path) uni.previewImage({ urls: [path], current: path })
}

function saveDraft() {
  if (loading.value || error.value || choosingMedia.value) return
  if (!storeId.value) return save(false)
  if (!hasDraftContent.value) {
    toast('请先选择视频或填写标题再存草稿')
    return
  }
  return run(async () => {
    const savedDraft = await saveStoreDraft({
      draftId: draftId.value || undefined,
      storeId: storeId.value,
      kind: 'story',
      title: title.value || '未命名视频创作',
      excerpt: videoCaption.value.trim(),
      payload: {
        petId: petId.value,
        title: title.value,
        category: category.value,
        mediaType: 'video',
        scenes: [videoCaption.value.trim() || ''],
        coverAssetId: cover.value,
        storeId: storeId.value,
      },
    })
    draftId.value = savedDraft.id
    toast('已保存到云端草稿箱')
  })
}

function save(publish: boolean) {
  if (loading.value || error.value || choosingMedia.value) return
  return run(async () => {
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
      const r = await saveCommunityStory(id, { ...data, petId: petId.value || null },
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
  })
}
</script>

<template>
  <view class="story-studio" :style="layout">
    <view class="studio-nav">
      <view class="studio-nav-row">
        <button class="studio-back" aria-label="返回" @tap="back">
          <view class="studio-chevron" />
        </button>
        <text>{{ id ? '编辑视频' : '视频创作' }}</text>
      </view>
    </view>
    <view v-if="error || !user || (loading && !pets.length)" class="studio-state">
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <LoginCard v-if="!user" />
    </view>

    <view v-if="user && !error" class="pub-page">
      <view class="pub-byline" :class="{ 'studio-switch': stores.length > 1 }">
        <UiIcon :name="storeId ? 'entry-shop' : 'account-avatar'" :size="18" />
        <view v-if="stores.length > 1" class="pub-name">
          <ChoiceField v-model="storeId" :options="stores" appearance="text" :disabled="busy" />
        </view>
        <text v-else class="pub-name">{{ user.displayName || '个人发布' }}</text>
        <text class="pub-note">{{ draftId ? '编辑草稿' : '发布身份' }}</text>
      </view>

      <view class="pub-section">
        <view class="pub-head">
          <text class="pub-title">作品视频</text>
          <text v-if="videoPreviewSrc" class="pub-note">
            {{ formatVideoDuration(videoDuration) || '已选择视频' }}
            {{ videoSizeBytes ? ' · ' + (videoSizeBytes / (1024 * 1024)).toFixed(1) + ' MB' : '' }}
          </text>
          <text v-else class="pub-note">最长 60 秒</text>
        </view>
        <template v-if="videoPreviewSrc">
          <video
            class="video-preview"
            :src="videoPreviewSrc"
            :poster="videoCoverPath || (id && existingHasVideo ? publicImage('/h5/stories/' + id + '/cover') : '')"
            controls
            object-fit="contain"
          />
          <view class="video-actions">
            <image
              v-if="videoCoverPath" class="video-cover" :src="videoCoverPath" mode="aspectFill"
              @tap="previewLocalPhoto(videoCoverPath)"
            />
            <button class="text-button" :disabled="busy || choosingMedia" @tap="pickVideoCover">
              {{ videoCoverPath ? '更换封面' : '选择封面' }} ›
            </button>
            <button class="pub-chip" :disabled="busy || choosingMedia" @tap="pickVideoFile">重选视频</button>
          </view>
        </template>
        <button
          v-else
          id="story-pick-video" class="studio-media-add"
          :disabled="busy || choosingMedia" @tap="pickVideoFile"
        >
          <view class="studio-media-icon"><UiIcon name="entry-stories" :size="24" /></view>
          <view>拍摄或上传视频<text class="studio-media-note">支持 MP4、MOV，50 MB 以内</text></view>
        </button>
      </view>

      <input
        id="story-title-input"
        v-model="title"
        class="studio-title"
        :always-embed="true"
        :cursor-spacing="96"
        maxlength="100"
        placeholder="添加视频标题"
        placeholder-style="color: #879281; font-weight: 600;"
        :disabled="busy"
      />
      <textarea
        id="story-video-caption"
        v-model="videoCaption"
        class="studio-body"
        :cursor-spacing="96"
        maxlength="500"
        placeholder="分享拍摄趣事或养宠心得（选填）"
        placeholder-style="color: #879281;"
        :disabled="busy"
      />
      <text class="pub-count studio-counter">{{ videoCaption.length }} / 500</text>

      <view v-if="!id" class="studio-option">
        <UiIcon name="account-pets" :size="16" />
        <text>关联宠物</text>
        <view class="studio-value">
          <ChoiceField v-if="pets.length" v-model="petId" :options="petOptions" appearance="text" :disabled="busy" />
          <button v-else class="text-button" @tap="go('pet-edit')">添加宠物 ›</button>
        </view>
      </view>

      <text v-if="storeId && videoLocalPath" class="pub-note studio-warning">
        门店草稿不保存本地视频和封面，下次编辑时需重新选择。
      </text>
      <view class="pub-footer">
        <text v-if="actionError" class="pub-error">{{ actionError }}</text>
        <text v-if="uploadStatus" class="studio-progress">{{ uploadStatus }}</text>
        <button
          id="save-story-draft" class="pub-secondary"
          :disabled="busy || loading || choosingMedia || (storeId ? !hasDraftContent : !title.trim())"
          @tap="saveDraft"
        >存草稿</button>
        <button
          id="story-publish-btn" class="pub-primary"
          :loading="busy" :disabled="!canPublish" @tap="save(true)"
        >发布视频</button>
      </view>
    </view>
  </view>
</template>

<style scoped src="../story-editor.css"></style>
<style scoped>
.video-preview {
  display: block;
  width: 100%;
  height: 58vw;
  max-height: 264px;
  background: #172115;
  border-radius: 15px;
  overflow: hidden;
}
.video-actions { margin-top: 12px; display: flex; align-items: center; gap: 8px }
.video-cover { width: 44px; height: 44px; border-radius: 9px; background: var(--accent-wash) }
.video-actions .pub-chip { margin-left: auto }
.studio-value { display: flex; justify-content: flex-end }
</style>
