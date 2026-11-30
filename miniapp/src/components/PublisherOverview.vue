<script setup lang="ts">
import { ref, watch } from 'vue'
import { institutionTypes, isQualification, qualifications } from '../../../shared/institutions.mjs'
import { api, message } from '../lib/client'
import { profilePath, profileAvatar, type PublisherProfile } from '../lib/institutions'
import type { Listing } from '../../../src/h5/business'
import DirectoryListing from './DirectoryListing.vue'
const props = defineProps<{ kind: 'store' | 'org'; id: string }>()
const profile = ref<PublisherProfile>(),
  error = ref(''),
  retry = ref(0)
const section = ref(''),
  listings = ref<Listing[]>([]),
  more = ref(false),
  loading = ref(false),
  listingsError = ref('')
let page = 0,
  revision = 0
function resetSection(id = '') {
  revision++
  section.value = id
  page = 0
  listings.value = []
  more.value = false
  loading.value = false
  listingsError.value = ''
}
async function loadListings() {
  if (!section.value || loading.value) return
  const current = revision,
    next = page + 1
  loading.value = true
  listingsError.value = ''
  try {
    const result = await api<{ listings: Listing[]; hasMore: boolean }>(
      '/h5/catalog?qualificationId=' + encodeURIComponent(section.value) + '&page=' + next
    )
    if (current !== revision) return
    listings.value = [...listings.value, ...result.listings]
    more.value = result.hasMore
    page = next
  } catch (cause) {
    if (current === revision) listingsError.value = message(cause)
  } finally {
    if (current === revision) loading.value = false
  }
}
function toggle(id: string) {
  resetSection(section.value === id ? '' : id)
  if (section.value) void loadListings()
}
watch(
  () => [props.id, props.kind, retry.value],
  async (_, __, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
    })
    profile.value = undefined
    resetSection()
    error.value = ''
    try {
      const data = await api<PublisherProfile>(profilePath(props.kind, props.id))
      if (active) profile.value = data
    } catch (e) {
      if (active) error.value = message(e)
    }
  },
  { immediate: true }
)
</script>
<template>
  <view
    v-if="profile && (profile.bio || profile.avatarVersion || profile.qualifications.length)"
    class="card public-info"
  >
    <view v-if="profile.bio || profile.avatarVersion" class="profile-intro">
      <image
        v-if="profile.avatarVersion"
        :src="profileAvatar(kind, id, profile.avatarVersion)"
        mode="aspectFill"
      />
      <text v-if="profile.bio">{{ profile.bio }}</text>
    </view>
    <view v-for="q in profile.qualifications" :key="q.id" class="qualification-section">
      <button class="section-toggle" :aria-expanded="section === q.id" @tap="toggle(q.id)">
        <text class="type-label">{{ institutionTypes[q.type] }}</text>
        <text class="sub"
          >{{ section === q.id ? '收起' : '查看业务' }} {{ section === q.id ? '⌃' : '›' }}</text
        >
      </button>
      <template v-if="q.publicDetails && isQualification(q.type)"
        ><text class="sub">{{ qualifications[q.type].section }}</text
        ><text>{{ q.publicDetails }}</text></template
      >
      <template v-if="section === q.id">
        <view v-if="listings.length" class="browse-grid"
          ><DirectoryListing v-for="entry in listings" :key="entry.id" :listing="entry"
        /></view>
        <text v-if="loading" class="sub">加载中…</text>
        <button v-else-if="listingsError" class="text-button" @tap="loadListings">加载失败，点此重试</button>
        <button v-else-if="more" class="text-button" @tap="loadListings">查看更多</button>
        <text v-else-if="!listings.length" class="sub">暂无已发布内容</text>
      </template>
    </view>
  </view>
  <button v-if="error" class="text-button" @tap="retry++">重新加载主体资料</button>
</template>
<style scoped>
.public-info,
.qualification-section {
  display: grid;
  gap: 8px;
}
.profile-intro {
  display: flex;
  align-items: center;
  gap: 10px;
}
.profile-intro image {
  width: 48px;
  height: 48px;
  border-radius: 12px;
}
.type-label {
  justify-self: start;
  background: #fff2bf;
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 12px;
  font-weight: 650;
}
.section-toggle {
  width: 100%;
  padding: 4px 0;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-align: left;
}
.qualification-section text,
.profile-intro text {
  white-space: pre-wrap;
}
</style>
