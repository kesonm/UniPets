<script setup lang="ts">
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
      const r = await api<{ id: string; hidden?: boolean }>(
        '/h5/stories' + (id.value ? '/' + id.value : ''),
        id.value ? 'PUT' : 'POST',
        { ...data, petId: petId.value || null },
      )
      if (videoLocalPath.value) {
        uploadStatus.value = '正在上传视频 0%…'
        await uploadStoryVideo(r.id, videoLocalPath.value, videoDuration.value, pct => {
          uploadStatus.value = `正在上传视频 ${pct}%…`
        })
      }
      if (videoCoverPath.value) {
        uploadStatus.value = '正在上传视频封面…'
        const image = await readPhoto(videoCoverPath.value, postPhotoLimitMb)
        await api(`/h5/stories/${encodeURIComponent(r.id)}/scenes/1/image`, 'PUT', { image }, 35000)
      }
      if (publish && draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
      toast(r.hidden ? '作品已保存，目前仍隐藏' : publish ? '视频作品已发布' : '草稿已保存')
      uni.redirectTo({ url: '/pages/stories/index?' + (publish && !r.hidden ? 'id=' + r.id : 'mode=mine&tab=drafts') })
    } finally {
      uploadStatus.value = ''
    }
  })
}
</script>

<template>
  <view class="story-compose-page" :style="layout">
    <view class="story-top-bar">
      <view class="story-top-inner">
        <view class="story-back-btn" hover-class="story-press" aria-label="返回" @tap="back">
          <view class="story-back-chevron" />
        </view>
        <text class="story-compose-title">{{ id ? '编辑视频作品' : '视频创作' }}</text>
        <button
          v-if="user && !error"
          id="save-story-draft"
          class="compose-top-draft-btn"
          :disabled="busy || loading || choosingMedia || (storeId ? !hasDraftContent : !title.trim())"
          @tap="saveDraft"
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

    <template v-if="user && !error">
      <view class="story-compose-body">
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
                <button class="video-mini-btn" :disabled="busy || choosingMedia" @tap="pickVideoCover">
                  {{ videoCoverPath ? '更换封面' : '选封面图' }}
                </button>
                <button class="video-mini-btn primary" :disabled="busy || choosingMedia" @tap="pickVideoFile">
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
            :disabled="busy || choosingMedia"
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

        <view class="compose-rows">
          <view v-if="!id" class="compose-row">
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
          立即发布视频作品
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.story-compose-page {
  min-height: 100vh;
  background: #ffffff;
  padding-bottom: calc(86px + env(safe-area-inset-bottom, 0px));
}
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
}
.story-press { opacity: 0.6; }
.story-back-chevron {
  width: 10px;
  height: 10px;
  margin-left: 4px;
  border-left: 2px solid var(--ink);
  border-bottom: 2px solid var(--ink);
  transform: rotate(45deg);
}
.story-compose-title {
  flex: 1;
  color: #221f1a;
  font-size: 15.5px;
  font-weight: 750;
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
.story-state-wrap { padding: 12px 14px 0; }
.story-compose-body { padding: 16px 16px 24px; }
.video-upload-section { margin-bottom: 14px; }
.video-upload-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 184px;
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
.video-upload-title { color: #24211c; font-size: 14.5px; font-weight: 800; }
.video-upload-sub { color: #8c8577; font-size: 12px; }
.video-preview-card {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--accent-wash);
}
.video-preview-player {
  display: block;
  width: 100%;
  height: 224px;
  background: #141210;
}
.video-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
}
.video-preview-meta { color: #6b6355; font-size: 12px; font-weight: 600; }
.video-preview-actions { display: flex; align-items: center; gap: 6px; }
.video-mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #ffffff;
  color: #4f483c;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1;
}
.video-mini-btn.primary { border-color: transparent; background: var(--accent); color: var(--ink); }
.video-cover-strip {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px 10px;
  border-top: 1px solid var(--border);
}
.video-cover-thumb { flex: none; width: 44px; height: 44px; border-radius: 8px; background: var(--accent-edge); }
.video-cover-hint { color: #8c8577; font-size: 11.5px; }
.compose-title-box { border-bottom: 1px solid #f2f1ed; padding: 6px 0 10px; }
.compose-title-input {
  width: 100%;
  min-height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #201e1b;
  font-size: 18px;
  font-weight: 750;
}
.video-caption-input {
  width: 100%;
  min-height: 96px;
  margin-top: 10px;
  padding: 8px 0;
  border: 0;
  background: transparent;
  color: #2c2821;
  font-size: 14.5px;
  line-height: 1.65;
}
.compose-rows { margin-top: 16px; border-top: 1px solid #f2f1ed; }
.compose-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  border-bottom: 1px solid #f2f1ed;
}
.compose-row-icon { display: flex; flex: none; align-items: center; justify-content: center; width: 22px; height: 22px; }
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
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 46px;
  min-height: 46px;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(180deg, var(--accent-header) 0%, var(--accent) 100%);
  color: var(--ink);
  font-size: 15.5px;
  font-weight: 800;
  line-height: 1;
}
</style>
