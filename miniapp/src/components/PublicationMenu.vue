<script setup lang="ts">
import { computed } from 'vue'
import { institutionPermissions, type InstitutionApplication } from '../../../shared/institutions.mjs'
import { go, user } from '../lib/client'
import { activityPublisherTypes } from '../lib/activities'
import { hasStoreProductEditor, publicationLabel, type HomeSection, type PublicationAction } from '../lib/qualification-home'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ section: HomeSection; grant: InstitutionApplication }>()
function permitted(action: PublicationAction) {
  const grant = props.grant
  if (grant.status !== 'approved' || !grant.available) return false
  if (action === 'nearby') return grant.type === 'serviceAgency' && !!grant.storeId
  if (action === 'job') return true
  if (action === 'post' || action === 'story' || action === 'video') return grant.type === 'petStore' && !!grant.storeId
  if (action === 'eduTask') return grant.type === 'petSchool' || grant.type === 'training'
  if (action === 'offlineActivity') return activityPublisherTypes.has(grant.type)
  return institutionPermissions[grant.type].includes(action)
}
const actions = computed(() => props.section.actions.filter(permitted))
function publish(action: PublicationAction) {
  if (!user.value || !permitted(action)) return
  const { storeId, id } = props.grant
  if (storeId && action === 'nearby') go('stores', {storeId})
  else if (storeId && action === 'goods' && hasStoreProductEditor) go('store-product', {storeId})
  else if (action === 'job') go('store-jobs', {qualificationId: id, mode: 'write'})
  else if (storeId && action === 'post') go('feed', {storeId, mode: 'write'})
  else if (storeId && (action === 'story' || action === 'video')) go(action === 'video' ? 'story-video' : 'story-article', {storeId})
  else if (action === 'eduTask') go('education-task-edit', { id, track: props.grant.type === 'petSchool' ? 'pet' : 'owner' })
  else if (action === 'offlineActivity') go('activity-edit', { id })
  else go('institution-publish', {id, type: action})
}
function choose() {
  const choices = actions.value
  if (choices.length === 1) return publish(choices[0])
  const owner = user.value?.id, grantId = props.grant.id
  if (choices.length) uni.showActionSheet({
    itemList: choices.map(publicationLabel),
    success: ({tapIndex}) => {
      if (owner === user.value?.id && grantId === props.grant.id && choices[tapIndex]) publish(choices[tapIndex])
    },
  })
}
</script>
<template>
  <button v-if="actions.length" id="qualification-publish" class="publish" @tap="choose">
    <UiIcon name="plus" :size="12" />
    <text>{{ actions.length === 1 ? '发布' + publicationLabel(actions[0]) : '发布内容' }}</text>
  </button>
</template>
<style scoped>
.publish { display:flex; align-items:center; gap:4px; min-height:38px; padding:6px 14px; border:0; border-radius:20px; background:var(--accent); color:var(--ink); font-size:13px; font-weight:650; }
</style>
