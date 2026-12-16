<script setup lang="ts">
import { saveCommunityStory, showReviewResult } from '../../lib/community-feedback'
import { computed, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { areaLabel, type PersonalStory, type StoryCategory } from '../../../../src/h5/business'
import type { Asset, Pet } from '../../../../src/lib/types'
import ChoiceField from '../../components/ChoiceField.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import UiIcon from '../../components/UiIcon.vue'
import { api, downloadAsset, downloadStorySceneImage, go, message, toast, user } from '../../lib/client'
import { deleteStoreDraft, getStoreDraft, saveStoreDraft } from '../../lib/drafts'
import { openMapPicker, type MapLocation } from '../../lib/location'
import { pageLoad, submitAction } from '../../lib/page'
import { listPets } from '../../lib/pets'
import { choosePhotoPath, postPhotoLimitMb, readPhoto } from '../../lib/photo'
import { publishingStoreOptions } from '../../lib/stores'
import { checkPublishingIdentity } from '../../lib/qualification-home'
import { useMenuLayout } from '../../lib/tab-page'

const layout = useMenuLayout()
const id = ref('')
const draftId = ref('')
const initialStoreId = ref('')

const pets = ref<Pet[]>([])
const photoAssets = ref<Asset[]>([])
const assetPreviewMap = ref<Record<string, string>>({})
const selectedPetId = ref('')
const selectedAssetId = ref('')
const customImages = ref<string[]>([])

const title = ref('')
const promptText = ref('')
const category = ref<StoryCategory>('daily')
const pickedLocation = ref<MapLocation | null>(null)
const locationText = ref('')
const stores = ref<{ id: string; label: string }[]>([])
const storeId = ref('')

const choosingPhoto = ref(false)
const uploadStatus = ref('')
const savedOnce = ref(false)
let loadedDraft = false
let initialSnapshot = ''

const petPhotosByPet = computed(() => {
  const map: Record<string, Asset[]> = {}
  for (const pet of pets.value) {
    const list = photoAssets.value.filter(a => a.petId === pet.id)
    if (pet.avatarAssetId) {
      list.sort((a, b) => (a.id === pet.avatarAssetId ? -1 : b.id === pet.avatarAssetId ? 1 : 0))
    }
    map[pet.id] = list
  }
  return map
})

const selectedPetPhotos = computed(() => (selectedPetId.value ? petPhotosByPet.value[selectedPetId.value] || [] : []))
const activeArchivePreview = computed(() => (selectedAssetId.value ? assetPreviewMap.value[selectedAssetId.value] || '' : ''))
const displayLocation = computed(() =>
  pickedLocation.value ? areaLabel(null, pickedLocation.value.district) : locationText.value.trim(),
)
const effectivePetId = computed(() => selectedPetId.value || null)
const hasReferenceImage = computed(() => Boolean(selectedAssetId.value || customImages.value.length))
const hasContent = computed(() =>
  Boolean(title.value.trim() || promptText.value.trim() || hasReferenceImage.value || displayLocation.value),
)
const canPublish = computed(
  () =>
    !busy.value && !loading.value && !error.value &&
    !choosingPhoto.value &&
    hasReferenceImage.value &&
    Boolean(promptText.value.trim()),
)

function currentSnapshot() {
  return JSON.stringify({
    petId: selectedPetId.value,
    assetId: selectedAssetId.value,
    custom: customImages.value,
    title: title.value.trim(),
    prompt: promptText.value.trim(),
    loc: displayLocation.value,
    storeId: storeId.value,
  })
}

const isDirty = computed(() => !savedOnce.value && hasContent.value && currentSnapshot() !== initialSnapshot)

onLoad(o => {
  id.value = o?.id || ''
  draftId.value = o?.draftId || ''
  initialStoreId.value = o?.storeId || ''
  if (initialStoreId.value) storeId.value = initialStoreId.value
})

async function ensureAssetPreview(assetId: string) {
  if (!assetId || assetPreviewMap.value[assetId]) return
  try {
    const path = await downloadAsset(assetId)
    assetPreviewMap.value = { ...assetPreviewMap.value, [assetId]: path }
  } catch {
    /* ignore preview failure */
  }
}

watch(
  selectedPetPhotos,
  list => {
    for (const item of list.slice(0, 6)) void ensureAssetPreview(item.id)
  },
  { immediate: true },
)

async function load() {
  if (!user.value) return
  if (loadedDraft) {
    stores.value = await publishingStoreOptions('story', storeId.value)
    return
  }
  const [p, assetRes, options, myRes] = await Promise.all([
    listPets(),
    api<{ assets: Asset[] }>('/assets?kind=photo'),
    publishingStoreOptions('story'),
    id.value ? api<{ stories: PersonalStory[] }>('/h5/my-stories') : Promise.resolve({ stories: [] }),
  ])
  pets.value = p
  photoAssets.value = assetRes.assets
  stores.value = options

  // Preload first photo preview for each pet that has photos
  for (const pet of p) {
    const first = assetRes.assets.find(a => a.id === pet.avatarAssetId) || assetRes.assets.find(a => a.petId === pet.id)
    if (first) void ensureAssetPreview(first.id)
  }

  if (!loadedDraft) {
    if (draftId.value) {
      const storeDraft = await getStoreDraft(draftId.value)
      if (storeDraft.kind !== 'story' || (initialStoreId.value && initialStoreId.value !== storeDraft.storeId)) throw new Error('创作草稿与当前门店不匹配')
      const d = storeDraft.payload
      if (d.mediaType === 'video') {
        uni.redirectTo({ url: '/pages/story-video/index?storeId=' + encodeURIComponent(storeDraft.storeId) + '&draftId=' + encodeURIComponent(storeDraft.id) })
        return
      }
      const draftPetId = typeof d.petId === 'string' ? d.petId : ''
      const draftPetPhotos = assetRes.assets.filter(a => a.petId === draftPetId)
      if (draftPetId && draftPetPhotos.length) {
        selectedPetId.value = draftPetId
        const wantedAsset = typeof d.coverAssetId === 'string' ? d.coverAssetId : ''
        selectedAssetId.value = draftPetPhotos.some(a => a.id === wantedAsset) ? wantedAsset : draftPetPhotos[0].id
      }
      title.value = typeof d.title === 'string' ? d.title : ''
      const rawScenes = Array.isArray(d.scenes) && d.scenes.length ? d.scenes.map(String) : ['']
      promptText.value = rawScenes.join('\n')
      locationText.value = typeof d.locationLabel === 'string' ? d.locationLabel : ''
      storeId.value = storeDraft.storeId
      loadedDraft = true
    } else if (id.value) {
      const existing = myRes.stories.find(s => s.id === id.value)
      if (!existing) throw new Error('图文作品不存在或无法编辑')
      title.value = existing.title || ''
      promptText.value = existing.scenes.join('\n')
      category.value = existing.category || 'daily'
      locationText.value = existing.locationLabel || ''
      storeId.value = existing.storeId || initialStoreId.value || ''
      const existingPhotos = assetRes.assets.filter(a => a.petId === existing.petId)
      if (existing.coverAssetId && existingPhotos.some(a => a.id === existing.coverAssetId)) {
        selectedPetId.value = existing.petId
        selectedAssetId.value = existing.coverAssetId
        void ensureAssetPreview(existing.coverAssetId)
      }
      const posList = existing.sceneImagePositions ?? []
      if (posList.length) {
        const downloaded = await Promise.all(
          posList.map(pos => downloadStorySceneImage(existing.id, pos).catch(() => '')),
        )
        customImages.value = downloaded.filter(Boolean)
      }
      loadedDraft = true
    } else {
      // Auto-select the first pet that actually has archive photos
      storeId.value = initialStoreId.value || ''
      loadedDraft = true
    }
    checkPublishingIdentity(options, storeId.value)
    initialSnapshot = currentSnapshot()
  }
}

const { loading, error, refresh } = pageLoad(load, () => {
  pets.value = []
  photoAssets.value = []
  stores.value = []
  storeId.value = ''
  title.value = promptText.value = selectedPetId.value = selectedAssetId.value = locationText.value = ''
  pickedLocation.value = null
  customImages.value = []
  loadedDraft = false
})
const { run, busy, error: actionError } = submitAction()

function togglePetArchive(pet: Pet) {
  if (busy.value) return
  const photos = petPhotosByPet.value[pet.id] || []
  if (!photos.length) {
    toast(`「${pet.name}」档案暂无照片，可以从相册上传`)
    return
  }
  if (selectedPetId.value === pet.id) {
    selectedPetId.value = ''
    selectedAssetId.value = ''
    return
  }
  selectedPetId.value = pet.id
  selectedAssetId.value = photos[0].id
  void ensureAssetPreview(photos[0].id)
}

function selectArchivePhoto(asset: Asset) {
  selectedAssetId.value = asset.id
  void ensureAssetPreview(asset.id)
}

function clearArchiveReference() {
  selectedPetId.value = ''
  selectedAssetId.value = ''
}

async function addCustomReference() {
  if (busy.value || choosingPhoto.value) return
  if (customImages.value.length >= 4) {
    toast('最多上传 4 张照片')
    return
  }
  choosingPhoto.value = true
  try {
    const path = await choosePhotoPath(['album', 'camera'], postPhotoLimitMb)
    if (path) customImages.value = [...customImages.value, path]
  } catch (cause) {
    toast(message(cause))
  } finally {
    choosingPhoto.value = false
  }
}

function removeCustomImage(index: number) {
  customImages.value = customImages.value.filter((_, idx) => idx !== index)
}

function previewImage(current: string) {
  const urls = [activeArchivePreview.value, ...customImages.value].filter(Boolean)
  if (urls.length) uni.previewImage({ urls, current: current || urls[0] })
}

function chooseLocation() {
  if (busy.value) return
  void openMapPicker(loc => {
    if (!loc) return
    pickedLocation.value = loc
    locationText.value = areaLabel(null, loc.district)
  }, pickedLocation.value)
}

function clearLocation() {
  pickedLocation.value = null
  locationText.value = ''
}

async function syncCustomImages(storyId: string) {
  for (let i = 0; i < customImages.value.length; i++) {
    const position = i + 1
    uploadStatus.value = `上传照片 ${position}/${customImages.value.length}…`
    const image = await readPhoto(customImages.value[i], postPhotoLimitMb)
    await api(`/h5/stories/${encodeURIComponent(storyId)}/scenes/${position}/image`, 'PUT', { image }, 35000)
  }
  await api(
    `/h5/stories/${encodeURIComponent(storyId)}/scenes/images?fromPosition=${customImages.value.length + 1}`,
    'DELETE',
  )
}

async function persistDraft(navigateBackAfter = false) {
  if (loading.value || error.value || choosingPhoto.value || busy.value) return
  if (!hasContent.value) {
    toast('请先添加照片或填写图文内容')
    return
  }
  if (storeId.value) {
    await run(async () => {
      const effectiveTitle = title.value.trim() || promptText.value.trim().slice(0, 18) || '未命名图文草稿'
      const savedDraft = await saveStoreDraft({
        draftId: draftId.value || undefined,
        storeId: storeId.value,
        kind: 'story',
        title: effectiveTitle,
        excerpt: promptText.value.trim(),
        payload: {
          petId: effectivePetId.value,
          title: title.value.trim(),
          category: category.value,
          mediaType: 'article',
          scenes: [promptText.value.trim()],
          coverAssetId: selectedAssetId.value || null,
          locationLabel: displayLocation.value || null,
          storeId: storeId.value,
        },
      })
      draftId.value = savedDraft.id
      savedOnce.value = true
      initialSnapshot = currentSnapshot()
      toast('已保存到草稿箱')
      if (navigateBackAfter) uni.navigateBack({ fail: () => go('stories', { mode: 'mine', tab: 'drafts' }) })
    })
    return
  }
  await save(false, navigateBackAfter)
}

function save(publish: boolean, navigateBackAfter = false) {
  if (loading.value || error.value || choosingPhoto.value) return
  return run(async () => {
    const petTarget = effectivePetId.value
    if (publish && !hasReferenceImage.value) throw new Error('请先从档案选择照片或上传图片')
    if (publish && !promptText.value.trim()) throw new Error('请填写图文正文')

    const finalPrompt = promptText.value.trim() || title.value.trim() || '图文草稿'
    const finalTitle = title.value.trim() || finalPrompt.slice(0, 18)
    const data = {
      title: finalTitle,
      category: category.value,
      mediaType: 'article' as const,
      scenes: [finalPrompt],
      coverAssetId: selectedAssetId.value || null,
      locationLabel: displayLocation.value || null,
      ...(stores.value.length > 1 ? { storeId: storeId.value || null } : {}),
      publish,
    }

    uploadStatus.value = publish ? '正在发布图文作品…' : '正在保存草稿…'
    try {
      const r = await saveCommunityStory(id, { ...data, petId: petTarget },
        customImages.value.length || id.value ? storyId => syncCustomImages(storyId) : undefined,
      )
      if (publish && draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
      savedOnce.value = true
      initialSnapshot = currentSnapshot()
      if (publish && showReviewResult(r, true)) return
      toast(r.hidden ? '作品已保存，目前仍隐藏' : publish ? '图文作品已发布' : '草稿已保存')
      if (!publish && navigateBackAfter) {
        uni.navigateBack({ fail: () => go('stories', { mode: 'mine', tab: 'drafts' }) })
        return
      }
      uni.redirectTo({ url: '/pages/stories/index?' + (publish && !r.hidden ? 'id=' + r.id : 'mode=mine&tab=drafts') })
    } finally {
      uploadStatus.value = ''
    }
  })
}

function handleBack() {
  if (!user.value || !isDirty.value || busy.value) {
    uni.navigateBack({ fail: () => go('stories') })
    return
  }
  uni.showModal({
    title: '保存草稿？',
    content: '当前内容尚未发布，是否保存到草稿箱以便下次继续编辑？',
    cancelText: '不保存',
    confirmText: '保存草稿',
    success: res => {
      if (res.confirm) {
        void persistDraft(true)
      } else {
        uni.navigateBack({ fail: () => go('stories') })
      }
    },
  })
}
</script>

<template>
  <view class="story-studio" :style="layout">
    <view class="studio-nav">
      <view class="studio-nav-row">
        <button class="studio-back" aria-label="返回" @tap="handleBack">
          <view class="studio-chevron" />
        </button>
        <text>{{ id ? '编辑图文' : '图文创作' }}</text>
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
          <text class="pub-title">作品配图</text>
          <text class="pub-note">{{ hasReferenceImage ? '已选 ' + (customImages.length + (selectedAssetId ? 1 : 0)) + ' 张' : '至少选 1 张' }}</text>
        </view>
        <scroll-view class="ref-scroll" scroll-x :show-scrollbar="false">
          <view class="ref-strip">
            <view v-if="selectedAssetId" class="ref-tile">
              <image
                v-if="activeArchivePreview" class="ref-tile-img"
                :src="activeArchivePreview" mode="aspectFill" @tap="previewImage(activeArchivePreview)"
              />
              <text v-else class="pub-note">加载中</text>
              <text class="ref-tag">档案照</text>
              <button
                class="ref-remove" aria-label="移除档案照" :disabled="busy || choosingPhoto"
                @tap.stop="clearArchiveReference"
              >×</button>
            </view>

            <view v-for="(path, index) in customImages" :key="path + index" class="ref-tile">
              <image class="ref-tile-img" :src="path" mode="aspectFill" @tap="previewImage(path)" />
              <button
                class="ref-remove" :aria-label="'移除第 ' + (index + 1) + ' 张上传图片'"
                :disabled="busy || choosingPhoto" @tap.stop="removeCustomImage(index)"
              >×</button>
            </view>

            <button
              v-if="customImages.length < 4" id="article-upload-ref"
              :class="hasReferenceImage ? 'ref-tile ref-more' : 'studio-media-add'"
              :disabled="busy || choosingPhoto" @tap="addCustomReference"
            >
              <template v-if="hasReferenceImage">
                <UiIcon name="plus" :size="21" />
                <text>继续添加</text>
              </template>
              <template v-else>
                <view class="studio-media-icon"><UiIcon name="picture" :size="24" /></view>
                <view>添加照片<text class="studio-media-note">拍摄或从相册上传，最多 4 张</text></view>
              </template>
            </button>
          </view>
        </scroll-view>

        <view class="archive-row">
          <text class="pub-note">从档案选择</text>
          <scroll-view v-if="pets.length" class="archive-scroll" scroll-x :show-scrollbar="false">
            <view class="archive-chips">
              <button
                v-for="pet in pets" :key="pet.id" class="archive-pet"
                :class="{ selected: selectedPetId === pet.id, inactive: !petPhotosByPet[pet.id]?.length }"
                :disabled="busy || choosingPhoto" @tap="togglePetArchive(pet)"
              >
                <image
                  v-if="petPhotosByPet[pet.id]?.[0] && assetPreviewMap[petPhotosByPet[pet.id][0].id]"
                  class="pet-avatar" :src="assetPreviewMap[petPhotosByPet[pet.id][0].id]" mode="aspectFill"
                />
                <UiIcon v-else name="account-pets" :size="15" />
                <text class="pet-name">{{ pet.name }}</text>
                <text v-if="!petPhotosByPet[pet.id]?.length">无照片</text>
              </button>
            </view>
          </scroll-view>
          <button v-else class="text-button" @tap="go('pet-edit')">新建宠物档案 ›</button>
        </view>
        <scroll-view v-if="selectedPetPhotos.length > 1" class="ref-scroll" scroll-x :show-scrollbar="false">
          <view class="archive-chips archive-photos">
            <button
              v-for="(asset, index) in selectedPetPhotos" :key="asset.id"
              class="pet-photo" :class="{ selected: selectedAssetId === asset.id }"
              :disabled="busy || choosingPhoto" :aria-label="'选择第 ' + (index + 1) + ' 张档案照'"
              @tap="selectArchivePhoto(asset)"
            >
              <image
                v-if="assetPreviewMap[asset.id]" class="ref-tile-img"
                :src="assetPreviewMap[asset.id]" mode="aspectFill"
              />
              <UiIcon v-else name="picture" :size="18" />
            </button>
          </view>
        </scroll-view>
      </view>

      <input
        id="story-title-input"
        v-model="title"
        class="studio-title"
        :always-embed="true"
        :cursor-spacing="96"
        maxlength="100"
        placeholder="添加作品标题（选填）"
        placeholder-style="color: #879281; font-weight: 600;"
        :disabled="busy"
      />
      <textarea
        id="story-prompt-input"
        v-model="promptText"
        class="studio-body"
        :cursor-spacing="96"
        maxlength="500"
        placeholder="写下照片背后的故事…"
        placeholder-style="color: #879281;"
        :disabled="busy"
      />
      <text class="pub-count studio-counter">{{ promptText.length }} / 500</text>

      <view class="studio-option" @tap="chooseLocation">
        <UiIcon name="location" :size="16" />
        <text>标记地点</text>
        <text class="studio-value">{{ displayLocation || '添加位置' }}</text>
        <button
          v-if="displayLocation" class="location-clear" :disabled="busy"
          aria-label="移除位置" @tap.stop="clearLocation"
        >×</button>
        <UiIcon v-else name="right" :size="12" />
      </view>

      <text v-if="storeId && customImages.length" class="pub-note studio-warning">
        门店草稿不保存本地上传的图片，下次编辑时需重新选择。
      </text>
      <view class="pub-footer">
        <text v-if="actionError" class="pub-error">{{ actionError }}</text>
        <text v-if="uploadStatus" class="studio-progress">{{ uploadStatus }}</text>
        <button
          id="save-story-draft" class="pub-secondary"
          :disabled="busy || loading || choosingPhoto || !hasContent"
          @tap="persistDraft(false)"
        >存草稿</button>
        <button
          id="story-publish-btn" class="pub-primary"
          :loading="busy" :disabled="!canPublish" @tap="save(true)"
        >发布图文</button>
      </view>
    </view>
  </view>
</template>

<style scoped src="../story-editor.css"></style>
<style scoped>
.ref-scroll { width: 100%; white-space: nowrap }
.ref-strip, .archive-row, .archive-chips, .archive-pet {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ref-tile, .pet-photo {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 25vw;
  max-width: 100px;
  height: 25vw;
  max-height: 100px;
  padding: 0;
  border: 0;
  overflow: hidden;
  border-radius: 14px;
  background: var(--accent-wash);
}
.ref-tile-img { width: 100%; height: 100%; display: block }
.ref-tag {
  position: absolute;
  bottom: 4px;
  left: 4px;
  padding: 2px 6px;
  background: rgba(30, 50, 23, .75);
  border-radius: 7px;
  color: white;
  font-size: 10px;
}
.ref-remove, .location-clear {
  flex: none;
  width: 25px;
  height: 25px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 16px;
  line-height: 25px;
}
.ref-remove { position: absolute; right: 4px; top: 4px; background: rgba(0, 0, 0, .55); color: white }
.ref-more { flex-direction: column; gap: 5px; color: var(--accent-ink); font-size: 12px }
.archive-row { justify-content: space-between; margin-top: 12px }
.archive-scroll { width: 0; flex: 1; white-space: nowrap }
.archive-chips { gap: 8px }
.archive-pet {
  flex: none;
  gap: 6px;
  height: 36px;
  padding: 0 11px 0 6px;
  border-radius: 20px;
  border: 1px solid transparent;
  background: #f5f7f3;
  font-size: 13px;
  font-weight: 600;
}
.pet-avatar { width: 24px; height: 24px; border-radius: 50% }
.pet-name { max-width: 100px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.inactive { color: var(--muted); font-weight: 400; font-size: 12px }
.archive-photos { padding-top: 10px }
.pet-photo { width: 48px; height: 48px; border: 2px solid transparent; border-radius: 11px }
.selected { border-color: var(--accent-strong); background: var(--accent-soft); color: var(--accent-ink) }
</style>
