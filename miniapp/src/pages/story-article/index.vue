<script setup lang="ts">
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
    toast(`「${pet.name}」档案暂无照片，无法选择，可手动上传参考图`)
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
    toast('最多上传 4 张自定义参考图')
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
    uploadStatus.value = `上传参考图 ${position}/${customImages.value.length}…`
    const image = await readPhoto(customImages.value[i], postPhotoLimitMb)
    await api(`/h5/stories/${encodeURIComponent(storyId)}/scenes/${position}/image`, 'PUT', { image }, 35000)
  }
  await api(
    `/h5/stories/${encodeURIComponent(storyId)}/scenes/images?fromPosition=${customImages.value.length + 1}`,
    'DELETE',
  ).catch(() => {})
}

async function persistDraft(navigateBackAfter = false) {
  if (loading.value || error.value || choosingPhoto.value || busy.value) return
  if (!hasContent.value) {
    toast('请先选择参考图或填写提示词')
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
    if (publish && !hasReferenceImage.value) throw new Error('请选择带照片的宠物档案或上传参考图')
    if (publish && !promptText.value.trim()) throw new Error('请填写创作提示词')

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
      const r = await api<{ id: string; hidden?: boolean }>(
        '/h5/stories' + (id.value ? '/' + id.value : ''),
        id.value ? 'PUT' : 'POST',
        { ...data, petId: petTarget },
      )
      if (customImages.value.length || id.value) {
        await syncCustomImages(r.id)
      }
      if (publish && draftId.value) await deleteStoreDraft(draftId.value).catch(() => {})
      savedOnce.value = true
      initialSnapshot = currentSnapshot()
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
  <view class="article-studio" :style="layout">
    <!-- 顶部极简导航栏 -->
    <view class="studio-top-bar">
      <view class="studio-top-inner">
        <view class="studio-back-btn" hover-class="studio-press" aria-label="返回" @tap="handleBack">
          <view class="studio-back-chevron" />
        </view>
        <text class="studio-top-title">{{ id ? '编辑图文' : '图文创作' }}</text>
        <view
          v-if="user && !error"
          id="save-story-draft"
          :class="['studio-draft-btn', { disabled: busy || choosingPhoto || !hasContent }]"
          hover-class="studio-press"
          @tap="hasContent && !busy && !choosingPhoto && persistDraft(false)"
        >
          <text>存草稿</text>
        </view>
      </view>
    </view>

    <view v-if="loading || error || actionError || !user" class="studio-state">
      <LoadState :loading="loading && !pets.length" :error="error" @retry="refresh" />
      <text v-if="actionError" class="error">{{ actionError }}</text>
      <LoginCard v-if="!user" />
    </view>

    <template v-if="user && !error">
      <view class="studio-body">
        <!-- 1. 参考图区（宠物档案照 + 自定义上传） -->
        <view class="ref-section">
          <view class="ref-header">
            <text class="ref-label">参考图</text>
            <text class="ref-tip">可选宠物档案照或自行上传</text>
          </view>

          <scroll-view class="ref-strip-scroll" scroll-x :show-scrollbar="false" enable-flex>
            <view class="ref-strip">
              <!-- 已选中的宠物档案参考图 -->
              <view v-if="selectedAssetId" class="ref-tile">
                <image
                  v-if="activeArchivePreview"
                  class="ref-tile-img"
                  :src="activeArchivePreview"
                  mode="aspectFill"
                  @tap="previewImage(activeArchivePreview)"
                />
                <view v-else class="ref-tile-loading"><text>加载中</text></view>
                <text class="ref-tile-tag">档案照</text>
                <view class="ref-tile-del" @tap.stop="clearArchiveReference"><text>×</text></view>
              </view>

              <!-- 用户自定义上传的参考图 -->
              <view v-for="(imgPath, idx) in customImages" :key="imgPath + idx" class="ref-tile">
                <image
                  class="ref-tile-img"
                  :src="imgPath"
                  mode="aspectFill"
                  @tap="previewImage(imgPath)"
                />
                <text class="ref-tile-tag custom">自传</text>
                <view class="ref-tile-del" @tap.stop="removeCustomImage(idx)"><text>×</text></view>
              </view>

              <!-- 上传参考图方块 -->
              <view
                v-if="customImages.length < 4"
                id="article-upload-ref"
                class="ref-add-tile"
                hover-class="studio-press"
                @tap="addCustomReference"
              >
                <text class="ref-add-plus">+</text>
                <text class="ref-add-label">上传参考图</text>
              </view>
            </view>
          </scroll-view>

          <!-- 宠物档案选择条（有图片可选，无图片置灰不可选） -->
          <view class="pet-archive-block">
            <view class="pet-archive-head">
              <text class="pet-archive-label">从宠物档案选择</text>
              <text v-if="!pets.length" class="pet-archive-add" @tap="go('pet-edit')">去建档案 ›</text>
            </view>
            <scroll-view v-if="pets.length" class="pet-chip-scroll" scroll-x :show-scrollbar="false" enable-flex>
              <view class="pet-chip-row">
                <view
                  v-for="pet in pets"
                  :key="pet.id"
                  :class="[
                    'pet-chip',
                    {
                      active: selectedPetId === pet.id,
                      disabled: !(petPhotosByPet[pet.id]?.length),
                    },
                  ]"
                  @tap="togglePetArchive(pet)"
                >
                  <image
                    v-if="petPhotosByPet[pet.id]?.[0] && assetPreviewMap[petPhotosByPet[pet.id][0].id]"
                    class="pet-chip-thumb"
                    :src="assetPreviewMap[petPhotosByPet[pet.id][0].id]"
                    mode="aspectFill"
                  />
                  <view v-else class="pet-chip-dot" />
                  <text class="pet-chip-name">{{ pet.name }}</text>
                  <text v-if="!(petPhotosByPet[pet.id]?.length)" class="pet-chip-empty">无照片</text>
                </view>
              </view>
            </scroll-view>

            <!-- 若选中宠物有多张档案照，允许横向切换选用哪张作为参考图 -->
            <scroll-view
              v-if="selectedPetPhotos.length > 1"
              class="pet-subphotos-scroll"
              scroll-x
              :show-scrollbar="false"
              enable-flex
            >
              <view class="pet-subphotos-row">
                <view
                  v-for="asset in selectedPetPhotos"
                  :key="asset.id"
                  :class="['pet-subphoto', { active: selectedAssetId === asset.id }]"
                  @tap="selectArchivePhoto(asset)"
                >
                  <image
                    v-if="assetPreviewMap[asset.id]"
                    class="pet-subphoto-img"
                    :src="assetPreviewMap[asset.id]"
                    mode="aspectFill"
                  />
                  <view v-else class="pet-subphoto-placeholder" />
                </view>
              </view>
            </scroll-view>
          </view>
        </view>

        <!-- 2. 标题与创作提示词 -->
        <view class="prompt-section">
          <input
            id="story-title-input"
            v-model="title"
            class="title-input"
            :always-embed="true"
            maxlength="100"
            placeholder="添加标题（选填）"
            placeholder-style="color: #b8b4ac; font-weight: 500;"
            :disabled="busy"
          />
          <textarea
            id="story-prompt-input"
            v-model="promptText"
            class="prompt-textarea"
            maxlength="500"
            placeholder="输入创作提示词，描述你想要的画面风格、宠物动作或故事内容…"
            placeholder-style="color: #b8b4ac;"
            :disabled="busy"
          />
          <text class="prompt-count">{{ promptText.length }}/500</text>
        </view>

        <!-- 3. 定位与发布主体 -->
        <view class="meta-rows">
          <view class="meta-row" @tap="chooseLocation">
            <view class="meta-icon"><UiIcon name="location" :size="17" /></view>
            <text class="meta-label">标记地点</text>
            <view class="meta-right">
              <text :class="['meta-value', { placeholder: !displayLocation }]">
                {{ displayLocation || '添加位置' }}
              </text>
              <view v-if="displayLocation" class="meta-clear" @tap.stop="clearLocation">
                <text>×</text>
              </view>
              <UiIcon v-else name="right" :size="12" />
            </view>
          </view>

          <view class="meta-row">
            <view class="meta-icon"><UiIcon name="entry-shop" :size="17" /></view>
            <text class="meta-label">发布主体</text>
            <view class="meta-right">
              <ChoiceField
                v-if="stores.length > 1"
                v-model="storeId"
                :options="stores"
                appearance="text"
                :disabled="busy"
              />
              <text v-else class="meta-value">{{ user?.displayName || '个人发布' }}（个人）</text>
            </view>
          </view>
        </view>

        <text v-if="uploadStatus" class="upload-progress">{{ uploadStatus }}</text>
      </view>

      <!-- 底部发布主按钮 -->
      <view class="studio-bottom-bar">
        <button
          id="story-publish-btn"
          class="studio-publish-btn"
          :loading="busy"
          :disabled="!canPublish"
          @tap="save(true)"
        >
          立即发布
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.article-studio {
  min-height: 100vh;
  background: #ffffff;
  padding-bottom: calc(88px + env(safe-area-inset-bottom, 0px));
}
.studio-top-bar {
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
.studio-top-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--tab-row-height, 40px);
}
.studio-back-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
}
.studio-press { opacity: 0.65; }
.studio-back-chevron {
  width: 10px;
  height: 10px;
  margin-left: 4px;
  border-left: 2px solid var(--ink);
  border-bottom: 2px solid var(--ink);
  transform: rotate(45deg);
}
.studio-top-title {
  flex: 1;
  color: #221f1a;
  font-size: 16px;
  font-weight: 800;
}
.studio-draft-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 12px;
  border: 1px solid #e6e3dc;
  border-radius: 999px;
  background: #ffffff;
  color: #36332d;
  font-size: 12.5px;
  font-weight: 700;
}
.studio-draft-btn.disabled {
  color: #bcb7ae;
  border-color: var(--border);
}
.studio-state { padding: 12px 16px 0; }
.studio-body { padding: 16px 16px 24px; }

