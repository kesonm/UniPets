<script setup lang="ts">
import { ref, watch } from 'vue'
import { isQualification, qualifications } from '../../../shared/institutions.mjs'
import { api, message, toast, user } from '../lib/client'
import { profilePath, profileAvatar, type PublisherProfile, type PublisherSubject } from '../lib/institutions'
import { readPhoto, postPhotoLimitMb } from '../lib/photo'
import { submitAction } from '../lib/page'
import LoadState from './LoadState.vue'

const props = defineProps<{ subject: PublisherSubject }>()
const profile = ref<PublisherProfile>(),
  loading = ref(false),
  loadError = ref(''),
  photo = ref('')
const { run, busy, error } = submitAction()
let sequence = 0
async function load() {
  const n = ++sequence
  profile.value = undefined
  photo.value = ''
  loading.value = true
  loadError.value = ''
  error.value = ''
  try {
    const data = await api<PublisherProfile>(profilePath(props.subject.kind, props.subject.id) + '/mine')
    if (n === sequence) profile.value = data
  } catch (e) {
    if (n === sequence) loadError.value = message(e)
  } finally {
    if (n === sequence) loading.value = false
  }
}
watch(() => [props.subject.kind, props.subject.id, user.value?.id], load, { immediate: true })
function chooseAvatar() {
  const n = sequence
  uni.chooseImage({
    count: 1,
    sizeType: ['compressed'],
    success: (r) => {
      if (n === sequence) photo.value = r.tempFilePaths[0]
    },
  })
}
function save() {
  return run(async () => {
    const value = profile.value,
      n = sequence
    if (!value) return
    const avatar = photo.value ? await readPhoto(photo.value, postPhotoLimitMb) : undefined
    if (n !== sequence) return
    await api(profilePath(props.subject.kind, props.subject.id), 'PUT', {
      ...(props.subject.kind === 'org' ? { name: value.name, phone: value.phone } : {}),
      bio: value.bio || '',
      avatar,
      sections: value.qualifications
        .filter((q) => isQualification(q.type))
        .map((q) => ({ id: q.id, text: q.publicDetails })),
    })
    if (n === sequence) {
      toast('主页资料已保存')
      await load()
    }
  })
}
</script>
<template>
  <LoadState :error="loadError" :loading="loading" @retry="load" />
  <view v-if="profile" class="card editor">
    <text class="heading">主页资料</text>
    <button class="avatar-button" @tap="chooseAvatar">
      <image
        v-if="photo || profile.avatarVersion"
        :src="photo || profileAvatar(subject.kind, subject.id, profile.avatarVersion!)"
        mode="aspectFill"
      />
      <text>{{ photo || profile.avatarVersion ? '更换主页头像' : '添加主页头像' }}</text>
    </button>
    <template v-if="subject.kind === 'org'">
      <text class="label">对外名称</text><input v-model="profile.name" maxlength="120" :always-embed="true" />
      <text class="label">联系电话</text><input v-model="profile.phone" maxlength="40" :always-embed="true" />
    </template>
    <text v-else class="sub">{{ subject.name }} · {{ profile.phone }}</text>
    <text class="label">主体简介</text
    ><textarea v-model="profile.bio" maxlength="500" placeholder="介绍门店或机构" />
    <template v-for="q in profile.qualifications" :key="q.id">
      <view v-if="isQualification(q.type)">
        <text class="label">{{ qualifications[q.type].label }} · {{ qualifications[q.type].section }}</text>
        <textarea v-model="q.publicDetails" maxlength="800" :placeholder="qualifications[q.type].section" />
      </view>
    </template>
    <text v-if="error" class="error">{{ error }}</text>
    <button class="primary" :disabled="busy" @tap="save">保存主页资料</button>
  </view>
</template>
<style scoped>
.editor {
  display: grid;
  gap: 10px;
}
.editor textarea {
  width: 100%;
  height: 80px;
}
.avatar-button {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-self: start;
}
.avatar-button image {
  width: 42px;
  height: 42px;
  border-radius: 12px;
}
</style>
