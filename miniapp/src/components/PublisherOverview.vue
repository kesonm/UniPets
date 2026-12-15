<script setup lang="ts">
import { ref, watch } from 'vue'
import { institutionTypes } from '../../../shared/institutions.mjs'
import { api, message } from '../lib/client'
import { profilePath, type PublisherProfile } from '../lib/institutions'

const props = defineProps<{ kind: 'store' | 'org'; id: string }>()
const profile = ref<PublisherProfile>()
const error = ref('')
const retry = ref(0)
watch(
  () => [props.id, props.kind, retry.value],
  async (_, __, onCleanup) => {
    let active = true
    onCleanup(() => { active = false })
    profile.value = undefined
    error.value = ''
    try {
      const data = await api<PublisherProfile>(profilePath(props.kind, props.id))
      if (active) profile.value = data
    } catch (e) {
      if (active) error.value = message(e)
    }
  },
  { immediate: true },
)
</script>
<template>
  <view v-if="profile && (profile.bio || profile.qualifications.length)" class="card public-info">
    <text v-if="profile.bio">{{ profile.bio }}</text>
    <view v-for="item in profile.qualifications" :key="item.id" class="qualification-section">
      <text class="type-label">{{ institutionTypes[item.type] }}</text>
      <text v-if="item.publicDetails">{{ item.publicDetails }}</text>
    </view>
  </view>
  <button v-else-if="error" class="text-button" @tap="retry++">重新加载门店资料</button>
</template>
<style scoped>
.public-info,
.qualification-section {
  display: grid;
  gap: 8px;
  white-space: pre-wrap;
}
.type-label {
  color: var(--accent-ink);
  line-height: 1.6;
  justify-self: start;
  background: var(--accent-soft);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 12px;
  font-weight: 650;
}
</style>