/* 1. 参考图与宠物档案选择 */
.ref-section {
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}
.ref-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 11px;
}
.ref-label {
  color: #221f1a;
  font-size: 14.5px;
  font-weight: 800;
}
.ref-tip {
  color: #9e978b;
  font-size: 11.5px;
}
.ref-strip-scroll {
  width: 100%;
  white-space: nowrap;
}
.ref-strip {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
.ref-tile,
.ref-add-tile {
  position: relative;
  flex: none;
  width: 92px;
  height: 92px;
  border-radius: 14px;
  overflow: hidden;
}
.ref-tile {
  background: var(--accent-wash);
}
.ref-tile-img {
  display: block;
  width: 100%;
  height: 100%;
}
.ref-tile-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: #9e978b;
  font-size: 11px;
}
.ref-tile-tag {
  position: absolute;
  left: 6px;
  bottom: 6px;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(180, 207, 149, 0.92);
  color: var(--ink);
  font-size: 9.5px;
  font-weight: 800;
}
.ref-tile-tag.custom {
  background: rgba(38, 51, 36, 0.62);
  color: #ffffff;
}
.ref-tile-del {
  position: absolute;
  top: 5px;
  right: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.56);
  color: #ffffff;
  font-size: 13px;
  line-height: 1;
}
.ref-add-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  background: #f6f5f2;
  border: 1px dashed #dfdad0;
}
.ref-add-plus {
  color: #8c8577;
  font-size: 26px;
  font-weight: 300;
  line-height: 1;
}
.ref-add-label {
  color: #8c8577;
  font-size: 11px;
  font-weight: 600;
}

