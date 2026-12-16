<script setup lang="ts">
import { onUnmounted } from 'vue'
import { message, toast, user } from '../lib/client'
import { choosePhotoPath, postPhotoLimitMb } from '../lib/photo'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ label: string; disabled?: boolean; appearance?: 'plain' | 'publish'; required?: boolean }>()
const photos = defineModel<string[]>({ required: true })
const choosing = defineModel<boolean>('choosing', { required: true })
let mounted = true
onUnmounted(() => { mounted = false })

async function addPhoto() {
  if (choosing.value || props.disabled || photos.value.length >= 3) return
  choosing.value = true
  const owner = user.value?.id
  try {
    const path = await choosePhotoPath(['album','camera'], postPhotoLimitMb)
    if (path && mounted && owner === user.value?.id) photos.value = [...photos.value, path]
  } catch (cause) {
    if (mounted) toast(message(cause))
  } finally {
    choosing.value = false
  }
}

function preview(path: string) {
  uni.previewImage({ urls: photos.value, current: path })
}

function remove(index: number) {
  photos.value = photos.value.filter((_, position) => position !== index)
}
</script>

<template>
  <view :class="{ editor: appearance === 'publish' }">
    <view v-if="appearance === 'publish'" class="pub-head">
      <text class="pub-title">{{ label }}</text>
      <text class="pub-note">{{ required ? '必填' : '选填' }} · {{ photos.length }} / 3</text>
    </view>
    <text v-else class="label">{{ label }}（{{ required ? '必填' : '选填' }}，最多 3 张）</text>
    <view class="post-photos">
      <view v-for="(path,index) in photos" :key="index" class="post-photo">
        <image class="post-thumbnail" :src="path" mode="aspectFill" @tap="preview(path)" />
        <text v-if="appearance === 'publish' && !index" class="cover-label">封面</text>
        <button class="chip post-photo-remove" :disabled="disabled || choosing" :aria-label="'移除第 '+(index+1)+' 张'" @tap="remove(index)">×</button>
      </view>
      <button v-if="appearance === 'publish' && photos.length < 3" class="editor-add"
        :disabled="disabled || choosing" @tap="addPhoto">
        <UiIcon name="picture" :size="23" />
        <text>{{ choosing ? '选择中' : '添加图片' }}</text>
      </button>
      <button v-else-if="photos.length < 3" :class="appearance === 'plain' ? 'text-button post-photo-add-plain' : 'small post-photo-add'"
        :disabled="disabled || choosing" @tap="addPhoto">＋ 添加图片</button>
    </view>
  </view>
</template>

<style scoped>
.post-photos { display: flex; flex-wrap: wrap; gap: 8px; }
.post-photo { position: relative; width: 80px; height: 80px; }
.post-thumbnail { display: block; width: 100%; height: 100%; border-radius: 8px; }
.post-photo-remove { position: absolute; top: 4px; right: 4px; padding: 0; width: 26px; height: 26px; }
.post-photo-add { min-height: 80px; border-style: dashed; border-radius: 8px; }
button.post-photo-add-plain { min-height: 40px; padding: 0 8px 0 0; }
.editor .post-photos { gap: 10px }
.editor .post-photo, .editor-add {
  width: 24vw;
  height: 24vw;
  max-width: 108px;
  max-height: 108px;
  border-radius: 14px;
  overflow: hidden;
}
.editor-add {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  border: 1px dashed #bacbb0;
  color: #48603d;
  background: #f5f8f1;
  font-size: 12px;
  font-weight: 500;
}
.editor .post-photo-remove {
  width: 24px;
  height: 24px;
  line-height: 22px;
  background: rgba(26,38,24,.68);
  color: white;
  border: none;
  font-size: 18px;
  font-weight: 400;
}
.cover-label {
  position: absolute;
  left: 0;
  bottom: 0;
  padding: 3px 8px;
  background: rgba(28,50,24,.8);
  color: white;
  border-radius: 0 10px 0 0;
  font-size: 10px;
  pointer-events: none;
}
</style>