.pet-archive-block {
  margin-top: 14px;
}
.pet-archive-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.pet-archive-label {
  color: #6b6457;
  font-size: 12px;
  font-weight: 650;
}
.pet-archive-add {
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
}
.pet-chip-scroll {
  width: 100%;
  white-space: nowrap;
}
.pet-chip-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.pet-chip {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 11px 0 6px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
}
.pet-chip.active {
  border-color: var(--accent-strong);
  background: var(--accent-soft);
}
.pet-chip.disabled {
  opacity: 0.48;
  background: #f4f3ef;
}
.pet-chip-thumb {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--accent-edge);
}
.pet-chip-dot {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--accent-edge);
}
.pet-chip-name {
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 700;
}
.pet-chip-empty {
  color: #9e978b;
  font-size: 10.5px;
}
.pet-subphotos-scroll {
  width: 100%;
  margin-top: 9px;
  white-space: nowrap;
}
.pet-subphotos-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.pet-subphoto {
  flex: none;
  width: 44px;
  height: 44px;
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: 9px;
  background: var(--accent-wash);
}
.pet-subphoto.active {
  border-color: var(--accent-strong);
}
.pet-subphoto-img,
.pet-subphoto-placeholder {
  display: block;
  width: 100%;
  height: 100%;
}

/* 2. 标题与提示词 */
.prompt-section {
  position: relative;
  padding: 14px 0 10px;
}
.title-input {
  width: 100%;
  min-height: 34px;
  padding: 0 0 10px;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: transparent;
  color: #201e1b;
  font-size: 17px;
  font-weight: 750;
}
.prompt-textarea {
  width: 100%;
  min-height: 136px;
  margin-top: 12px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #2a2722;
  font-size: 15px;
  line-height: 1.7;
}
.prompt-count {
  display: block;
  margin-top: 4px;
  color: #c0bbb2;
  font-size: 11px;
  text-align: right;
}

/* 3. 定位与发布主体 */
.meta-rows {
  margin-top: 8px;
  border-top: 1px solid var(--border);
}
.meta-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  border-bottom: 1px solid var(--border);
}
.meta-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
}
.meta-label {
  flex: none;
  color: var(--ink);
  font-size: 14.5px;
  font-weight: 600;
}
.meta-right {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}
.meta-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #2c2821;
  font-size: 13.5px;
  font-weight: 650;
}
.meta-value.placeholder {
  color: #a6a095;
  font-weight: 500;
}
.meta-clear {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 12px;
  line-height: 1;
}
.upload-progress {
  display: block;
  margin-top: 12px;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
  text-align: center;
}

/* 底部发布按钮 */
.studio-bottom-bar {
  position: fixed;
  z-index: 40;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 10px 16px calc(12px + env(safe-area-inset-bottom, 0px));
  background: rgba(255, 255, 255, 0.98);
}
.studio-publish-btn {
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
